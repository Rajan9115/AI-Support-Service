"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { apiRequest, type KnowledgeBaseItem } from "../../lib/api-client";

export default function KnowledgeBasesPage() {
  const [items, setItems] = useState<KnowledgeBaseItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function fetchKnowledgeBases() {
      try {
        const data = await apiRequest<KnowledgeBaseItem[]>("/v1/knowledge-bases");
        if (!cancelled) {
          setItems(data);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load knowledge bases.");
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }
    void fetchKnowledgeBases();
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    if (name.trim().length < 2) {
      setError("Knowledge base name must be at least 2 characters.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const created = await apiRequest<KnowledgeBaseItem>("/v1/knowledge-bases", {
        method: "POST",
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim() || undefined,
        }),
      });
      setItems((prev) => [created, ...prev]);
      setName("");
      setDescription("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create knowledge base.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-6 py-10">
      <header className="flex flex-col gap-2 border-b border-zinc-200 pb-6 dark:border-zinc-800">
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-semibold tracking-tight">Knowledge Bases</h1>
          <Link
            href="/"
            className="text-sm font-medium text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
          >
            Back to Overview
          </Link>
        </div>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Create organization-owned knowledge bases and share them across projects.
        </p>
      </header>

      <section
        aria-labelledby="create-kb-heading"
        className="rounded-xl border border-zinc-200 p-6 dark:border-zinc-800"
      >
        <h2 id="create-kb-heading" className="mb-4 text-lg font-medium">
          Create Knowledge Base
        </h2>
        <form onSubmit={handleCreate} className="flex flex-col gap-4 sm:flex-row sm:items-end">
          <div className="flex flex-1 flex-col gap-1.5">
            <label htmlFor="kb-name" className="text-sm font-medium">
              Name
            </label>
            <input
              id="kb-name"
              type="text"
              required
              minLength={2}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Product Help Center"
              className="rounded-lg border border-zinc-300 bg-transparent px-3 py-2 text-sm focus:border-zinc-900 focus:outline-none dark:border-zinc-700"
            />
          </div>
          <div className="flex flex-1 flex-col gap-1.5">
            <label htmlFor="kb-desc" className="text-sm font-medium">
              Description (optional)
            </label>
            <input
              id="kb-desc"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Public docs and billing policies"
              className="rounded-lg border border-zinc-300 bg-transparent px-3 py-2 text-sm focus:border-zinc-900 focus:outline-none dark:border-zinc-700"
            />
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
          >
            {submitting ? "Creating..." : "Create"}
          </button>
        </form>
      </section>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
        >
          {error}
        </div>
      )}

      <section aria-labelledby="kb-list-heading">
        <h2 id="kb-list-heading" className="mb-4 text-lg font-medium">
          Organization Knowledge Bases
        </h2>
        {loading ? (
          <p className="text-sm text-zinc-500">Loading knowledge bases...</p>
        ) : items.length === 0 ? (
          <div className="rounded-xl border border-dashed border-zinc-300 p-8 text-center text-sm text-zinc-500 dark:border-zinc-800">
            No knowledge bases yet. Create one above to start registering documents and FAQs.
          </div>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2">
            {items.map((kb) => (
              <li
                key={kb.id}
                className="flex flex-col justify-between rounded-xl border border-zinc-200 p-5 dark:border-zinc-800"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-medium">{kb.name}</h3>
                    <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-xs font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                      {kb.status}
                    </span>
                  </div>
                  {kb.description && (
                    <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
                      {kb.description}
                    </p>
                  )}
                  <p className="mt-3 text-xs text-zinc-500">
                    Model: {kb.embeddingModel} ({kb.embeddingDimensions}d, v{kb.indexVersion})
                  </p>
                </div>
                <div className="mt-4 pt-3 border-t border-zinc-100 dark:border-zinc-800">
                  <Link
                    href={`/knowledge-bases/${kb.id}`}
                    className="text-sm font-medium text-zinc-900 underline-offset-4 hover:underline dark:text-zinc-100"
                  >
                    Manage sources & connected projects →
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
