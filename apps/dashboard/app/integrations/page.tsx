"use client";

import { useEffect, useState, type FormEvent } from "react";
import { DashboardShell } from "../../components/dashboard-shell";
import {
  apiRequest,
  getSelectedProjectId,
  type ExternalIntegrationItem,
  type ProjectItem,
  type WebhookDeliveryItem,
  type WebhookItem,
} from "../../lib/api-client";

const AVAILABLE_EVENTS = [
  "conversation.started",
  "message.created",
  "conversation.handover_requested",
  "conversation.resolved",
  "ticket.created",
  "ticket.updated",
  "feedback.submitted",
  "webhook.test",
];

export default function IntegrationsPage() {
  const [project, setProject] = useState<ProjectItem | null>(null);
  const [webhooks, setWebhooks] = useState<WebhookItem[]>([]);
  const [deliveries, setDeliveries] = useState<WebhookDeliveryItem[]>([]);
  const [selectedWebhookId, setSelectedWebhookId] = useState<string | null>(null);
  const [integrations, setIntegrations] = useState<ExternalIntegrationItem[]>([]);
  const [oneTimeSecret, setOneTimeSecret] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Webhook form state
  const [hookUrl, setHookUrl] = useState("");
  const [hookDesc, setHookDesc] = useState("");
  const [selectedEvents, setSelectedEvents] = useState<string[]>([
    "conversation.handover_requested",
    "ticket.created",
  ]);

  // Integration form state
  const [intName, setIntName] = useState("");
  const [intDesc, setIntDesc] = useState("");
  const [intBaseUrl, setIntBaseUrl] = useState("");
  const [intPaths, setIntPaths] = useState("/orders");
  const [intMethod, setIntMethod] = useState<"GET" | "POST">("GET");
  const [intAuthType, setIntAuthType] = useState<"none" | "bearer" | "header">("none");
  const [intSecret, setIntSecret] = useState("");
  const [intRequiresApproval, setIntRequiresApproval] = useState(true);

  async function loadProjectIntegrations(pid: string) {
    setLoading(true);
    setError(null);
    try {
      const [proj, hooks, ints] = await Promise.all([
        apiRequest<ProjectItem>(`/v1/projects/${pid}`),
        apiRequest<WebhookItem[]>(`/v1/projects/${pid}/webhooks`),
        apiRequest<ExternalIntegrationItem[]>(`/v1/projects/${pid}/integrations`),
      ]);
      setProject(proj);
      setWebhooks(hooks);
      setIntegrations(ints);
      setDeliveries([]);
      setSelectedWebhookId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load project integrations.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    async function init() {
      const pid = getSelectedProjectId();
      if (!pid) {
        if (!cancelled) setLoading(false);
        return;
      }
      try {
        const [proj, hooks, ints] = await Promise.all([
          apiRequest<ProjectItem>(`/v1/projects/${pid}`),
          apiRequest<WebhookItem[]>(`/v1/projects/${pid}/webhooks`),
          apiRequest<ExternalIntegrationItem[]>(`/v1/projects/${pid}/integrations`),
        ]);
        if (!cancelled) {
          setProject(proj);
          setWebhooks(hooks);
          setIntegrations(ints);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load project integrations.");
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

  function toggleEvent(ev: string) {
    setSelectedEvents((prev) =>
      prev.includes(ev) ? prev.filter((item) => item !== ev) : [...prev, ev],
    );
  }

  async function handleCreateWebhook(e: FormEvent) {
    e.preventDefault();
    if (!project || !hookUrl.trim() || selectedEvents.length === 0) return;
    setBusy(true);
    setError(null);
    setOneTimeSecret(null);
    try {
      const created = await apiRequest<{ webhook: WebhookItem; secret: string }>(
        `/v1/projects/${project.id}/webhooks`,
        {
          method: "POST",
          body: JSON.stringify({
            url: hookUrl.trim(),
            ...(hookDesc.trim() ? { description: hookDesc.trim() } : {}),
            events: selectedEvents,
          }),
        },
      );
      setWebhooks((prev) => [created.webhook, ...prev]);
      setOneTimeSecret(created.secret);
      setHookUrl("");
      setHookDesc("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create webhook.");
    } finally {
      setBusy(false);
    }
  }

  async function handleLoadDeliveries(webhookId: string) {
    if (!project) return;
    setSelectedWebhookId(webhookId);
    setError(null);
    try {
      const items = await apiRequest<WebhookDeliveryItem[]>(
        `/v1/projects/${project.id}/webhooks/${webhookId}/deliveries`,
      );
      setDeliveries(items);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load deliveries.");
    }
  }

  async function handleTestWebhook(webhookId: string) {
    if (!project) return;
    setError(null);
    try {
      const del = await apiRequest<WebhookDeliveryItem>(
        `/v1/projects/${project.id}/webhooks/${webhookId}/test`,
        { method: "POST" },
      );
      setSelectedWebhookId(webhookId);
      setDeliveries((prev) => [del, ...prev]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to test webhook.");
    }
  }

  async function handleRotateSecret(webhookId: string) {
    if (!project) return;
    setError(null);
    try {
      const res = await apiRequest<{ webhook: WebhookItem; secret: string }>(
        `/v1/projects/${project.id}/webhooks/${webhookId}/rotate-secret`,
        { method: "POST" },
      );
      setOneTimeSecret(res.secret);
      setWebhooks((prev) => prev.map((w) => (w.id === webhookId ? res.webhook : w)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to rotate webhook secret.");
    }
  }

  async function handleDeleteWebhook(webhookId: string) {
    if (!project) return;
    setError(null);
    try {
      await apiRequest<{ deleted: boolean }>(`/v1/projects/${project.id}/webhooks/${webhookId}`, {
        method: "DELETE",
      });
      setWebhooks((prev) => prev.filter((w) => w.id !== webhookId));
      if (selectedWebhookId === webhookId) {
        setSelectedWebhookId(null);
        setDeliveries([]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete webhook.");
    }
  }

  async function handleCreateIntegration(e: FormEvent) {
    e.preventDefault();
    if (!project || !intName.trim() || !intBaseUrl.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const allowedPaths = intPaths
        .split(",")
        .map((p) => p.trim())
        .filter((p) => p.length > 0);
      const created = await apiRequest<ExternalIntegrationItem>(
        `/v1/projects/${project.id}/integrations`,
        {
          method: "POST",
          body: JSON.stringify({
            name: intName.trim(),
            description: intDesc.trim() || "External API integration",
            baseUrl: intBaseUrl.trim(),
            allowedPaths,
            method: intMethod,
            authType: intAuthType,
            ...(intAuthType !== "none" && intSecret.trim() ? { secret: intSecret.trim() } : {}),
            requiresApproval: intRequiresApproval,
          }),
        },
      );
      setIntegrations((prev) => [created, ...prev]);
      setIntName("");
      setIntDesc("");
      setIntBaseUrl("");
      setIntSecret("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create integration.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteIntegration(integrationId: string) {
    if (!project) return;
    setError(null);
    try {
      await apiRequest<{ deleted: boolean }>(
        `/v1/projects/${project.id}/integrations/${integrationId}`,
        { method: "DELETE" },
      );
      setIntegrations((prev) => prev.filter((i) => i.id !== integrationId));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete integration.");
    }
  }

  const embedSnippet = project
    ? `<script\n  src="https://cdn.resolveai.example/widget.global.js"\n  data-resolveai-public-id="${project.publicId}"\n  data-resolveai-api-url="${process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:4000"}"\n  defer\n></script>`
    : "";

  return (
    <DashboardShell
      onContextChange={({ projectId }) => {
        if (projectId && projectId !== project?.id) {
          void loadProjectIntegrations(projectId);
        }
      }}
    >
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Widget, Webhooks & External Integrations
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Embed the public widget cleanly, manage signed HMAC webhooks, and govern external API
            allowlists.
          </p>
        </div>

        {error ? (
          <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            {error}
          </div>
        ) : null}

        {oneTimeSecret ? (
          <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
            <p className="font-semibold">Copy your webhook signing secret now (shown once):</p>
            <code className="mt-2 block break-all rounded bg-white p-2 font-mono text-xs text-slate-900">
              {oneTimeSecret}
            </code>
          </div>
        ) : null}

        {loading ? (
          <p className="text-sm text-slate-500">Loading integration settings...</p>
        ) : !project ? (
          <div className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600">
            Select or create a project first under Projects & Keys.
          </div>
        ) : (
          <div className="space-y-6">
            <section className="rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="font-semibold text-slate-900">Embeddable Widget Snippet</h2>
              <p className="mt-1 text-xs text-slate-600">
                Uses your project&apos;s public identifier (<code>{project.publicId}</code>). Never
                embed secret API keys in client HTML.
              </p>
              <pre className="mt-3 overflow-x-auto rounded-lg bg-slate-900 p-3 text-xs text-slate-100">
                <code>{embedSnippet}</code>
              </pre>
            </section>

            <div className="grid gap-6 lg:grid-cols-2">
              <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
                <h2 className="font-semibold text-slate-900">Webhooks</h2>
                <form onSubmit={handleCreateWebhook} className="space-y-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700">Endpoint URL</label>
                    <input
                      required
                      type="url"
                      value={hookUrl}
                      onChange={(e) => setHookUrl(e.target.value)}
                      placeholder="https://hooks.yourdomain.com/resolveai"
                      className="mt-1 w-full rounded border border-slate-300 px-3 py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Description (optional)
                    </label>
                    <input
                      value={hookDesc}
                      onChange={(e) => setHookDesc(e.target.value)}
                      placeholder="CRM sync"
                      className="mt-1 w-full rounded border border-slate-300 px-3 py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <span className="block text-xs font-medium text-slate-700">Events</span>
                    <div className="mt-1 flex flex-wrap gap-2">
                      {AVAILABLE_EVENTS.map((ev) => (
                        <label key={ev} className="flex items-center gap-1 text-xs text-slate-700">
                          <input
                            type="checkbox"
                            checked={selectedEvents.includes(ev)}
                            onChange={() => toggleEvent(ev)}
                          />
                          {ev}
                        </label>
                      ))}
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={busy}
                    className="rounded-lg bg-slate-900 px-4 py-1.5 text-sm font-medium text-white disabled:opacity-50"
                  >
                    Create Webhook
                  </button>
                </form>

                {webhooks.length === 0 ? (
                  <p className="text-sm text-slate-500">No webhooks configured for this project.</p>
                ) : (
                  <ul className="space-y-2 border-t border-slate-100 pt-3">
                    {webhooks.map((w) => (
                      <li key={w.id} className="rounded border border-slate-200 p-3 text-sm">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono text-xs text-slate-900">{w.url}</span>
                          <div className="flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleTestWebhook(w.id)}
                              className="rounded border border-slate-300 px-2 py-0.5 text-xs"
                            >
                              Test
                            </button>
                            <button
                              type="button"
                              onClick={() => handleLoadDeliveries(w.id)}
                              className="rounded border border-slate-300 px-2 py-0.5 text-xs"
                            >
                              Deliveries
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRotateSecret(w.id)}
                              className="rounded border border-slate-300 px-2 py-0.5 text-xs"
                            >
                              Rotate Secret
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteWebhook(w.id)}
                              className="rounded border border-red-200 px-2 py-0.5 text-xs text-red-700"
                            >
                              Delete
                            </button>
                          </div>
                        </div>
                        <p className="mt-1 text-xs text-slate-500">
                          Prefix: <code>{w.secretPrefix}</code> · Events: {w.events.join(", ")}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}

                {selectedWebhookId ? (
                  <div className="border-t border-slate-100 pt-3">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-600">
                      Recent Deliveries
                    </h3>
                    {deliveries.length === 0 ? (
                      <p className="mt-1 text-xs text-slate-500">No delivery attempts yet.</p>
                    ) : (
                      <ul className="mt-2 space-y-1.5">
                        {deliveries.map((d) => (
                          <li
                            key={d.id}
                            className="flex items-center justify-between rounded bg-slate-50 px-2.5 py-1.5 text-xs"
                          >
                            <span>
                              <strong>{d.eventType}</strong> ({d.status}, attempts: {d.attemptCount}
                              )
                            </span>
                            {d.lastHttpStatus ? <span>HTTP {d.lastHttpStatus}</span> : null}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ) : null}
              </section>

              <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
                <h2 className="font-semibold text-slate-900">External API Integrations</h2>
                <form onSubmit={handleCreateIntegration} className="space-y-3">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-medium text-slate-700">Name</label>
                      <input
                        required
                        value={intName}
                        onChange={(e) => setIntName(e.target.value)}
                        placeholder="orders_api"
                        className="mt-1 w-full rounded border border-slate-300 px-3 py-1.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700">Method</label>
                      <select
                        value={intMethod}
                        onChange={(e) => setIntMethod(e.target.value as "GET" | "POST")}
                        className="mt-1 w-full rounded border border-slate-300 px-3 py-1.5 text-sm"
                      >
                        <option value="GET">GET</option>
                        <option value="POST">POST</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">Base URL</label>
                    <input
                      required
                      type="url"
                      value={intBaseUrl}
                      onChange={(e) => setIntBaseUrl(e.target.value)}
                      placeholder="https://api.yourdomain.com"
                      className="mt-1 w-full rounded border border-slate-300 px-3 py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Allowlisted Paths (comma-separated)
                    </label>
                    <input
                      required
                      value={intPaths}
                      onChange={(e) => setIntPaths(e.target.value)}
                      placeholder="/orders, /customers"
                      className="mt-1 w-full rounded border border-slate-300 px-3 py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700">Description</label>
                    <input
                      value={intDesc}
                      onChange={(e) => setIntDesc(e.target.value)}
                      placeholder="Read customer order status"
                      className="mt-1 w-full rounded border border-slate-300 px-3 py-1.5 text-sm"
                    />
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-medium text-slate-700">Auth Type</label>
                      <select
                        value={intAuthType}
                        onChange={(e) =>
                          setIntAuthType(e.target.value as "none" | "bearer" | "header")
                        }
                        className="mt-1 w-full rounded border border-slate-300 px-3 py-1.5 text-sm"
                      >
                        <option value="none">None</option>
                        <option value="bearer">Bearer Token</option>
                        <option value="header">Custom Header</option>
                      </select>
                    </div>
                    {intAuthType !== "none" ? (
                      <div>
                        <label className="block text-xs font-medium text-slate-700">
                          Secret (encrypted at rest)
                        </label>
                        <input
                          type="password"
                          value={intSecret}
                          onChange={(e) => setIntSecret(e.target.value)}
                          className="mt-1 w-full rounded border border-slate-300 px-3 py-1.5 text-sm"
                        />
                      </div>
                    ) : null}
                  </div>
                  <label className="flex items-center gap-2 text-xs text-slate-700">
                    <input
                      type="checkbox"
                      checked={intRequiresApproval}
                      onChange={(e) => setIntRequiresApproval(e.target.checked)}
                    />
                    Require explicit approval before execution
                  </label>
                  <button
                    type="submit"
                    disabled={busy}
                    className="rounded-lg bg-slate-900 px-4 py-1.5 text-sm font-medium text-white disabled:opacity-50"
                  >
                    Register Integration
                  </button>
                </form>

                {integrations.length === 0 ? (
                  <p className="text-sm text-slate-500">No external integrations registered.</p>
                ) : (
                  <ul className="space-y-2 border-t border-slate-100 pt-3">
                    {integrations.map((item) => (
                      <li key={item.id} className="rounded border border-slate-200 p-3 text-sm">
                        <div className="flex items-center justify-between">
                          <div>
                            <p className="font-medium text-slate-900">{item.name}</p>
                            <p className="text-xs text-slate-500">
                              {item.method} {item.baseUrl} ({item.allowedPaths.join(", ")})
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDeleteIntegration(item.id)}
                            className="rounded border border-red-200 px-2 py-0.5 text-xs text-red-700"
                          >
                            Delete
                          </button>
                        </div>
                        <p className="mt-1 text-xs text-slate-500">
                          Timeout: {item.timeoutMs}ms · Approval:{" "}
                          {item.requiresApproval ? "Required" : "Auto"} · Secret:{" "}
                          {item.hasSecret ? (item.secretHint ?? "Stored") : "None"}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          </div>
        )}
      </div>
    </DashboardShell>
  );
}
