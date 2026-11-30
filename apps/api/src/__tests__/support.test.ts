import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { createV1Modules } from "../container.js";
import { createLogger } from "../infrastructure/logger/logger.js";
import type {
  RealtimeConversationEvent,
  RealtimeEmitter,
  RealtimeMessageEvent,
} from "../infrastructure/realtime/socket.js";
import { createInMemoryRepositories } from "./in-memory-repositories.js";

const TEST_SECRET = "test-session-secret-must-be-at-least-32-chars";

function buildTestHarness() {
  const repositories = createInMemoryRepositories();
  const messageEvents: RealtimeMessageEvent[] = [];
  const conversationEvents: RealtimeConversationEvent[] = [];

  const realtime: RealtimeEmitter = {
    emitNewMessage: (e) => messageEvents.push(e),
    emitConversationUpdated: (e) => conversationEvents.push(e),
    async close() {},
  };

  const v1 = createV1Modules({
    repositories,
    sessionSecret: TEST_SECRET,
    isProduction: false,
    realtime,
    logger: createLogger("silent"),
  });

  const app = createApp({
    logger: createLogger("silent"),
    allowedOrigins: ["http://localhost:3000"],
    readinessChecks: { checkMongo: async () => true, checkRedis: async () => true },
    v1Routers: {
      auth: v1.authRouter,
      organizations: v1.organizationRouter,
      projects: v1.projectRouter,
      knowledgeBases: v1.knowledgeBaseRouter,
      documents: v1.documentRouter,
      runtime: v1.runtimeRouter,
      conversations: v1.conversationsRouter,
      tickets: v1.ticketsRouter,
    },
  });

  return { app, messageEvents, conversationEvents };
}

describe("Phase 9: Support Operations, Human Handover, Tickets, Realtime, and Isolation", () => {
  it("handles handover queue, human reply persistence, realtime emission, tickets, and resolution", async () => {
    const { app, messageEvents, conversationEvents } = buildTestHarness();
    const owner = request.agent(app);

    await owner.post("/v1/auth/register").send({
      email: "owner@support.com",
      password: "Password123!",
      name: "Support Owner",
      organizationName: "Support Org",
    });

    const projRes = await owner.post("/v1/projects").send({ name: "Help", slug: "help" });
    const publicId = projRes.body.data.publicId as string;

    const sesRes = await request(app).post("/v1/runtime/sessions").send({ publicId });
    const runtimeToken = sesRes.body.data.token as string;

    // Customer sends message triggering handover
    const chatRes = await request(app)
      .post("/v1/runtime/chat")
      .set("Authorization", `Bearer ${runtimeToken}`)
      .send({ message: "I want to talk to a human agent." });
    expect(chatRes.status).toBe(200);
    const conversationId = chatRes.body.data.conversation.id as string;
    expect(chatRes.body.data.conversation.status).toBe("handover_requested");

    // Inbox filters handover_requested conversations
    const inboxRes = await owner.get("/v1/conversations?status=handover_requested&limit=10");
    expect(inboxRes.status).toBe(200);
    expect(inboxRes.body.data).toHaveLength(1);

    // Operator performs handover + creates linked ticket
    const handoverRes = await owner
      .post(`/v1/conversations/${conversationId}/handover`)
      .send({ reason: "Customer requested billing specialist", createTicketTitle: "Billing Help" });
    expect(handoverRes.status).toBe(200);
    expect(handoverRes.body.data.ticket.title).toBe("Billing Help");
    const ticketId = handoverRes.body.data.ticket.id as string;

    // Operator sends human reply -> persists and emits realtime event
    const replyRes = await owner
      .post(`/v1/conversations/${conversationId}/messages`)
      .send({ content: "Hi! I am a human agent and I can help with your billing." });
    expect(replyRes.status).toBe(201);
    expect(replyRes.body.data.message.senderType).toBe("human_agent");
    expect(messageEvents).toHaveLength(1);
    expect(messageEvents[0]!.conversationId).toBe(conversationId);

    // Customer channel sees the human reply
    const customerTimeline = await request(app)
      .get(`/v1/runtime/conversations/${conversationId}`)
      .set("Authorization", `Bearer ${runtimeToken}`);
    expect(customerTimeline.status).toBe(200);
    expect(
      customerTimeline.body.data.messages.some(
        (m: { senderType: string }) => m.senderType === "human_agent",
      ),
    ).toBe(true);

    // Operator updates ticket and resolves conversation
    const ticketPatch = await owner
      .patch(`/v1/tickets/${ticketId}`)
      .send({ status: "resolved", priority: "high" });
    expect(ticketPatch.status).toBe(200);
    expect(ticketPatch.body.data.status).toBe("resolved");

    const resolveRes = await owner.post(`/v1/conversations/${conversationId}/resolve`);
    expect(resolveRes.status).toBe(200);
    expect(resolveRes.body.data.status).toBe("resolved");
    expect(conversationEvents.some((e) => e.status === "resolved")).toBe(true);
  });

  it("blocks cross-organization access to conversations and tickets", async () => {
    const { app } = buildTestHarness();
    const orgA = request.agent(app);
    const orgB = request.agent(app);

    const regA = await orgA.post("/v1/auth/register").send({
      email: "a@sup.com",
      password: "Password123!",
      name: "Org A Owner",
      organizationName: "Sup Org A",
    });
    expect(regA.status).toBe(201);

    const regB = await orgB.post("/v1/auth/register").send({
      email: "b@sup.com",
      password: "Password123!",
      name: "Org B Owner",
      organizationName: "Sup Org B",
    });
    expect(regB.status).toBe(201);

    const projA = await orgA.post("/v1/projects").send({ name: "Proj A", slug: "proj-a" });
    expect(projA.status).toBe(201);

    const sesA = await request(app)
      .post("/v1/runtime/sessions")
      .send({ publicId: projA.body.data.publicId });
    expect(sesA.status).toBe(201);

    const chatA = await request(app)
      .post("/v1/runtime/chat")
      .set("Authorization", `Bearer ${sesA.body.data.token}`)
      .send({ message: "Hello" });
    expect(chatA.status).toBe(200);
    const convAId = chatA.body.data.conversation.id as string;

    const ticketA = await orgA
      .post("/v1/tickets")
      .send({ conversationId: convAId, title: "Org A Ticket" });
    expect(ticketA.status).toBe(201);
    const ticketAId = ticketA.body.data.id as string;

    // Org B cannot access Org A's conversation or ticket
    expect((await orgB.get(`/v1/conversations/${convAId}`)).status).toBe(404);
    expect(
      (await orgB.post(`/v1/conversations/${convAId}/messages`).send({ content: "Hijack" })).status,
    ).toBe(404);
    expect((await orgB.get(`/v1/tickets/${ticketAId}`)).status).toBe(404);
    expect((await orgB.patch(`/v1/tickets/${ticketAId}`).send({ status: "closed" })).status).toBe(
      404,
    );
  });
});
