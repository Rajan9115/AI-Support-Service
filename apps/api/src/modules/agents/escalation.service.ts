import type { HandoverRules } from "../../models/agent.model.js";

export type EscalationReason =
  | "customer_requested_human"
  | "sensitive_topic"
  | "insufficient_knowledge"
  | "tool_failure"
  | "agent_requested";

export interface EscalationDecision {
  shouldEscalate: boolean;
  reason?: EscalationReason;
  matchedKeyword?: string;
}

const HUMAN_REQUEST_PATTERNS = [
  /\b(talk|speak|transfer|connect)\s+(to|with)\s+(a\s+)?(human|person|agent|representative|someone)\b/i,
  /\bhuman\s+(agent|support|help|representative)\b/i,
  /\breal\s+person\b/i,
];

export class EscalationPolicyService {
  evaluateCustomerMessage(message: string, rules: HandoverRules): EscalationDecision {
    if (rules.allowCustomerRequest) {
      for (const pattern of HUMAN_REQUEST_PATTERNS) {
        if (pattern.test(message)) {
          return {
            shouldEscalate: true,
            reason: "customer_requested_human",
          };
        }
      }
    }

    const lower = message.toLowerCase();
    for (const keyword of rules.sensitiveKeywords) {
      const normalized = keyword.trim().toLowerCase();
      if (normalized && lower.includes(normalized)) {
        return {
          shouldEscalate: true,
          reason: "sensitive_topic",
          matchedKeyword: normalized,
        };
      }
    }

    return { shouldEscalate: false };
  }
}
