import { timingSafeEqual } from "node:crypto";
import { Router, type NextFunction, type Request, type Response } from "express";
import { unauthenticatedError } from "../../errors/app-error.js";
import { sendSuccess } from "../../http/response.js";

export interface MetricsSnapshot {
  uptimeSeconds: number;
  activeRequests: number;
  httpRequestsTotal: number;
  httpErrorsTotal: number;
  httpDurationAvgMs: number;
  httpDurationMaxMs: number;
  statusBuckets: Record<"2xx" | "3xx" | "4xx" | "5xx", number>;
  aiProviderErrorsTotal: number;
  quotaRejectionsTotal: number;
  webhookDeliveriesTotal: { delivered: number; failed: number };
  ingestionJobsTotal: { completed: number; failed: number };
}

function constantTimeTokenMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
}

export class MetricsRegistry {
  private activeRequests = 0;
  private httpRequestsTotal = 0;
  private httpErrorsTotal = 0;
  private httpDurationSumMs = 0;
  private httpDurationMaxMs = 0;
  private readonly statusBuckets: Record<"2xx" | "3xx" | "4xx" | "5xx", number> = {
    "2xx": 0,
    "3xx": 0,
    "4xx": 0,
    "5xx": 0,
  };
  private readonly durationHistogramBuckets = {
    le50: 0,
    le100: 0,
    le250: 0,
    le1000: 0,
    inf: 0,
  };
  private aiProviderErrorsTotal = 0;
  private quotaRejectionsTotal = 0;
  private readonly webhookDeliveriesTotal = { delivered: 0, failed: 0 };
  private readonly ingestionJobsTotal = { completed: 0, failed: 0 };

  onRequestStart(): void {
    this.activeRequests += 1;
  }

  onRequestFinish(statusCode: number, durationMs: number): void {
    this.activeRequests = Math.max(0, this.activeRequests - 1);
    this.httpRequestsTotal += 1;
    this.httpDurationSumMs += durationMs;
    if (durationMs > this.httpDurationMaxMs) {
      this.httpDurationMaxMs = durationMs;
    }

    if (statusCode >= 500) {
      this.statusBuckets["5xx"] += 1;
      this.httpErrorsTotal += 1;
    } else if (statusCode >= 400) {
      this.statusBuckets["4xx"] += 1;
    } else if (statusCode >= 300) {
      this.statusBuckets["3xx"] += 1;
    } else {
      this.statusBuckets["2xx"] += 1;
    }

    if (durationMs <= 50) this.durationHistogramBuckets.le50 += 1;
    if (durationMs <= 100) this.durationHistogramBuckets.le100 += 1;
    if (durationMs <= 250) this.durationHistogramBuckets.le250 += 1;
    if (durationMs <= 1000) this.durationHistogramBuckets.le1000 += 1;
    this.durationHistogramBuckets.inf += 1;
  }

  recordAiProviderError(): void {
    this.aiProviderErrorsTotal += 1;
  }

  recordQuotaRejection(): void {
    this.quotaRejectionsTotal += 1;
  }

  recordWebhookDelivery(outcome: "delivered" | "failed"): void {
    this.webhookDeliveriesTotal[outcome] += 1;
  }

  recordIngestionJob(outcome: "completed" | "failed"): void {
    this.ingestionJobsTotal[outcome] += 1;
  }

  toJsonSnapshot(): MetricsSnapshot {
    const avg = this.httpRequestsTotal > 0 ? this.httpDurationSumMs / this.httpRequestsTotal : 0;
    return {
      uptimeSeconds: Math.floor(process.uptime()),
      activeRequests: this.activeRequests,
      httpRequestsTotal: this.httpRequestsTotal,
      httpErrorsTotal: this.httpErrorsTotal,
      httpDurationAvgMs: Math.round(avg * 100) / 100,
      httpDurationMaxMs: Math.round(this.httpDurationMaxMs * 100) / 100,
      statusBuckets: { ...this.statusBuckets },
      aiProviderErrorsTotal: this.aiProviderErrorsTotal,
      quotaRejectionsTotal: this.quotaRejectionsTotal,
      webhookDeliveriesTotal: { ...this.webhookDeliveriesTotal },
      ingestionJobsTotal: { ...this.ingestionJobsTotal },
    };
  }

