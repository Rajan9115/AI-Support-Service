"use client";

import Link from "next/link";
import { DashboardShell } from "../components/dashboard-shell";

const CARDS = [
  {
    href: "/projects",
    title: "Projects & API Keys",
    description: "Create projects, manage allowed widget origins, and rotate secret API keys.",
  },
  {
    href: "/knowledge-bases",
    title: "Knowledge Bases",
    description: "Upload PDF/DOCX/TXT documents, author FAQs, and connect shared KBs to projects.",
  },
  {
    href: "/agent",
    title: "Agent Studio & Playground",
    description: "Configure AI tone, RAG thresholds, prompt versions, and test grounded replies.",
  },
  {
    href: "/inbox",
    title: "Support Inbox & Handovers",
    description: "Review active conversations, handle escalations, and reply as a human agent.",
  },
  {
    href: "/tickets",
    title: "Support Tickets",
    description: "Track escalated support tickets, assign teammates, and resolve issues.",
  },
];

export default function Home() {
  return (
    <DashboardShell>
      <main className="flex flex-col gap-8">
        <header className="flex flex-col gap-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
            ResolveAI Control Plane
          </span>
          <h1 className="text-3xl font-semibold tracking-tight">
            Customer Support Operations Overview
          </h1>
          <p className="max-w-2xl text-sm text-zinc-600 dark:text-zinc-400">
            Configure your multi-tenant support infrastructure, manage grounded knowledge bases, and
            operate human handovers from one control plane.
          </p>
        </header>

        <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {CARDS.map((card) => (
            <Link
              key={card.href}
              href={card.href}
              className="flex flex-col justify-between rounded-xl border border-zinc-200 bg-white p-6 transition-colors hover:border-zinc-400 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-zinc-600"
            >
              <div>
                <h2 className="text-base font-semibold">{card.title}</h2>
                <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">{card.description}</p>
              </div>
              <span className="mt-4 text-xs font-medium text-zinc-900 dark:text-zinc-100">
                Open →
              </span>
            </Link>
          ))}
        </section>
      </main>
    </DashboardShell>
  );
}
