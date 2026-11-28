"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Suspense, useEffect, useState, type FormEvent } from "react";
import {
  apiRequest,
  type DocumentItem,
  type KnowledgeBaseItem,
  type ProjectItem,
  type ProjectKnowledgeBaseItem,
} from "../../../lib/api-client";

function KnowledgeBaseDetailContent() {
  const params = useParams<{ knowledgeBaseId: string }>();
  const knowledgeBaseId = params.knowledgeBaseId;

  const [kb, setKb] = useState<KnowledgeBaseItem | null>(null);
  const [connectedProjects, setConnectedProjects] = useState<ProjectKnowledgeBaseItem[]>([]);
  const [allProjects, setAllProjects] = useState<ProjectItem[]>([]);
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedProjectId, setSelectedProjectId] = useState("");
  const [faqTitle, setFaqTitle] = useState("");
  const [faqContent, setFaqContent] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function fetchDetails() {
      try {
        const [detail, docs, projects] = await Promise.all([
          apiRequest<{
            knowledgeBase: KnowledgeBaseItem;
            connectedProjects: ProjectKnowledgeBaseItem[];
          }>(`/v1/knowledge-bases/${knowledgeBaseId}`),
          apiRequest<DocumentItem[]>(`/v1/knowledge-bases/${knowledgeBaseId}/documents`),
          apiRequest<ProjectItem[]>("/v1/projects"),
        ]);
        if (!cancelled) {
          setKb(detail.knowledgeBase);
          setConnectedProjects(detail.connectedProjects);
          setDocuments(docs);
          setAllProjects(projects);
          if (projects[0]) {
            setSelectedProjectId(projects[0].id);
          }
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load knowledge base details.");
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }
    void fetchDetails();
    return () => {
      cancelled = true;
    };
  }, [knowledgeBaseId]);

  async function handleConnectProject(e: FormEvent) {
    e.preventDefault();
    if (!selectedProjectId) return;
    setBusy(true);
    setError(null);
    try {
      const mapping = await apiRequest<ProjectKnowledgeBaseItem>(
        `/v1/projects/${selectedProjectId}/knowledge-bases/${knowledgeBaseId}`,
        { method: "POST" },
      );
      setConnectedProjects((prev) => {
        const exists = prev.some((m) => m.projectId === mapping.projectId);
        return exists ? prev : [...prev, mapping];
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to connect project.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDisconnectProject(projectId: string) {
    setBusy(true);
    setError(null);
    try {
      await apiRequest(`/v1/projects/${projectId}/knowledge-bases/${knowledgeBaseId}`, {
        method: "DELETE",
      });
      setConnectedProjects((prev) => prev.filter((m) => m.projectId !== projectId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to disconnect project.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateFaq(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const doc = await apiRequest<DocumentItem>(`/v1/knowledge-bases/${knowledgeBaseId}/faqs`, {
        method: "POST",
        body: JSON.stringify({ title: faqTitle.trim(), content: faqContent.trim() }),
      });
      setDocuments((prev) => [doc, ...prev]);
      setFaqTitle("");
      setFaqContent("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create FAQ.");
    } finally {
      setBusy(false);
    }
  }

  async function handleUploadFile(e: FormEvent) {
    e.preventDefault();
    if (!selectedFile) return;
    setBusy(true);
    setError(null);
    try {
      const formData = new FormData();
      formData.append("file", selectedFile);
      const doc = await apiRequest<DocumentItem>(
        `/v1/knowledge-bases/${knowledgeBaseId}/documents`,
        {
          method: "POST",
          body: formData,
        },
      );
      setDocuments((prev) => [doc, ...prev]);
      setSelectedFile(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to upload document.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteDocument(documentId: string) {
    if (!window.confirm("Delete this document source?")) return;
    setBusy(true);
    setError(null);
    try {
      await apiRequest(`/v1/documents/${documentId}`, { method: "DELETE" });
      setDocuments((prev) => prev.filter((d) => d.id !== documentId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete document.");
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <main className="mx-auto w-full max-w-5xl px-6 py-10">
        <p className="text-sm text-zinc-500">Loading knowledge base...</p>
      </main>
    );
  }

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-6 py-10">
      <header className="flex flex-col gap-2 border-b border-zinc-200 pb-6 dark:border-zinc-800">
        <Link
          href="/knowledge-bases"
          className="text-sm font-medium text-zinc-600 hover:text-zinc-900 dark:text-zinc-400"
        >
          ← Back to Knowledge Bases
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">{kb?.name ?? "Knowledge Base"}</h1>
        {kb?.description && (
          <p className="text-sm text-zinc-600 dark:text-zinc-400">{kb.description}</p>
        )}
      </header>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
        >
          {error}
        </div>
      )}

      <section
        aria-labelledby="projects-heading"
        className="rounded-xl border border-zinc-200 p-6 dark:border-zinc-800"
      >
        <h2 id="projects-heading" className="mb-4 text-lg font-medium">
          Connected Projects
        </h2>
        <form onSubmit={handleConnectProject} className="mb-4 flex flex-wrap items-center gap-3">
          <select
            aria-label="Select project to connect"
            value={selectedProjectId}
            onChange={(e) => setSelectedProjectId(e.target.value)}
            className="rounded-lg border border-zinc-300 bg-transparent px-3 py-2 text-sm dark:border-zinc-700"
          >
            {allProjects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.slug})
              </option>
            ))}
          </select>
          <button
            type="submit"
            disabled={busy || !selectedProjectId}
            className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
          >
            Connect Project
          </button>
        </form>

        {connectedProjects.length === 0 ? (
          <p className="text-sm text-zinc-500">No projects connected to this knowledge base yet.</p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {connectedProjects.map((mapping) => {
              const proj = allProjects.find((p) => p.id === mapping.projectId);
              return (
                <li
                  key={mapping.id}
                  className="flex items-center gap-2 rounded-full border border-zinc-200 px-3 py-1 text-sm dark:border-zinc-700"
                >
                  <span>{proj ? proj.name : mapping.projectId}</span>
                  <button
                    type="button"
                    onClick={() => void handleDisconnectProject(mapping.projectId)}
                    className="text-xs text-red-600 hover:underline"
                  >
                    Remove
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <div className="grid gap-6 md:grid-cols-2">
        <section
          aria-labelledby="upload-heading"
          className="rounded-xl border border-zinc-200 p-6 dark:border-zinc-800"
        >
          <h2 id="upload-heading" className="mb-3 text-lg font-medium">
            Upload File (.pdf, .docx, .txt)
          </h2>
          <form onSubmit={handleUploadFile} className="flex flex-col gap-3">
            <input
              type="file"
              accept=".pdf,.docx,.txt"
              onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
              className="text-sm"
            />
            <button
              type="submit"
              disabled={busy || !selectedFile}
              className="self-start rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
            >
              Upload Document
            </button>
          </form>
        </section>

        <section
          aria-labelledby="faq-heading"
          className="rounded-xl border border-zinc-200 p-6 dark:border-zinc-800"
        >
          <h2 id="faq-heading" className="mb-3 text-lg font-medium">
            Add Manual FAQ
          </h2>
          <form onSubmit={handleCreateFaq} className="flex flex-col gap-3">
            <input
              type="text"
              required
              minLength={2}
              value={faqTitle}
              onChange={(e) => setFaqTitle(e.target.value)}
              placeholder="FAQ Title"
              className="rounded-lg border border-zinc-300 bg-transparent px-3 py-2 text-sm dark:border-zinc-700"
            />
            <textarea
              required
              minLength={10}
              rows={3}
              value={faqContent}
              onChange={(e) => setFaqContent(e.target.value)}
              placeholder="FAQ answer or policy text..."
              className="rounded-lg border border-zinc-300 bg-transparent px-3 py-2 text-sm dark:border-zinc-700"
            />
            <button
              type="submit"
              disabled={busy}
              className="self-start rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
            >
              Add FAQ
            </button>
          </form>
        </section>
      </div>

      <section aria-labelledby="sources-heading">
        <h2 id="sources-heading" className="mb-4 text-lg font-medium">
          Registered Sources ({documents.length})
        </h2>
        {documents.length === 0 ? (
          <div className="rounded-xl border border-dashed border-zinc-300 p-8 text-center text-sm text-zinc-500 dark:border-zinc-800">
            No sources registered yet. Upload a file or add an FAQ above.
          </div>
        ) : (
          <ul className="divide-y divide-zinc-200 rounded-xl border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
            {documents.map((doc) => (
              <li key={doc.id} className="flex items-center justify-between gap-4 p-4">
                <div>
                  <p className="font-medium">{doc.title}</p>
                  <p className="text-xs text-zinc-500">
                    Type: {doc.sourceType} · Version {doc.version} · Status: {doc.status}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDeleteDocument(doc.id)}
                  className="rounded-md border border-red-300 px-3 py-1 text-xs font-medium text-red-700 hover:bg-red-50 dark:border-red-900 dark:text-red-300"
                >
                  Delete
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}

export default function KnowledgeBaseDetailPage() {
  return (
    <Suspense
      fallback={
        <main className="mx-auto w-full max-w-5xl px-6 py-10">
          <p className="text-sm text-zinc-500">Loading knowledge base...</p>
        </main>
      }
    >
      <KnowledgeBaseDetailContent />
    </Suspense>
  );
}
