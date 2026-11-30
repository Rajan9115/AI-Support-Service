"use client";

import { useEffect, useState, type FormEvent } from "react";
import { DashboardShell } from "../../components/dashboard-shell";
import {
  apiRequest,
  getSelectedProjectId,
  type AnalyticsOverviewItem,
  type AuditLogItem,
} from "../../lib/api-client";

function formatPercent(used: number, limit: number): number {
  if (limit <= 0) return 0;
  return Math.min(100, Math.round((used / limit) * 100));
}

export default function AnalyticsPage() {
  const [overview, setOverview] = useState<AnalyticsOverviewItem | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [scopeProjectId, setScopeProjectId] = useState<string | null>(null);
  const [retentionDays, setRetentionDays] = useState("90");
  const [retentionNotice, setRetentionNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function loadAnalytics(projectId?: string | null) {
    setLoading(true);
    setError(null);
    try {
      const qs = projectId ? `?projectId=${encodeURIComponent(projectId)}` : "";
      const [ov, logs] = await Promise.all([
        apiRequest<AnalyticsOverviewItem>(`/v1/analytics/overview${qs}`),
        apiRequest<AuditLogItem[]>("/v1/analytics/audit-logs?limit=25").catch(() => []),
      ]);
      setOverview(ov);
      setAuditLogs(logs);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load analytics.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    async function init() {
      const pid = getSelectedProjectId();
      if (!cancelled) setScopeProjectId(pid);
      try {
        const qs = pid ? `?projectId=${encodeURIComponent(pid)}` : "";
        const [ov, logs] = await Promise.all([
          apiRequest<AnalyticsOverviewItem>(`/v1/analytics/overview${qs}`),
          apiRequest<AuditLogItem[]>("/v1/analytics/audit-logs?limit=25").catch(() => []),
        ]);
        if (!cancelled) {
          setOverview(ov);
          setAuditLogs(logs);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load analytics.");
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

  async function handleRetentionSubmit(e: FormEvent) {
    e.preventDefault();
    const parsedDays = Number.parseInt(retentionDays, 10);
    if (!Number.isFinite(parsedDays) || parsedDays < 7) {
      setError("Retention period must be at least 7 days.");
      return;
    }
    setBusy(true);
    setError(null);
    setRetentionNotice(null);
    try {
      const res = await apiRequest<{ deletedCount: number; cutoffDate: string }>(
        "/v1/analytics/audit-logs/retention",
        {
          method: "POST",
          body: JSON.stringify({ retentionDays: parsedDays }),
        },
      );
      setRetentionNotice(
        `Retention applied: purged ${res.deletedCount} audit entries older than ${new Date(res.cutoffDate).toLocaleDateString()}.`,
      );
      await loadAnalytics(scopeProjectId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to apply audit retention.");
    } finally {
      setBusy(false);
    }
  }

  const totalTokens = overview
    ? overview.usage.currentPeriod.ai_input_tokens + overview.usage.currentPeriod.ai_output_tokens
    : 0;

  return (
    <DashboardShell
      onContextChange={({ projectId }) => {
        if (projectId !== scopeProjectId) {
          setScopeProjectId(projectId);
          void loadAnalytics(projectId);
        }
      }}
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Analytics, Quotas & Audit Logs</h1>
            <p className="mt-1 text-sm text-slate-600">
              Monitor metered plan usage, support resolution performance, and governance audit logs.
            </p>
          </div>
          {overview ? (
            <span className="rounded-full bg-slate-900 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-white">
              Plan: {overview.plan}
            </span>
          ) : null}
        </div>

        {error ? (
          <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            {error}
          </div>
        ) : null}

        {retentionNotice ? (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
            {retentionNotice}
          </div>
        ) : null}

        {loading ? (
          <p className="text-sm text-slate-500">Loading usage and analytics...</p>
        ) : !overview ? (
          <div className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600">
            No analytics data available.
          </div>
        ) : (
          <div className="space-y-6">
            <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="text-xs font-medium text-slate-500">Monthly Runtime Messages</p>
                <p className="mt-1 text-xl font-bold text-slate-900">
                  {overview.usage.currentPeriod.runtime_message.toLocaleString()} /{" "}
                  {overview.quotas.monthlyRuntimeMessages.toLocaleString()}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {formatPercent(
                    overview.usage.currentPeriod.runtime_message,
                    overview.quotas.monthlyRuntimeMessages,
                  )}
                  % used
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="text-xs font-medium text-slate-500">Monthly AI Tokens</p>
                <p className="mt-1 text-xl font-bold text-slate-900">
                  {totalTokens.toLocaleString()} /{" "}
                  {overview.quotas.monthlyAiTokens.toLocaleString()}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {formatPercent(totalTokens, overview.quotas.monthlyAiTokens)}% used
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="text-xs font-medium text-slate-500">Tool Executions (Month)</p>
                <p className="mt-1 text-xl font-bold text-slate-900">
                  {overview.usage.currentPeriod.tool_execution.toLocaleString()} /{" "}
                  {overview.quotas.monthlyToolExecutions.toLocaleString()}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Chunks ingested: {overview.usage.currentPeriod.ingestion_chunks.toLocaleString()}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <p className="text-xs font-medium text-slate-500">Active Projects</p>
                <p className="mt-1 text-xl font-bold text-slate-900">
                  {overview.projectCount} / {overview.quotas.maxProjects}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Rate cap: {overview.quotas.requestsPerMinute} req/min
                </p>
              </div>
            </section>

            <section className="grid gap-4 lg:grid-cols-3">
              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <h2 className="font-semibold text-slate-900">Conversations & CSAT</h2>
                <p className="mt-2 text-2xl font-bold text-slate-900">
                  {overview.conversations.total} total
                </p>
                <p className="mt-1 text-xs text-slate-600">
                  Resolution rate: {overview.conversations.resolutionRatePercent}% · Handover queue:{" "}
                  {overview.conversations.byStatus.handover_requested ?? 0}
                </p>
                <p className="mt-2 text-xs text-slate-500">
                  Feedback: +{overview.conversations.feedback.positive} / -
                  {overview.conversations.feedback.negative}
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <h2 className="font-semibold text-slate-900">Tickets & Ingestion</h2>
                <p className="mt-2 text-2xl font-bold text-slate-900">
                  {overview.tickets.total} tickets
                </p>
                <p className="mt-1 text-xs text-slate-600">
                  Open: {overview.tickets.byStatus.open ?? 0} · In progress:{" "}
                  {overview.tickets.byStatus.in_progress ?? 0} · Resolved:{" "}
                  {overview.tickets.byStatus.resolved ?? 0}
                </p>
                <p className="mt-2 text-xs text-slate-500">
                  Docs indexed: {overview.ingestion.completedDocuments} /{" "}
                  {overview.ingestion.totalDocuments} ({overview.ingestion.totalChunks} chunks)
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <h2 className="font-semibold text-slate-900">API Telemetry</h2>
                {overview.runtimeMetrics ? (
                  <div className="mt-2 space-y-1 text-xs text-slate-600">
                    <p>HTTP Requests: {overview.runtimeMetrics.httpRequestsTotal}</p>
                    <p>Avg Latency: {overview.runtimeMetrics.httpDurationAvgMs} ms</p>
                    <p>Quota Rejections: {overview.runtimeMetrics.quotaRejectionsTotal}</p>
                    <p>AI Provider Errors: {overview.runtimeMetrics.aiProviderErrorsTotal}</p>
                  </div>
                ) : (
                  <p className="mt-2 text-xs text-slate-500">Metrics snapshot unavailable.</p>
                )}
              </div>
            </section>

            <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="font-semibold text-slate-900">Audit Logs & Retention</h2>
                  <p className="text-xs text-slate-500">
                    Recent security and administrative operations in your organization.
                  </p>
                </div>
                <form onSubmit={handleRetentionSubmit} className="flex items-center gap-2">
                  <label htmlFor="retentionDays" className="text-xs text-slate-600">
                    Purge older than (days):
                  </label>
                  <input
                    id="retentionDays"
                    type="number"
                    min={7}
                    max={3650}
                    value={retentionDays}
                    onChange={(e) => setRetentionDays(e.target.value)}
                    className="w-20 rounded border border-slate-300 px-2 py-1 text-xs"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="rounded bg-slate-900 px-3 py-1 text-xs font-medium text-white disabled:opacity-50"
                  >
                    Apply Retention
                  </button>
                </form>
              </div>

              {auditLogs.length === 0 ? (
                <p className="text-sm text-slate-500">
                  No audit events available or admin permissions required.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-2 pr-3">Timestamp</th>
                        <th className="py-2 pr-3">Action</th>
                        <th className="py-2 pr-3">Resource</th>
                        <th className="py-2 pr-3">Actor</th>
                        <th className="py-2">Request ID</th>
                      </tr>
                    </thead>
                    <tbody>
                      {auditLogs.map((log) => (
                        <tr key={log.id} className="border-b border-slate-100">
                          <td className="py-2 pr-3 text-slate-500">
                            {new Date(log.createdAt).toLocaleString()}
                          </td>
                          <td className="py-2 pr-3 font-medium text-slate-900">{log.action}</td>
                          <td className="py-2 pr-3 text-slate-700">
                            {log.resourceType}:{log.resourceId}
                          </td>
                          <td className="py-2 pr-3 text-slate-600">
                            {log.actorType}:{log.actorId}
                          </td>
                          <td className="py-2 font-mono text-slate-500">{log.requestId}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </DashboardShell>
  );
}
