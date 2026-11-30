import { ResolveAIClient, ResolveAIError } from "@resolveai/sdk";

export async function runRuntimeExample() {
  const client = new ResolveAIClient({
    baseUrl: process.env.RESOLVEAI_API_URL ?? "http://localhost:4000",
    timeoutMs: 10_000,
  });

  try {
    await client.createSession({
      publicId: process.env.RESOLVEAI_PUBLIC_ID ?? "proj_pub_example",
      endUserId: "user_42",
      channel: "sdk",
    });

    const reply = await client.sendMessage({
      message: "What is your refund window?",
    });

    console.log("Assistant:", reply.assistantMessage.content);
    console.log("Citations:", reply.assistantMessage.citations);
  } catch (err) {
    if (err instanceof ResolveAIError) {
      console.error("ResolveAI error", { code: err.code, requestId: err.requestId });
      return;
    }
    throw err;
  }
}
