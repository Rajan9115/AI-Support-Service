import Link from "next/link";

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col justify-center gap-6 px-6 py-16">
      <div className="flex flex-col gap-3">
        <span className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
          ResolveAI Control Plane
        </span>
        <h1 className="text-3xl font-semibold tracking-tight">
          Multi-tenant AI Customer Support Infrastructure
        </h1>
        <p className="max-w-2xl text-base text-zinc-600 dark:text-zinc-400">
          Manage organization knowledge bases, connect sources to projects, and configure grounded
          AI support agents.
        </p>
      </div>
      <div className="flex flex-wrap gap-3">
        <Link
          href="/knowledge-bases"
          className="rounded-lg bg-zinc-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900"
        >
          Manage Knowledge Bases
        </Link>
      </div>
    </main>
  );
}
