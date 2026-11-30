import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { mountResolveAIWidget } from "../index.js";

describe("@resolveai/widget", () => {
  it("mounts inside Shadow DOM with ARIA dialog semantics, manages focus and Escape key, and refuses secret keys", async () => {
    expect(() =>
      mountResolveAIWidget({
        publicId: "rsk_secret_should_never_be_allowed",
        apiBaseUrl: "https://api.example.com",
      }),
    ).toThrow(/Never pass a secret API key/);

    const fakeFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith("/v1/runtime/sessions")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              token: "rt_widget_123",
              expiresInSeconds: 3600,
              project: { id: "p1", name: "Widget", publicId: "proj_pub_widget" },
            },
          }),
          { status: 201, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            conversation: {
              id: "c_1",
              organizationId: "org_1",
              projectId: "p1",
              channel: "widget",
              status: "ai_active",
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
            userMessage: {
              id: "m_1",
              conversationId: "c_1",
              senderType: "customer",
              content: "Hello widget",
              createdAt: new Date().toISOString(),
            },
            assistantMessage: {
              id: "m_2",
              conversationId: "c_1",
              senderType: "ai",
              content: "Hi! How can I help?",
              citations: [
                {
                  chunkId: "ch1",
                  documentId: "d1",
                  knowledgeBaseId: "kb1",
                  title: "Help Docs",
                  url: "javascript:alert(1)",
                  snippet: "Safe text only",
                  score: 0.9,
                },
              ],
              createdAt: new Date().toISOString(),
            },
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };

    const widget = mountResolveAIWidget({
      publicId: "proj_pub_widget",
      apiBaseUrl: "https://api.example.com",
      fetchImpl: fakeFetch,
      theme: { primaryColor: "#1d4ed8", title: "Acme Help" },
    });

    const host = document.querySelector("[data-resolveai-widget-host='true']")!;
    expect(host).toBeTruthy();
    expect(host.shadowRoot).toBeTruthy();

    const launcher = host.shadowRoot!.querySelector<HTMLButtonElement>(".ra-launcher")!;
    const panel = host.shadowRoot!.querySelector<HTMLElement>("#resolveai-dialog")!;
    const input = host.shadowRoot!.querySelector<HTMLInputElement>(".ra-input")!;

    expect(launcher.getAttribute("aria-expanded")).toBe("false");
    expect(panel.hidden).toBe(true);
    expect(panel.getAttribute("role")).toBe("dialog");

    widget.open();
    expect(widget.isOpen()).toBe(true);
    expect(panel.hidden).toBe(false);
    expect(launcher.getAttribute("aria-expanded")).toBe("true");
    expect(host.shadowRoot!.activeElement).toBe(input);

    await widget.sendMessage("Hello widget");
    expect(widget.getState().messages).toHaveLength(2);
    // Unsafe javascript: citation href must NOT be rendered as an anchor tag
    expect(host.shadowRoot!.querySelectorAll("a[href^='javascript:']")).toHaveLength(0);

    // Escape closes dialog and restores focus to launcher
    panel.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(widget.isOpen()).toBe(false);
    expect(host.shadowRoot!.activeElement).toBe(launcher);

    widget.destroy();
    expect(document.querySelector("[data-resolveai-widget-host='true']")).toBeNull();
  });

  it("handles network failures, preserves failed message idempotencyKey, and recovers on retry", async () => {
    const idempotencyKeys: string[] = [];
    let attempt = 0;

    const flakyFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.endsWith("/v1/runtime/sessions")) {
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              token: "rt_widget_retry",
              expiresInSeconds: 3600,
              project: { id: "p1", name: "Widget", publicId: "proj_pub_retry" },
            },
          }),
          { status: 201, headers: { "Content-Type": "application/json" } },
        );
      }
      const body = JSON.parse(String(init?.body)) as { idempotencyKey: string };
      idempotencyKeys.push(body.idempotencyKey);
      attempt += 1;
      if (attempt <= 3) {
        return new Response(
          JSON.stringify({
            success: false,
            error: { code: "DEPENDENCY_UNAVAILABLE", message: "Backend busy" },
          }),
          { status: 503, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            conversation: {
              id: "c_retry",
              organizationId: "org_1",
              projectId: "p1",
              channel: "widget",
              status: "ai_active",
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
            userMessage: {
              id: "m_u1",
              conversationId: "c_retry",
              senderType: "customer",
              content: "Retry me",
              createdAt: new Date().toISOString(),
            },
            assistantMessage: {
              id: "m_a1",
              conversationId: "c_retry",
              senderType: "ai",
              content: "Recovered cleanly!",
              createdAt: new Date().toISOString(),
            },
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };

    const widget = mountResolveAIWidget({
      publicId: "proj_pub_retry",
      apiBaseUrl: "https://api.example.com",
      fetchImpl: flakyFetch,
    });

    await widget.sendMessage("Retry me");
    const failedState = widget.getState();
    expect(failedState.hasFailedDraft).toBe(true);
    expect(failedState.error).toContain("Backend busy");

    await widget.retryLastFailed();
    const recoveredState = widget.getState();
    expect(recoveredState.hasFailedDraft).toBe(false);
    expect(recoveredState.error).toBeNull();
    expect(recoveredState.messages).toHaveLength(2);
    expect(new Set(idempotencyKeys).size).toBe(1);

    widget.destroy();
  });

  it("never embeds privileged API secrets inside production bundle output", () => {
    const bundlePath = path.resolve(process.cwd(), "dist/widget.global.js");
    expect(existsSync(bundlePath)).toBe(true);
    const content = readFileSync(bundlePath, "utf8");
    expect(content).not.toMatch(/SESSION_SECRET|GEMINI_API_KEY|MONGODB_URI|rsk_[a-f0-9]{16,}/);
  });
});
