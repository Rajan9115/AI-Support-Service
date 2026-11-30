"use client";

import { useEffect, useState, type FormEvent } from "react";
import { DashboardShell } from "../../components/dashboard-shell";
import {
  apiRequest,
  getSelectedProjectId,
  type AgentConfigItem,
  type PromptVersionItem,
} from "../../lib/api-client";

export default function AgentStudioPage() {
  const [projectId, setProjectId] = useState<string | null>(null);
  const [agent, setAgent] = useState<AgentConfigItem | null>(null);
  const [prompts, setPrompts] = useState<PromptVersionItem[]>([]);
  const [agentName, setAgentName] = useState("Support Assistant");
  const [tone, setTone] = useState<AgentConfigItem["tone"]>("professional");
  const [newPromptText, setNewPromptText] = useState("");
  const [testMessage, setTestMessage] = useState("");
  const [testOutput, setTestOutput] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function loadAgentForProject(pid: string) {
    setLoading(true);
    setError(null);
    try {
      const cfg = await apiRequest<AgentConfigItem>(`/v1/projects/${pid}/agent`);
      setAgent(cfg);
      setAgentName(cfg.name);
      setTone(cfg.tone);
      const pv = await apiRequest<PromptVersionItem[]>(`/v1/projects/${pid}/agent/prompts`);
      setPrompts(pv);
    } catch {
      setAgent(null);
      setPrompts([]);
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
      if (!cancelled) setProjectId(pid);
      try {
        const cfg = await apiRequest<AgentConfigItem>(`/v1/projects/${pid}/agent`);
        const pv = await apiRequest<PromptVersionItem[]>(`/v1/projects/${pid}/agent/prompts`);
        if (!cancelled) {
          setAgent(cfg);
          setAgentName(cfg.name);
          setTone(cfg.tone);
          setPrompts(pv);
        }
      } catch {
        if (!cancelled) {
          setAgent(null);
          setPrompts([]);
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

  async function handleSaveConfig(e: FormEvent) {
    e.preventDefault();
    if (!projectId) return;
    setBusy(true);
    setError(null);
    try {
      const saved = await apiRequest<AgentConfigItem>(`/v1/projects/${projectId}/agent`, {
        method: "POST",
        body: JSON.stringify({ name: agentName.trim(), tone }),
      });
      setAgent(saved);
      const pv = await apiRequest<PromptVersionItem[]>(`/v1/projects/${projectId}/agent/prompts`);
      setPrompts(pv);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save agent configuration.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCreatePrompt(e: FormEvent) {
    e.preventDefault();
    if (!projectId) return;
    setBusy(true);
    setError(null);
    try {
      const created = await apiRequest<PromptVersionItem>(
        `/v1/projects/${projectId}/agent/prompts`,
        {
          method: "POST",
          body: JSON.stringify({ systemPrompt: newPromptText.trim(), activate: true }),
        },
      );
      setPrompts((prev) => [created, ...prev]);
      setAgent((prev) => (prev ? { ...prev, activePromptVersionId: created.id } : prev));
      setNewPromptText("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create prompt version.");
    } finally {
      setBusy(false);
    }
  }

  async function handleActivatePrompt(promptVersionId: string) {
    if (!projectId) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await apiRequest<AgentConfigItem>(
        `/v1/projects/${projectId}/agent/prompts/${promptVersionId}/activate`,
        { method: "POST" },
      );
      setAgent(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to activate prompt version.");
    } finally {
      setBusy(false);
    }
  }

  async function handleTestPlayground(e: FormEvent) {
    e.preventDefault();
    if (!projectId) return;
    setBusy(true);
    setError(null);
    setTestOutput(null);
    try {
      const res = await apiRequest<{
        answer: string;
        grounded: boolean;
        escalation: { shouldEscalate: boolean; reason?: string };
      }>(`/v1/projects/${projectId}/agent/test`, {
        method: "POST",
        body: JSON.stringify({ message: testMessage }),
      });
      setTestOutput(JSON.stringify(res, null, 2));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Playground test failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <DashboardShell
      onContextChange={(ctx) => {
        if (ctx.projectId && ctx.projectId !== projectId) {
          setProjectId(ctx.projectId);
          void loadAgentForProject(ctx.projectId);
        }
      }}
    >
      <div className="flex flex-col gap-8">
        <header>
          <h1 className="text-2xl font-semibold tracking-tight">Agent Studio & Playground</h1>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            Configure the active project&apos;s AI agent, version prompts, and test responses.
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

        {!projectId ? (
          <p className="text-sm text-zinc-500">Select or create a project first.</p>
        ) : loading ? (
          <p className="text-sm text-zinc-500">Loading agent configuration...</p>
        ) : (
          <div className="grid gap-6 lg:grid-cols-2">
            <section className="rounded-xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
              <h2 className="mb-4 text-lg font-medium">Agent Settings</h2>
              <form onSubmit={handleSaveConfig} className="flex flex-col gap-4">
                <div className="flex flex-col gap-1">
                  <label htmlFor="agent-name" className="text-sm font-medium">
                    Agent Name
                  </label>
                  <input
                    id="agent-name"
                    required
                    value={agentName}
                    onChange={(e) => setAgentName(e.target.value)}
                    className="rounded-lg border border-zinc-300 bg-transparent px-3 py-2 text-sm dark:border-zinc-700"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label htmlFor="agent-tone" className="text-sm font-medium">
                    Tone
                  </label>
                  <select
                    id="agent-tone"
                    value={tone}
                    onChange={(e) => setTone(e.target.value as AgentConfigItem["tone"])}
                    className="rounded-lg border border-zinc-300 bg-transparent px-3 py-2 text-sm dark:border-zinc-700"
                  >
                    <option value="professional">Professional</option>
                    <option value="friendly">Friendly</option>
                    <option value="concise">Concise</option>
                    <option value="empathetic">Empathetic</option>
                  </select>
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="self-start rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
                >
                  {agent ? "Update Agent" : "Initialize Agent"}
                </button>
              </form>

              {agent && (
                <div className="mt-6 border-t border-zinc-200 pt-6 dark:border-zinc-800">
                  <h3 className="mb-3 text-base font-medium">Prompt Versions</h3>
                  <form onSubmit={handleCreatePrompt} className="mb-4 flex flex-col gap-2">
                    <textarea
                      required
                      minLength={5}
                      rows={3}
                      value={newPromptText}
                      onChange={(e) => setNewPromptText(e.target.value)}
                      placeholder="Write new system prompt version..."
                      className="rounded-lg border border-zinc-300 bg-transparent px-3 py-2 text-sm dark:border-zinc-700"
                    />
                    <button
                      type="submit"
                      disabled={busy}
                      className="self-start rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-medium dark:border-zinc-700"
                    >
                      Save & Activate New Version
                    </button>
                  </form>

                  <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
                    {prompts.map((pv) => {
                      const active = agent.activePromptVersionId === pv.id;
                      return (
                        <li key={pv.id} className="flex items-start justify-between gap-3 py-2.5">
                          <div>
                            <p className="text-xs font-semibold">
                              v{pv.version} {active ? "(Active)" : ""}
                            </p>
                            <p className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-400">
                              {pv.systemPrompt}
                            </p>
                          </div>
                          {!active && (
                            <button
                              type="button"
                              onClick={() => void handleActivatePrompt(pv.id)}
                              className="shrink-0 rounded border border-zinc-300 px-2 py-1 text-xs dark:border-zinc-700"
                            >
                              Activate
                            </button>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </section>

            <section className="rounded-xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
              <h2 className="mb-4 text-lg font-medium">Test Playground</h2>
              <form onSubmit={handleTestPlayground} className="flex flex-col gap-3">
                <textarea
                  required
                  rows={3}
                  value={testMessage}
                  onChange={(e) => setTestMessage(e.target.value)}
                  placeholder="Ask a customer question..."
                  className="rounded-lg border border-zinc-300 bg-transparent px-3 py-2 text-sm dark:border-zinc-700"
                />
                <button
                  type="submit"
                  disabled={busy || !agent}
                  className="self-start rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
                >
                  Run Test Query
                </button>
              </form>

              {testOutput && (
                <pre className="mt-4 overflow-x-auto rounded-lg bg-zinc-100 p-4 text-xs dark:bg-zinc-950">
                  {testOutput}
                </pre>
              )}
            </section>
          </div>
        )}
      </div>
    </DashboardShell>
  );
}
