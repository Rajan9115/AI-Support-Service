import { mountResolveAIWidget } from "./widget.js";
import type { ResolveAIWidgetConfig, ResolveAIWidgetInstance } from "./types.js";

export * from "./types.js";
export { mountResolveAIWidget };

export function initFromScriptAttributes(): ResolveAIWidgetInstance | null {
  if (typeof document === "undefined") {
    return null;
  }
  const scriptEl =
    (document.currentScript as HTMLScriptElement | null) ??
    document.querySelector<HTMLScriptElement>("script[data-resolveai-public-id]");
  if (!scriptEl) {
    return null;
  }

  const publicId = scriptEl.getAttribute("data-resolveai-public-id");
  const apiBaseUrl = scriptEl.getAttribute("data-resolveai-api-url");
  if (!publicId || !apiBaseUrl) {
    return null;
  }

  const config: ResolveAIWidgetConfig = {
    publicId,
    apiBaseUrl,
    endUserId: scriptEl.getAttribute("data-resolveai-user-id") ?? undefined,
    theme: {
      title: scriptEl.getAttribute("data-resolveai-title") ?? undefined,
      primaryColor: scriptEl.getAttribute("data-resolveai-color") ?? undefined,
    },
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      mountResolveAIWidget(config);
    });
    return null;
  }

  return mountResolveAIWidget(config);
}

initFromScriptAttributes();
