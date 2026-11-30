"use client";

import { useEffect, useState, type FormEvent } from "react";
import { DashboardShell } from "../../components/dashboard-shell";
import { apiRequest, type ConversationItem, type MessageItem } from "../../lib/api-client";

const STATUS_OPTIONS = [
  { value: "", label: "All Statuses" },
  { value: "handover_requested", label: "Handover Requested" },
  { value: "human_active", label: "Human Active" },
  { value: "ai_active", label: "AI Active" },
  { value: "resolved", label: "Resolved" },
];

export default function InboxPage() {
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<{
    conversation: ConversationItem;
    messages: MessageItem[];
  } | null>(null);
  const [statusFilter, setStatusFilter] = useState("");
  const [offset, setOffset] = useState(0);
  const [replyText, setReplyText] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const limit = 20;

  async function fetchInbox(status: string, pageOffset: number) {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        limit: String(limit),
        offset: String(pageOffset),
        ...(status ? { status } : {}),
      });
      const list = await apiRequest<ConversationItem[]>(`/v1/conversations?${qs.toString()}`);
      setConversations(list);
      if (list[0]) {
        setSelectedId(list[0].id);
        const det = await apiRequest<{ conversation: ConversationItem; messages: MessageItem[] }>(
          `/v1/conversations/${list[0].id}`,
        );
        setDetail(det);
      } else {
        setSelectedId(null);
        setDetail(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load support inbox.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    async function init() {
      try {
        const qs = new URLSearchParams({ limit: String(limit), offset: "0" });
        const list = await apiRequest<ConversationItem[]>(`/v1/conversations?${qs.toString()}`);
        if (cancelled) return;
        setConversations(list);
        if (list[0]) {
          setSelectedId(list[0].id);
          const det = await apiRequest<{ conversation: ConversationItem; messages: MessageItem[] }>(
            `/v1/conversations/${list[0].id}`,
          );
          if (!cancelled) setDetail(det);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load support inbox.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void init();
    return () => {
      cancelled = true;
    };
  }, []);

  async function selectConversation(id: string) {
    setSelectedId(id);
    setError(null);
    try {
      const det = await apiRequest<{ conversation: ConversationItem; messages: MessageItem[] }>(
        `/v1/conversations/${id}`,
      );
      setDetail(det);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load conversation.");
    }
  }

  async function handleSendReply(e: FormEvent) {
    e.preventDefault();
    if (!selectedId || !replyText.trim()) return;
    setError(null);
    try {
      const res = await apiRequest<{ conversation: ConversationItem; message: MessageItem }>(
        `/v1/conversations/${selectedId}/messages`,
        {
          method: "POST",
          body: JSON.stringify({ content: replyText.trim() }),
        },
      );
      setDetail((prev) =>
        prev ? { conversation: res.conversation, messages: [...prev.messages, res.message] } : prev,
      );
      setConversations((prev) =>
        prev.map((c) => (c.id === res.conversation.id ? res.conversation : c)),
      );
      setReplyText("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send reply.");
    }
  }

  async function handleResolve() {
    if (!selectedId) return;
    setError(null);
    try {
      const updated = await apiRequest<ConversationItem>(
        `/v1/conversations/${selectedId}/resolve`,
        { method: "POST" },
      );
      setDetail((prev) => (prev ? { ...prev, conversation: updated } : prev));
      setConversations((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to resolve conversation.");
    }
  }

  return (
    <DashboardShell>
      <div className="flex flex-col gap-6">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Support Inbox</h1>
            <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
              Handle AI escalations, reply to customers, and resolve conversations.
            </p>
          </div>
          <select
            aria-label="Filter conversations by status"
            value={statusFilter}
            onChange={(e) => {
              const next = e.target.value;
              setStatusFilter(next);
              setOffset(0);
              void fetchInbox(next, 0);
            }}
            className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900"
          >
            {STATUS_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </header>

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
          >
            {error}
          </div>
        )}

        {loading ? (
          <p className="text-sm text-zinc-500">Loading conversations...</p>
        ) : conversations.length === 0 ? (
          <div className="rounded-xl border border-dashed border-zinc-300 p-8 text-center text-sm text-zinc-500 dark:border-zinc-800">
            No conversations found for this filter.
          </div>
        ) : (
          <div className="grid gap-6 md:grid-cols-3">
            <aside className="flex flex-col gap-3 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
              <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {conversations.map((c) => (
                  <li key={c.id} className="py-2.5">
                    <button
                      type="button"
                      onClick={() => void selectConversation(c.id)}
                      className={`w-full text-left ${selectedId === c.id ? "font-semibold" : ""}`}
                    >
                      <div className="flex items-center justify-between text-sm">
                        <span>{c.endUserId ?? `Guest ${c.id.slice(0, 6)}`}</span>
                        <span className="rounded bg-zinc-100 px-2 py-0.5 text-xs dark:bg-zinc-800">
                          {c.status}
                        </span>
                      </div>
                      {c.handoverReason && (
                        <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">
                          Reason: {c.handoverReason}
                        </p>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
              <div className="flex items-center justify-between pt-2 text-xs">
                <button
                  type="button"
                  disabled={offset === 0}
                  onClick={() => {
                    const next = Math.max(0, offset - limit);
                    setOffset(next);
                    void fetchInbox(statusFilter, next);
                  }}
                  className="rounded border border-zinc-300 px-2.5 py-1 disabled:opacity-40 dark:border-zinc-700"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={conversations.length < limit}
                  onClick={() => {
                    const next = offset + limit;
                    setOffset(next);
                    void fetchInbox(statusFilter, next);
                  }}
                  className="rounded border border-zinc-300 px-2.5 py-1 disabled:opacity-40 dark:border-zinc-700"
                >
                  Next
                </button>
              </div>
            </aside>

            {detail && (
              <section className="md:col-span-2 flex flex-col justify-between rounded-xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
                <div>
                  <div className="flex items-center justify-between border-b border-zinc-200 pb-3 dark:border-zinc-800">
                    <div>
                      <h2 className="font-semibold">
                        Conversation {detail.conversation.id.slice(0, 8)}
                      </h2>
                      <p className="text-xs text-zinc-500">Status: {detail.conversation.status}</p>
                    </div>
                    {detail.conversation.status !== "resolved" && (
                      <button
                        type="button"
                        onClick={() => void handleResolve()}
                        className="rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-medium dark:border-zinc-700"
                      >
                        Mark Resolved
                      </button>
                    )}
                  </div>

                  <ul className="my-4 flex max-h-96 flex-col gap-3 overflow-y-auto">
                    {detail.messages.map((m) => (
                      <li
                        key={m.id}
                        className="rounded-lg border border-zinc-100 bg-zinc-50 p-3 text-sm dark:border-zinc-800 dark:bg-zinc-950"
                      >
                        <p className="text-xs font-semibold uppercase text-zinc-500">
                          {m.senderType}
                        </p>
                        <p className="mt-1">{m.content}</p>
                      </li>
                    ))}
                  </ul>
                </div>

                <form
                  onSubmit={handleSendReply}
                  className="flex gap-2 border-t border-zinc-200 pt-4 dark:border-zinc-800"
                >
                  <input
                    required
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder="Write a human support reply..."
                    className="flex-1 rounded-lg border border-zinc-300 bg-transparent px-3 py-2 text-sm dark:border-zinc-700"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white dark:bg-zinc-100 dark:text-zinc-900"
                  >
                    Send Reply
                  </button>
                </form>
              </section>
            )}
          </div>
        )}
      </div>
    </DashboardShell>
  );
}
