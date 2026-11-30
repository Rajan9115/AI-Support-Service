"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import {
  apiRequest,
  getSelectedOrgId,
  getSelectedProjectId,
  setSelectedOrgId,
  setSelectedProjectId,
  type AuthMeResponse,
  type ProjectItem,
} from "../lib/api-client";

const NAV_ITEMS = [
  { href: "/", label: "Overview" },
  { href: "/projects", label: "Projects & Keys" },
  { href: "/knowledge-bases", label: "Knowledge Bases" },
  { href: "/agent", label: "Agent Studio" },
  { href: "/inbox", label: "Support Inbox" },
  { href: "/tickets", label: "Tickets" },
  { href: "/integrations", label: "Integrations" },
  { href: "/analytics", label: "Analytics & Quotas" },
];

export function DashboardShell(props: {
  children: ReactNode;
  onContextChange?: (ctx: { organizationId: string | null; projectId: string | null }) => void;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [me, setMe] = useState<AuthMeResponse | null>(null);
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [selectedOrgId, setOrgState] = useState<string>("");
  const [selectedProjectId, setProjectState] = useState<string>("");
  const [authError, setAuthError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function loadSession() {
      try {
        const userMe = await apiRequest<AuthMeResponse>("/v1/auth/me");
        if (cancelled) return;
        setMe(userMe);

        const storedOrg = getSelectedOrgId();
        const defaultOrg = userMe.memberships[0]?.organizationId ?? "";
        const activeOrg =
          storedOrg && userMe.memberships.some((m) => m.organizationId === storedOrg)
            ? storedOrg
            : defaultOrg;
        if (activeOrg) {
          setSelectedOrgId(activeOrg);
          setOrgState(activeOrg);
        }

        const projList = await apiRequest<ProjectItem[]>("/v1/projects");
        if (cancelled) return;
        setProjects(projList);

        const storedProj = getSelectedProjectId();
        const activeProj =
          storedProj && projList.some((p) => p.id === storedProj)
            ? storedProj
            : (projList[0]?.id ?? "");
        if (activeProj) {
          setSelectedProjectId(activeProj);
          setProjectState(activeProj);
        }
        props.onContextChange?.({
          organizationId: activeOrg || null,
          projectId: activeProj || null,
        });
      } catch {
        if (!cancelled) setAuthError(true);
      }
    }
    void loadSession();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleLogout() {
    try {
      await apiRequest("/v1/auth/logout", { method: "POST" });
    } finally {
      setSelectedOrgId(null);
      setSelectedProjectId(null);
      router.push("/login");
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-zinc-50 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
      <header className="border-b border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-3">
          <div className="flex items-center gap-6">
            <Link href="/" className="text-base font-semibold tracking-tight">
              ResolveAI
            </Link>
            <nav aria-label="Primary navigation" className="flex flex-wrap items-center gap-1">
              {NAV_ITEMS.map((item) => {
                const active =
                  item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                      active
                        ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                        : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
                    }`}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-3">
            {me && me.memberships.length > 0 && (
              <select
                aria-label="Active organization"
                value={selectedOrgId}
                onChange={(e) => {
                  const next = e.target.value;
                  setSelectedOrgId(next);
                  setOrgState(next);
                  window.location.reload();
                }}
                className="rounded-md border border-zinc-300 bg-transparent px-2.5 py-1 text-xs dark:border-zinc-700"
              >
                {me.memberships.map((m) => (
                  <option key={m.organizationId} value={m.organizationId}>
                    Org: {m.organizationId.slice(0, 8)} ({m.role})
                  </option>
                ))}
              </select>
            )}

            {projects.length > 0 && (
              <select
                aria-label="Active project"
                value={selectedProjectId}
                onChange={(e) => {
                  const next = e.target.value;
                  setSelectedProjectId(next);
                  setProjectState(next);
                  props.onContextChange?.({
                    organizationId: selectedOrgId || null,
                    projectId: next || null,
                  });
                }}
                className="rounded-md border border-zinc-300 bg-transparent px-2.5 py-1 text-xs dark:border-zinc-700"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    Project: {p.name}
                  </option>
                ))}
              </select>
            )}

            {me ? (
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="rounded-md border border-zinc-300 px-3 py-1 text-xs font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
              >
                Sign out
              </button>
            ) : (
              <Link
                href="/login"
                className="rounded-md bg-zinc-900 px-3 py-1 text-xs font-medium text-white dark:bg-zinc-100 dark:text-zinc-900"
              >
                Sign in
              </Link>
            )}
          </div>
        </div>
      </header>

      {authError && (
        <div
          role="status"
          className="border-b border-amber-200 bg-amber-50 px-6 py-2 text-center text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200"
        >
          Not signed in to the ResolveAI API.{" "}
          <Link href="/login" className="font-semibold underline">
            Sign in or register an organization
          </Link>{" "}
          to manage live data.
        </div>
      )}

      <div className="mx-auto w-full max-w-6xl flex-1 px-6 py-8">{props.children}</div>
    </div>
  );
}
