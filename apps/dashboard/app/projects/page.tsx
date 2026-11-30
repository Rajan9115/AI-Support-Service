"use client";

import { useEffect, useState, type FormEvent } from "react";
import { DashboardShell } from "../../components/dashboard-shell";
import {
  apiRequest,
  setSelectedProjectId,
  type ApiKeyItem,
  type ProjectItem,
} from "../../lib/api-client";

export default function ProjectsPage() {
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [selectedProject, setSelectedProject] = useState<ProjectItem | null>(null);
  const [keys, setKeys] = useState<ApiKeyItem[]>([]);
  const [newKeyPlaintext, setNewKeyPlaintext] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [keyName, setKeyName] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const list = await apiRequest<ProjectItem[]>("/v1/projects");
        if (!cancelled) {
          setProjects(list);
          if (list[0]) {
            setSelectedProject(list[0]);
            const keyList = await apiRequest<ApiKeyItem[]>(`/v1/projects/${list[0].id}/api-keys`);
            if (!cancelled) setKeys(keyList);
          }
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Failed to load projects.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  async function selectProject(project: ProjectItem) {
    setSelectedProject(project);
    setSelectedProjectId(project.id);
    setNewKeyPlaintext(null);
    try {
      const keyList = await apiRequest<ApiKeyItem[]>(`/v1/projects/${project.id}/api-keys`);
      setKeys(keyList);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load API keys.");
    }
  }

  async function handleCreateProject(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const created = await apiRequest<ProjectItem>("/v1/projects", {
        method: "POST",
        body: JSON.stringify({ name: name.trim(), slug: slug.trim().toLowerCase() }),
      });
      setProjects((prev) => [created, ...prev]);
      setName("");
      setSlug("");
      await selectProject(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create project.");
    }
  }

  async function handleCreateKey(e: FormEvent) {
    e.preventDefault();
    if (!selectedProject) return;
    setError(null);
    try {
      const res = await apiRequest<{ apiKey: ApiKeyItem; plaintextKey: string }>(
        `/v1/projects/${selectedProject.id}/api-keys`,
        {
          method: "POST",
          body: JSON.stringify({ name: keyName.trim() }),
        },
      );
      setKeys((prev) => [res.apiKey, ...prev]);
      setNewKeyPlaintext(res.plaintextKey);
      setKeyName("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create API key.");
    }
  }

  async function handleRevokeKey(keyId: string) {
    if (!selectedProject || !window.confirm("Revoke this API key immediately?")) return;
    setError(null);
    try {
      const revoked = await apiRequest<ApiKeyItem>(
        `/v1/projects/${selectedProject.id}/api-keys/${keyId}`,
        { method: "DELETE" },
      );
      setKeys((prev) => prev.map((k) => (k.id === keyId ? revoked : k)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to revoke API key.");
    }
  }

  return (
    <DashboardShell>
      <div className="flex flex-col gap-8">
        <header>
          <h1 className="text-2xl font-semibold tracking-tight">Projects & API Keys</h1>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            Manage project public widget IDs and server-side API credentials.
          </p>
        </header>

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
          >
            {error}
          </div>
        )}

        <section className="rounded-xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
          <h2 className="mb-4 text-lg font-medium">Create Project</h2>
          <form onSubmit={handleCreateProject} className="flex flex-col gap-3 sm:flex-row">
            <input
              required
              minLength={2}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Project name"
              className="flex-1 rounded-lg border border-zinc-300 bg-transparent px-3 py-2 text-sm dark:border-zinc-700"
            />
            <input
              required
              minLength={2}
              pattern="[a-z0-9-]+"
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              placeholder="project-slug"
              className="flex-1 rounded-lg border border-zinc-300 bg-transparent px-3 py-2 text-sm dark:border-zinc-700"
            />
            <button
              type="submit"
              className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white dark:bg-zinc-100 dark:text-zinc-900"
            >
              Create Project
            </button>
          </form>
        </section>

        {loading ? (
          <p className="text-sm text-zinc-500">Loading projects...</p>
        ) : projects.length === 0 ? (
          <div className="rounded-xl border border-dashed border-zinc-300 p-8 text-center text-sm text-zinc-500 dark:border-zinc-800">
            No projects yet. Create your first project above.
          </div>
        ) : (
          <div className="grid gap-6 md:grid-cols-2">
            <section className="rounded-xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
              <h2 className="mb-3 text-lg font-medium">Projects</h2>
              <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {projects.map((p) => (
                  <li key={p.id} className="py-3">
                    <button
                      type="button"
                      onClick={() => void selectProject(p)}
                      className={`w-full text-left ${
                        selectedProject?.id === p.id ? "font-semibold" : ""
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span>{p.name}</span>
                        <span className="text-xs text-zinc-500">{p.slug}</span>
                      </div>
                      <p className="mt-1 font-mono text-xs text-zinc-500">
                        Public ID: {p.publicId}
                      </p>
                    </button>
                  </li>
                ))}
              </ul>
            </section>

            {selectedProject && (
              <section className="rounded-xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
                <h2 className="mb-3 text-lg font-medium">API Keys — {selectedProject.name}</h2>
                <form onSubmit={handleCreateKey} className="mb-4 flex gap-2">
                  <input
                    required
                    minLength={2}
                    value={keyName}
                    onChange={(e) => setKeyName(e.target.value)}
                    placeholder="Key label (e.g. Production Backend)"
                    className="flex-1 rounded-lg border border-zinc-300 bg-transparent px-3 py-2 text-sm dark:border-zinc-700"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-zinc-900 px-3 py-2 text-sm font-medium text-white dark:bg-zinc-100 dark:text-zinc-900"
                  >
                    Create Key
                  </button>
                </form>

                {newKeyPlaintext && (
                  <div
                    role="status"
                    className="mb-4 rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-xs text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"
                  >
                    <p className="font-semibold">Copy this key now — it will not be shown again:</p>
                    <code className="mt-1 block break-all font-mono">{newKeyPlaintext}</code>
                  </div>
                )}

                <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
                  {keys.map((k) => (
                    <li key={k.id} className="flex items-center justify-between py-2.5 text-sm">
                      <div>
                        <p className="font-medium">{k.name}</p>
                        <p className="font-mono text-xs text-zinc-500">
                          {k.keyPrefix}... {k.revokedAt ? "(revoked)" : "(active)"}
                        </p>
                      </div>
                      {!k.revokedAt && (
                        <button
                          type="button"
                          onClick={() => void handleRevokeKey(k.id)}
                          className="rounded border border-red-300 px-2.5 py-1 text-xs text-red-700 dark:border-red-900 dark:text-red-300"
                        >
                          Revoke
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        )}
      </div>
    </DashboardShell>
  );
}
