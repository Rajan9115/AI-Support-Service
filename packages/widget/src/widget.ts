import { ResolveAIClient, type RuntimeConversation } from "@resolveai/sdk";
import { buildWidgetStyles } from "./styles.js";
import type {
  ResolveAIWidgetConfig,
  ResolveAIWidgetInstance,
  WidgetStateSnapshot,
  WidgetViewMessage,
} from "./types.js";

function isSafeHttpUrl(url: string | undefined): url is string {
  if (!url) return false;
  return url.startsWith("https://") || url.startsWith("http://");
}

function createKey(): string {
  if (
    typeof globalThis.crypto !== "undefined" &&
    typeof globalThis.crypto.randomUUID === "function"
  ) {
    return globalThis.crypto.randomUUID();
  }
  return `w_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function mountResolveAIWidget(config: ResolveAIWidgetConfig): ResolveAIWidgetInstance {
  if (!config.publicId || !config.publicId.trim()) {
    throw new Error("ResolveAI widget requires a publicId.");
  }
  if (config.publicId.startsWith("rsk_") || config.publicId.startsWith("whsec_")) {
    throw new Error("Never pass a secret API key or webhook secret to the public widget.");
  }
  if (!config.apiBaseUrl || !config.apiBaseUrl.trim()) {
    throw new Error("ResolveAI widget requires apiBaseUrl.");
  }

  const mountTarget = config.mountTarget ?? document.body;
  const host = document.createElement("div");
  host.setAttribute("data-resolveai-widget-host", "true");
  const shadow = host.attachShadow({ mode: "open" });

  const styleEl = document.createElement("style");
  styleEl.textContent = buildWidgetStyles(config.theme);
  shadow.appendChild(styleEl);

  const container = document.createElement("div");
  container.className = "ra-container";

  const panel = document.createElement("section");
  panel.className = "ra-panel";
  panel.id = "resolveai-dialog";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-modal", "false");
  panel.setAttribute("aria-labelledby", "resolveai-title");
  panel.tabIndex = -1;
  panel.hidden = true;

  const header = document.createElement("header");
  header.className = "ra-header";
  const titleWrap = document.createElement("div");
  const titleEl = document.createElement("h2");
  titleEl.id = "resolveai-title";
  titleEl.className = "ra-title";
  titleEl.textContent = config.theme?.title ?? "Support Assistant";
  const subtitleEl = document.createElement("p");
  subtitleEl.className = "ra-subtitle";
  subtitleEl.textContent = config.theme?.subtitle ?? "Ask us anything";
  titleWrap.append(titleEl, subtitleEl);

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "ra-close";
  closeBtn.setAttribute("aria-label", "Close support chat");
  closeBtn.textContent = "×";
  header.append(titleWrap, closeBtn);

  const offlineBanner = document.createElement("div");
  offlineBanner.className = "ra-banner ra-banner-offline";
  offlineBanner.setAttribute("role", "status");
  offlineBanner.hidden = true;
  offlineBanner.textContent = "You appear to be offline. Messages will retry once reconnected.";

  const handoverBanner = document.createElement("div");
  handoverBanner.className = "ra-banner ra-banner-handover";
  handoverBanner.setAttribute("role", "status");
  handoverBanner.hidden = true;
  handoverBanner.textContent = "Connected to human support queue.";

  const errorBanner = document.createElement("div");
  errorBanner.className = "ra-banner ra-banner-error";
  errorBanner.setAttribute("role", "alert");
  errorBanner.hidden = true;
  const errorTextEl = document.createElement("span");
  const retryBtn = document.createElement("button");
  retryBtn.type = "button";
  retryBtn.className = "ra-btn ra-btn-secondary";
  retryBtn.textContent = "Retry";
  retryBtn.hidden = true;
  errorBanner.append(errorTextEl, retryBtn);

  const messageLog = document.createElement("div");
  messageLog.className = "ra-log";
  messageLog.setAttribute("role", "log");
  messageLog.setAttribute("aria-live", "polite");
  messageLog.setAttribute("aria-relevant", "additions");

  const form = document.createElement("form");
  form.className = "ra-form";
  const input = document.createElement("input");
  input.type = "text";
  input.className = "ra-input";
  input.placeholder = "Type your question...";
  input.setAttribute("aria-label", "Support message");
  input.autocomplete = "off";

  const sendBtn = document.createElement("button");
  sendBtn.type = "submit";
  sendBtn.className = "ra-btn";
  sendBtn.textContent = "Send";
  form.append(input, sendBtn);

  panel.append(header, offlineBanner, handoverBanner, errorBanner, messageLog, form);

  const launcher = document.createElement("button");
  launcher.type = "button";
  launcher.className = "ra-launcher";
  launcher.textContent = config.theme?.launcherLabel ?? "Chat with Support";
  launcher.setAttribute("aria-expanded", "false");
  launcher.setAttribute("aria-controls", panel.id);

  container.append(panel, launcher);
  shadow.appendChild(container);
  mountTarget.appendChild(host);

  const client = new ResolveAIClient({
    baseUrl: config.apiBaseUrl,
    fetchImpl: config.fetchImpl,
  });

  let open = false;
  let offline = typeof navigator !== "undefined" ? navigator.onLine === false : false;
  let loading = false;
  let initializing = false;
  let conversation: RuntimeConversation | null = null;
  let messages: WidgetViewMessage[] = [];
  let error: string | null = null;
  let failedAttempt: { content: string; idempotencyKey: string; messageId: string } | null = null;
  let sessionReady = false;
  let destroyed = false;

  function render() {
    panel.hidden = !open;
    launcher.setAttribute("aria-expanded", open ? "true" : "false");

    offlineBanner.hidden = !offline;
    const isHandover =
      conversation?.status === "handover_requested" || conversation?.status === "human_active";
    handoverBanner.hidden = !isHandover;
    if (isHandover) {
      handoverBanner.textContent =
        conversation?.status === "human_active"
          ? "You are chatting with a human support agent."
          : "This conversation has been escalated to a human support agent.";
    }

    errorBanner.hidden = !error;
    errorTextEl.textContent = error ?? "";
    retryBtn.hidden = !failedAttempt || offline || loading;

    sendBtn.disabled = loading || initializing || offline;
    sendBtn.textContent = loading ? "..." : "Send";

    while (messageLog.firstChild) {
      messageLog.removeChild(messageLog.firstChild);
    }

    if (messages.length === 0) {
      const empty = document.createElement("p");
      empty.className = "ra-empty";
      empty.textContent = initializing
        ? "Starting support session..."
        : "Start a conversation and an assistant will help right away.";
      messageLog.appendChild(empty);
      return;
    }

    for (const msg of messages) {
      const bubble = document.createElement("div");
      const isCustomer = msg.senderType === "customer";
      bubble.className = `ra-msg ${isCustomer ? "ra-msg-customer" : "ra-msg-agent"}${
        msg.failed ? " ra-msg-failed" : ""
      }`;

      const roleLabel = document.createElement("div");
      roleLabel.className = "ra-role-label";
      roleLabel.textContent = isCustomer
        ? msg.failed
          ? "You (not sent)"
          : "You"
        : msg.senderType === "human_agent"
          ? "Human Agent"
          : "Assistant";

      const contentEl = document.createElement("div");
      contentEl.textContent = msg.content;
      bubble.append(roleLabel, contentEl);

      if (msg.citations && msg.citations.length > 0) {
        const citationsEl = document.createElement("div");
        citationsEl.className = "ra-citations";
        for (const c of msg.citations) {
          if (isSafeHttpUrl(c.url)) {
            const link = document.createElement("a");
            link.href = c.url;
            link.target = "_blank";
            link.rel = "noopener noreferrer";
            link.textContent = c.title ?? c.url;
            citationsEl.appendChild(link);
          } else {
            const label = document.createElement("span");
            label.textContent = c.title ?? c.snippet.slice(0, 60);
            citationsEl.appendChild(label);
          }
        }
        bubble.appendChild(citationsEl);
      }

      messageLog.appendChild(bubble);
    }
  }

  async function ensureSession(): Promise<boolean> {
    if (sessionReady) return true;
    if (offline) {
      error = "Cannot connect while offline.";
      render();
      return false;
    }
    initializing = true;
    error = null;
    render();
    try {
      await client.createSession({
        publicId: config.publicId,
        endUserId: config.endUserId,
        channel: "widget",
      });
      sessionReady = true;
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to initialize support session.";
      error = msg;
      config.onError?.(err instanceof Error ? err : new Error(msg));
      return false;
    } finally {
      initializing = false;
      render();
    }
  }

  async function dispatchMessage(content: string, idempotencyKey: string, existingMsgId?: string) {
    if (offline) {
      error = "You are offline. Reconnect and click Retry.";
      if (!existingMsgId) {
        const msgId = createKey();
        failedAttempt = { content, idempotencyKey, messageId: msgId };
        messages = [
          ...messages,
          { id: msgId, senderType: "customer", content, failed: true, idempotencyKey },
        ];
      }
      render();
      return;
    }

    const ok = await ensureSession();
    if (!ok) {
      if (!existingMsgId) {
        const msgId = createKey();
        failedAttempt = { content, idempotencyKey, messageId: msgId };
        messages = [
          ...messages,
          { id: msgId, senderType: "customer", content, failed: true, idempotencyKey },
        ];
        render();
      }
      return;
    }

    const tempId = existingMsgId ?? createKey();
    if (!existingMsgId) {
      messages = [...messages, { id: tempId, senderType: "customer", content, idempotencyKey }];
    } else {
      messages = messages.map((m) => (m.id === existingMsgId ? { ...m, failed: false } : m));
    }

    loading = true;
    error = null;
    failedAttempt = null;
    render();

    try {
      const result = await client.sendMessage({
        conversationId: conversation?.id,
        message: content,
        channel: "widget",
        idempotencyKey,
      });
      conversation = result.conversation;
      messages = [
        ...messages.filter((m) => m.id !== tempId),
        {
          id: result.userMessage.id,
          senderType: result.userMessage.senderType,
          content: result.userMessage.content,
        },
        {
          id: result.assistantMessage.id,
          senderType: result.assistantMessage.senderType,
          content: result.assistantMessage.content,
          citations: result.assistantMessage.citations,
        },
      ];
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to send message.";
      error = msg;
      failedAttempt = { content, idempotencyKey, messageId: tempId };
      messages = messages.map((m) => (m.id === tempId ? { ...m, failed: true } : m));
      config.onError?.(err instanceof Error ? err : new Error(msg));
    } finally {
      loading = false;
      render();
    }
  }

  function handleOpen() {
    if (destroyed || open) return;
    open = true;
    render();
    input.focus();
    void ensureSession();
  }

  function handleClose(restoreFocus: boolean = true) {
    if (destroyed || !open) return;
    open = false;
    render();
    if (restoreFocus) {
      launcher.focus();
    }
  }

  function handleToggle() {
    if (open) {
      handleClose(true);
    } else {
      handleOpen();
    }
  }

  const onLauncherClick = () => handleToggle();
  const onCloseClick = () => handleClose(true);
  const onPanelKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      handleClose(true);
    }
  };
  const onFormSubmit = (event: SubmitEvent) => {
    event.preventDefault();
    const value = input.value.trim();
    if (!value || loading || initializing) return;
    input.value = "";
    void dispatchMessage(value, createKey());
  };
  const onRetryClick = () => {
    if (!failedAttempt || loading) return;
    void dispatchMessage(
      failedAttempt.content,
      failedAttempt.idempotencyKey,
      failedAttempt.messageId,
    );
  };
  const onOnline = () => {
    offline = false;
    render();
  };
  const onOffline = () => {
    offline = true;
    render();
  };

  launcher.addEventListener("click", onLauncherClick);
  closeBtn.addEventListener("click", onCloseClick);
  panel.addEventListener("keydown", onPanelKeyDown);
  form.addEventListener("submit", onFormSubmit);
  retryBtn.addEventListener("click", onRetryClick);
  window.addEventListener("online", onOnline);
  window.addEventListener("offline", onOffline);

  render();
  if (config.autoInitSession) {
    void ensureSession();
  }

  return {
    open: handleOpen,
    close: () => handleClose(true),
    toggle: handleToggle,
    async sendMessage(content: string) {
      const trimmed = content.trim();
      if (!trimmed) return;
      await dispatchMessage(trimmed, createKey());
    },
    async retryLastFailed() {
      if (!failedAttempt) return;
      await dispatchMessage(
        failedAttempt.content,
        failedAttempt.idempotencyKey,
        failedAttempt.messageId,
      );
    },
    isOpen: () => open,
    getState: (): WidgetStateSnapshot => ({
      open,
      offline,
      loading,
      initializing,
      conversation,
      messages: [...messages],
      error,
      hasFailedDraft: failedAttempt !== null,
    }),
    destroy() {
      if (destroyed) return;
      destroyed = true;
      launcher.removeEventListener("click", onLauncherClick);
      closeBtn.removeEventListener("click", onCloseClick);
      panel.removeEventListener("keydown", onPanelKeyDown);
      form.removeEventListener("submit", onFormSubmit);
      retryBtn.removeEventListener("click", onRetryClick);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      host.remove();
    },
  };
}
