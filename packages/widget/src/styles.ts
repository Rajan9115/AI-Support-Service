import type { WidgetTheme } from "./types.js";

const SAFE_COLOR_REGEX = /^(#[0-9a-fA-F]{3,8}|rgb\([^;{}]+\)|hsl\([^;{}]+\))$/;

function sanitizeColor(value: string | undefined, fallback: string): string {
  if (!value) return fallback;
  const trimmed = value.trim();
  return SAFE_COLOR_REGEX.test(trimmed) ? trimmed : fallback;
}

export function buildWidgetStyles(theme: WidgetTheme = {}): string {
  const primary = sanitizeColor(theme.primaryColor, "#0f172a");
  const onPrimary = sanitizeColor(theme.textOnPrimary, "#ffffff");
  const isLeft = theme.position === "bottom-left";
  const sideRule = isLeft ? "left: 20px;" : "right: 20px;";
  const zIndex = Number.isFinite(theme.zIndex) ? Math.max(1, Number(theme.zIndex)) : 2147483000;

  return `
    :host {
      all: initial;
      position: fixed;
      bottom: 20px;
      ${sideRule}
      z-index: ${zIndex};
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      color: #0f172a;
      box-sizing: border-box;
    }

    *, *::before, *::after {
      box-sizing: border-box;
    }

    .ra-container {
      display: flex;
      flex-direction: column;
      align-items: ${isLeft ? "flex-start" : "flex-end"};
      gap: 12px;
    }

    .ra-launcher {
      appearance: none;
      border: 0;
      border-radius: 9999px;
      padding: 12px 18px;
      background: ${primary};
      color: ${onPrimary};
      font: inherit;
      font-size: 14px;
      font-weight: 600;
      cursor: pointer;
      box-shadow: 0 10px 25px rgba(15, 23, 42, 0.22);
    }

    .ra-launcher:focus-visible,
    .ra-btn:focus-visible,
    .ra-close:focus-visible,
    .ra-input:focus-visible {
      outline: 2px solid #2563eb;
      outline-offset: 2px;
    }

    .ra-panel {
      width: 370px;
      max-width: calc(100vw - 24px);
      height: 520px;
      max-height: calc(100vh - 96px);
      background: #ffffff;
      border: 1px solid #cbd5e1;
      border-radius: 14px;
      box-shadow: 0 18px 40px rgba(15, 23, 42, 0.2);
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }

    .ra-panel[hidden] {
      display: none;
    }

    .ra-header {
      background: ${primary};
      color: ${onPrimary};
      padding: 14px 16px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }

    .ra-title {
      margin: 0;
      font-size: 15px;
      font-weight: 600;
      line-height: 1.3;
    }

    .ra-subtitle {
      margin: 2px 0 0;
      font-size: 12px;
      opacity: 0.85;
    }

    .ra-close {
      appearance: none;
      border: 0;
      background: transparent;
      color: ${onPrimary};
      font-size: 18px;
      line-height: 1;
      cursor: pointer;
      padding: 4px 8px;
      border-radius: 6px;
    }

    .ra-banner {
      padding: 8px 12px;
      font-size: 12px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      border-bottom: 1px solid #e2e8f0;
    }

    .ra-banner-offline {
      background: #fef3c7;
      color: #92400e;
    }

    .ra-banner-error {
      background: #fef2f2;
      color: #991b1b;
    }

    .ra-banner-handover {
      background: #eff6ff;
      color: #1e40af;
    }

    .ra-banner[hidden] {
      display: none;
    }

    .ra-log {
      flex: 1;
      overflow-y: auto;
      padding: 14px;
      display: flex;
      flex-direction: column;
      gap: 10px;
      background: #f8fafc;
    }

    .ra-empty {
      font-size: 13px;
      color: #475569;
      text-align: center;
      margin: auto 0;
      padding: 16px;
    }

    .ra-msg {
      max-width: 85%;
      padding: 10px 12px;
      border-radius: 12px;
      font-size: 13px;
      line-height: 1.45;
      word-break: break-word;
    }

    .ra-msg-customer {
      align-self: flex-end;
      background: ${primary};
      color: ${onPrimary};
      border-bottom-right-radius: 4px;
    }

    .ra-msg-failed {
      opacity: 0.78;
      border: 1px solid #dc2626;
    }

    .ra-msg-agent {
      align-self: flex-start;
      background: #ffffff;
      color: #0f172a;
      border: 1px solid #e2e8f0;
      border-bottom-left-radius: 4px;
    }

    .ra-role-label {
      font-size: 10px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      margin-bottom: 4px;
      opacity: 0.75;
    }

    .ra-citations {
      margin-top: 6px;
      padding-top: 6px;
      border-top: 1px solid #e2e8f0;
      display: flex;
      flex-direction: column;
      gap: 4px;
      font-size: 11px;
      color: #475569;
    }

    .ra-citations a {
      color: #2563eb;
      text-decoration: underline;
    }

    .ra-form {
      display: flex;
      gap: 8px;
      padding: 10px 12px;
      border-top: 1px solid #e2e8f0;
      background: #ffffff;
    }

    .ra-input {
      flex: 1;
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      padding: 8px 10px;
      font: inherit;
      font-size: 13px;
      color: #0f172a;
      background: #ffffff;
    }

    .ra-btn {
      appearance: none;
      border: 0;
      border-radius: 8px;
      padding: 8px 12px;
      background: ${primary};
      color: ${onPrimary};
      font: inherit;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
    }

    .ra-btn:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }

    .ra-btn-secondary {
      background: #ffffff;
      color: #991b1b;
      border: 1px solid #fca5a5;
      padding: 4px 8px;
      font-size: 11px;
    }
  `;
}
