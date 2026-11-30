import assert from "node:assert/strict";

const isSelfTest = process.argv.includes("--self-test");
const metricsToken = process.env.METRICS_TOKEN || (isSelfTest ? "self-test-metrics-token" : "");
let server;
let baseUrl = (process.env.TARGET_API_URL || "http://localhost:4000").replace(/\/+$/, "");

async function startSelfTestServer() {
  const { Router } = await import("express");
  const { createApp } = await import("../apps/api/dist/app.js");
  const { createLogger } = await import("../apps/api/dist/infrastructure/logger/logger.js");
  const { MetricsRegistry } = await import("../apps/api/dist/infrastructure/metrics/metrics.js");
  const { createRequireAuthMiddleware } = await import("../apps/api/dist/middleware/auth.js");

  const requireAuth = createRequireAuthMiddleware({
    sessionSecret: "self-test-session-secret-32-chars-minimum",
    isSessionActive: async () => false,
    resolveMembership: async () => null,
  });

  const dummyRouter = Router();
  const authRouter = Router();
  authRouter.get("/me", requireAuth, (_req, res) => {
    res.json({ success: true, data: {} });
  });

  const metrics = new MetricsRegistry();
  const app = createApp({
    logger: createLogger("silent"),
    allowedOrigins: ["http://localhost:3000"],
    readinessChecks: { checkMongo: async () => true, checkRedis: async () => true },
    metrics,
    metricsToken,
    v1Routers: {
      auth: authRouter,
      organizations: dummyRouter,
      projects: dummyRouter,
    },
  });

  await new Promise((resolve) => {
    server = app.listen(0, "127.0.0.1", () => resolve());
  });
  const addr = server.address();
  baseUrl = `http://127.0.0.1:${addr.port}`;
}

async function runChecks() {
  if (isSelfTest) {
    await startSelfTestServer();
  }

  try {
    // 1. Liveness
    const health = await fetch(`${baseUrl}/health`);
    assert.equal(health.status, 200, "GET /health must return 200");
    const healthBody = await health.json();
    assert.equal(healthBody.success, true);
    assert.equal(healthBody.data.status, "ok");
    assert.ok(health.headers.get("traceparent"), "traceparent header expected");

    // 2. Readiness
    const ready = await fetch(`${baseUrl}/ready`);
    assert.equal(ready.status, 200, "GET /ready must return 200");
    const readyBody = await ready.json();
    assert.equal(readyBody.data.status, "ready");

    // 3. Unauthenticated route enforcement
    const unauth = await fetch(`${baseUrl}/v1/auth/me`);
    assert.equal(unauth.status, 401, "Unauthenticated /v1/auth/me must return 401 or 404");

    // 4. Disallowed CORS rejection
    const badCors = await fetch(`${baseUrl}/health`, {
      headers: { Origin: "https://untrusted-origin.invalid" },
    });
    assert.equal(badCors.status, 403, "Disallowed CORS origin must return 403");

    // 5. Metrics endpoint check
    if (metricsToken) {
      const noTok = await fetch(`${baseUrl}/metrics`);
      assert.equal(noTok.status, 401, "Protected /metrics without bearer token must return 401");
      const withTok = await fetch(`${baseUrl}/metrics`, {
        headers: { Authorization: `Bearer ${metricsToken}` },
      });
      assert.equal(withTok.status, 200, "Authorized /metrics must return 200");
      const text = await withTok.text();
      assert.ok(text.includes("resolveai_http_requests_total"));
    } else {
      const openMetrics = await fetch(`${baseUrl}/metrics`);
      assert.equal(openMetrics.status, 200, "GET /metrics must return 200");
    }

    console.log(`[smoke-test] All staging/production smoke checks passed against ${baseUrl}`);
  } finally {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  }
}

runChecks().catch((err) => {
  console.error("[smoke-test] FAILED:", err);
  process.exit(1);
});
