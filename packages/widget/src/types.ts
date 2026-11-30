import type { RuntimeCitation, RuntimeConversation, RuntimeMessage } from "@resolveai/sdk";

export type WidgetPosition = "bottom-right" | "bottom-left";

export interface WidgetTheme {
  primaryColor?: string;
  textOnPrimary?: string;
  position?: WidgetPosition;
  title?: string;
  subtitle?: string;
  launcherLabel?: string;
  zIndex?: number;
}

export interface ResolveAIWidgetConfig {
  publicId: string;
  apiBaseUrl: string;
  endUserId?: string;
  theme?: WidgetTheme;
  mountTarget?: HTMLElement;
  autoInitSession?: boolean;
  fetchImpl?: typeof fetch;
  onError?: (error: Error) => void;
}

export interface WidgetViewMessage {
  id: string;
  senderType: RuntimeMessage["senderType"];
  content: string;
  citations?: RuntimeCitation[];
  failed?: boolean;
  idempotencyKey?: string;
}

export interface WidgetStateSnapshot {
  open: boolean;
  offline: boolean;
  loading: boolean;
  initializing: boolean;
  conversation: RuntimeConversation | null;
  messages: WidgetViewMessage[];
  error: string | null;
  hasFailedDraft: boolean;
}

export interface ResolveAIWidgetInstance {
  open(): void;
  close(): void;
  toggle(): void;
  sendMessage(content: string): Promise<void>;
  retryLastFailed(): Promise<void>;
  isOpen(): boolean;
  getState(): WidgetStateSnapshot;
  destroy(): void;
}
