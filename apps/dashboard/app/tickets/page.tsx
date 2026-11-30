"use client";

import { useEffect, useState } from "react";
import { DashboardShell } from "../../components/dashboard-shell";
import { apiRequest, type TicketItem } from "../../lib/api-client";

export default function TicketsPage() {
  const [tickets, setTickets] = useState<TicketItem[]>([]);
  const [statusFilter, setStatusFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function loadTickets(status: string) {
    setLoading(true);
    setError(null);
    try {
      const qs = status ? `?status=${encodeURIComponent(status)}` : "";
      const list = await apiRequest<TicketItem[]>(`/v1/tickets${qs}`);
      setTickets(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load tickets.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    async function init() {
      try {
        const list = await apiRequest<TicketItem[]>("/v1/tickets");
        if (!cancelled) setTickets(list);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load tickets.");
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

  async function handleStatusChange(ticketId: string, status: TicketItem["status"]) {
    setError(null);
    try {
      const updated = await apiRequest<TicketItem>(`/v1/tickets/${ticketId}`, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      setTickets((prev) => prev.map((t) => (t.id === ticketId ? updated : t)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update ticket.");
    }
  }

  return (
    <DashboardShell>
      <div className="flex flex-col gap-6">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Support Tickets</h1>
            <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
              Track escalated customer support tickets across organization projects.
            </p>
          </div>
          <select
            aria-label="Filter tickets by status"
            value={statusFilter}
            onChange={(e) => {
              const next = e.target.value;
              setStatusFilter(next);
              void loadTickets(next);
            }}
            className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm dark:border-zinc-700 dark:bg-zinc-900"
          >
            <option value="">All Statuses</option>
            <option value="open">Open</option>
            <option value="in_progress">In Progress</option>
            <option value="resolved">Resolved</option>
            <option value="closed">Closed</option>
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
          <p className="text-sm text-zinc-500">Loading tickets...</p>
        ) : tickets.length === 0 ? (
          <div className="rounded-xl border border-dashed border-zinc-300 p-8 text-center text-sm text-zinc-500 dark:border-zinc-800">
            No support tickets found.
          </div>
        ) : (
          <ul className="divide-y divide-zinc-200 rounded-xl border border-zinc-200 bg-white dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900">
            {tickets.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center justify-between gap-4 p-4">
                <div>
                  <p className="font-medium">{t.title}</p>
                  <p className="text-xs text-zinc-500">
                    Priority: {t.priority} · Conversation: {t.conversationId.slice(0, 8)}
                  </p>
                </div>
                <select
                  aria-label={`Ticket status for ${t.title}`}
                  value={t.status}
                  onChange={(e) =>
                    void handleStatusChange(t.id, e.target.value as TicketItem["status"])
                  }
                  className="rounded-md border border-zinc-300 bg-transparent px-2.5 py-1 text-xs dark:border-zinc-700"
                >
                  <option value="open">Open</option>
                  <option value="in_progress">In Progress</option>
                  <option value="resolved">Resolved</option>
                  <option value="closed">Closed</option>
                </select>
              </li>
            ))}
          </ul>
        )}
      </div>
    </DashboardShell>
  );
}
