const isSelfTest = process.argv.includes("--self-test");
const targetArgIdx = process.argv.indexOf("--target");
let targetUrl =
  targetArgIdx !== -1 && process.argv[targetArgIdx + 1]
    ? process.argv[targetArgIdx + 1].replace(/\/+$/, "")
    : (process.env.TARGET_API_URL || "http://localhost:4000").replace(/\/+$/, "");

const totalRequests = Number.parseInt(process.env.LOAD_TEST_REQUESTS || "150", 10);
const concurrency = Number.parseInt(process.env.LOAD_TEST_CONCURRENCY || "15", 10);
const maxP95Ms = Number.parseFloat(process.env.LOAD_TEST_MAX_P95_MS || "500");
const maxErrorRate = Number.parseFloat(process.env.LOAD_TEST_MAX_ERROR_RATE || "0");

let server;

async function startSelfTestServer() {
  const { createApp } = await import("../apps/api/dist/app.js");
  const { createLogger } = await import("../apps/api/dist/infrastructure/logger/logger.js");
  const { MetricsRegistry } = await import("../apps/api/dist/infrastructure/metrics/metrics.js");

  const metrics = new MetricsRegistry();
  const app = createApp({
    logger: createLogger("silent"),
    allowedOrigins: ["http://localhost:3000"],
    readinessChecks: { checkMongo: async () => true, checkRedis: async () => true },
    rateLimitMax: 5000,
    metrics,
  });

  await new Promise((resolve) => {
    server = app.listen(0, "127.0.0.1", () => resolve());
  });
  const addr = server.address();
  targetUrl = `http://127.0.0.1:${addr.port}`;
}

function percentile(sorted, pct) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((pct / 100) * sorted.length) - 1);
  return sorted[idx];
}

async function runLoadTest() {
  if (isSelfTest) {
    await startSelfTestServer();
  }

  try {
    const latencies = [];
    let errors = 0;
    let nextIdx = 0;

    async function worker() {
      while (nextIdx < totalRequests) {
        const idx = nextIdx++;
        const endpoint = idx % 2 === 0 ? "/health" : "/ready";
        const start = performance.now();
        try {
          const res = await fetch(`${targetUrl}${endpoint}`);
          if (!res.ok) {
            errors += 1;
          }
          await res.arrayBuffer();
        } catch {
          errors += 1;
        } finally {
          latencies.push(performance.now() - start);
        }
      }
    }

    await Promise.all(Array.from({ length: concurrency }, () => worker()));
    latencies.sort((a, b) => a - b);

    const p50 = Math.round(percentile(latencies, 50) * 100) / 100;
    const p95 = Math.round(percentile(latencies, 95) * 100) / 100;
    const p99 = Math.round(percentile(latencies, 99) * 100) / 100;
    const errorRate = totalRequests > 0 ? errors / totalRequests : 0;

    console.log(
      `[load-test] Target=${targetUrl} requests=${totalRequests} concurrency=${concurrency} p50=${p50}ms p95=${p95}ms p99=${p99}ms errorRate=${errorRate}`,
    );

    if (p95 > maxP95Ms || errorRate > maxErrorRate) {
      throw new Error(
        `Load test budget failed: p95=${p95}ms (max ${maxP95Ms}ms), errorRate=${errorRate} (max ${maxErrorRate})`,
      );
    }
  } finally {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  }
}

runLoadTest().catch((err) => {
  console.error("[load-test] FAILED:", err);
  process.exit(1);
});
