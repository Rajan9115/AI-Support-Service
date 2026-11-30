import { describe, expect, it } from "vitest";
import { isWebhookEventType, WEBHOOK_EVENT_TYPES } from "../index.js";

describe("webhook catalog", () => {
  it("recognizes valid webhook event types and rejects unknown ones", () => {
    for (const eventType of WEBHOOK_EVENT_TYPES) {
      expect(isWebhookEventType(eventType)).toBe(true);
    }
    expect(isWebhookEventType("unknown.event")).toBe(false);
  });
});