  toPrometheusText(): string {
    const lines: string[] = [
      "# HELP resolveai_http_requests_total Total HTTP requests handled",
      "# TYPE resolveai_http_requests_total counter",
      `resolveai_http_requests_total{status_class="2xx"} ${this.statusBuckets["2xx"]}`,
      `resolveai_http_requests_total{status_class="3xx"} ${this.statusBuckets["3xx"]}`,
      `resolveai_http_requests_total{status_class="4xx"} ${this.statusBuckets["4xx"]}`,
      `resolveai_http_requests_total{status_class="5xx"} ${this.statusBuckets["5xx"]}`,
      "# HELP resolveai_active_requests Currently active HTTP requests",
      "# TYPE resolveai_active_requests gauge",
      `resolveai_active_requests ${this.activeRequests}`,
      "# HELP resolveai_http_request_duration_ms Request latency histogram in milliseconds",
      "# TYPE resolveai_http_request_duration_ms histogram",
      `resolveai_http_request_duration_ms_bucket{le="50"} ${this.durationHistogramBuckets.le50}`,
      `resolveai_http_request_duration_ms_bucket{le="100"} ${this.durationHistogramBuckets.le100}`,
      `resolveai_http_request_duration_ms_bucket{le="250"} ${this.durationHistogramBuckets.le250}`,
      `resolveai_http_request_duration_ms_bucket{le="1000"} ${this.durationHistogramBuckets.le1000}`,
      `resolveai_http_request_duration_ms_bucket{le="+Inf"} ${this.durationHistogramBuckets.inf}`,
      `resolveai_http_request_duration_ms_sum ${Math.round(this.httpDurationSumMs * 100) / 100}`,
      `resolveai_http_request_duration_ms_count ${this.httpRequestsTotal}`,
      "# HELP resolveai_quota_rejections_total Requests rejected by plan quota checks",
      "# TYPE resolveai_quota_rejections_total counter",
      `resolveai_quota_rejections_total ${this.quotaRejectionsTotal}`,
      "# HELP resolveai_ai_provider_errors_total Total AI provider call failures",
      "# TYPE resolveai_ai_provider_errors_total counter",
      `resolveai_ai_provider_errors_total ${this.aiProviderErrorsTotal}`,
      "# HELP resolveai_webhook_deliveries_total Webhook delivery outcomes",
      "# TYPE resolveai_webhook_deliveries_total counter",
      `resolveai_webhook_deliveries_total{status="delivered"} ${this.webhookDeliveriesTotal.delivered}`,
      `resolveai_webhook_deliveries_total{status="failed"} ${this.webhookDeliveriesTotal.failed}`,
      "# HELP resolveai_ingestion_jobs_total Ingestion job outcomes",
      "# TYPE resolveai_ingestion_jobs_total counter",
      `resolveai_ingestion_jobs_total{status="completed"} ${this.ingestionJobsTotal.completed}`,
      `resolveai_ingestion_jobs_total{status="failed"} ${this.ingestionJobsTotal.failed}`,
    ];
    return `${lines.join("\n")}\n`;
  }
}

export function createMetricsMiddleware(registry: MetricsRegistry) {
  return (_req: Request, res: Response, next: NextFunction): void => {
    const startNs = process.hrtime.bigint();
    registry.onRequestStart();

    res.on("finish", () => {
      const durationMs = Number(process.hrtime.bigint() - startNs) / 1_000_000;
      registry.onRequestFinish(res.statusCode, durationMs);
    });

    next();
  };
}

export function createMetricsRouter(
  registry: MetricsRegistry,
  options: { metricsToken?: string } = {},
): Router {
  const router = Router();

  router.get("/metrics", (req: Request, res: Response, next: NextFunction) => {
    if (options.metricsToken) {
      const auth = req.header("authorization");
      const provided = auth?.startsWith("Bearer ") ? auth.slice(7).trim() : "";
      if (!provided || !constantTimeTokenMatch(provided, options.metricsToken)) {
        next(unauthenticatedError("Valid metrics bearer token is required."));
        return;
      }
    }

    if (req.header("accept")?.includes("application/json")) {
      sendSuccess(res, registry.toJsonSnapshot());
      return;
    }

    res.status(200);
    res.setHeader("Content-Type", "text/plain; version=0.0.4; charset=utf-8");
    res.send(registry.toPrometheusText());
  });

  return router;
}
