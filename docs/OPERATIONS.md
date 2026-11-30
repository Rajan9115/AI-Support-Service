# ResolveAI — Operations, Monitoring, Deployment & Runbooks

## 1. Prerequisites

- **Node.js**: `>= 20.11.0` (LTS, Node 22 recommended in Docker)
- **npm**: `>= 10.0.0` (mandatory package manager per `PER_FILE_COMMIT_WORKFLOW.md`)
- **MongoDB Atlas** (with Atlas Vector Search enabled on `DocumentChunk.embedding`)
- **Redis** (for BullMQ ingestion/webhook queues and distributed rate limiting)

## 2. Local Setup & Quality Gates

```bash
npm install
cp .env.example .env
```

Available workspace verification commands:

- `npm run format:check` — Verify Prettier code style.
- `npm run lint` — Run ESLint across all apps and packages.
- `npm run typecheck` — Build shared libraries and run TypeScript typechecking across workspaces.
- `npm test` — Build shared/SDK/widget artifacts and run all Vitest suites.
- `npm run build` — Build `@resolveai/shared`, `@resolveai/sdk`, `@resolveai/widget`, `@resolveai/api`, and `@resolveai/dashboard`.

## 3. Telemetry, Health, Metrics & Alerting

- **Structured Logging**: JSON logs with `requestId`, `traceId` (W3C `traceparent`), HTTP status, duration, and automatic field redaction for tokens/secrets/passwords (`apps/api/src/infrastructure/logger/logger.ts`).
- **Health & Readiness Endpoints**:
  - `GET /health` — Process liveness check (`200 ok`).
  - `GET /ready` — Dependency readiness checking MongoDB and Redis (`503 DEPENDENCY_UNAVAILABLE` if down).
- **Metrics Endpoints**:
  - `GET /metrics` — Prometheus text exposition format (`resolveai_http_requests_total`, `resolveai_http_request_duration_ms`, `resolveai_active_requests`, `resolveai_quota_rejections_total`, `resolveai_ai_provider_errors_total`, `resolveai_webhook_deliveries_total`, `resolveai_ingestion_jobs_total`). Guarded by `Authorization: Bearer $METRICS_TOKEN` when `METRICS_TOKEN` is configured.
  - `GET /v1/analytics/metrics` — Authenticated JSON snapshot for organization owners/admins.

### Recommended Alert Thresholds

| Signal                           | Threshold                      | Action                                                           |
| -------------------------------- | ------------------------------ | ---------------------------------------------------------------- |
| API 5xx error rate               | > 1% for 5m                    | Inspect logs by `requestId`/`traceId`, check downstream runbooks |
| API p95 latency                  | > 500ms sustained              | Inspect MongoDB query latency & Gemini response time             |
| `/ready` failures                | >= 2 consecutive checks        | Pull instance out of load balancer; inspect Mongo/Redis          |
| AI provider error burst          | > 5 failures / min             | Verify Gemini status/quotas; ensure handover fallback triggers   |
| BullMQ failed/dead-letter growth | Any sustained dead-letter rise | Inspect failed worker jobs & webhook delivery history            |

## 4. Database Query & Index Review Summary

Critical compound and unique indexes defined on collections:

- `Organization`: unique `slug`
- `OrganizationMember`: unique `{ organizationId, userId }`
- `Project`: unique `{ organizationId, slug }`, unique `publicId`
- `ApiKey`: unique `keyHash`, `{ organizationId, projectId, revokedAt }`
- `AuditLog`: `{ organizationId, createdAt: -1 }`
- `KnowledgeBase`: `{ organizationId, status }`
- `ProjectKnowledgeBase`: unique `{ projectId, knowledgeBaseId }`, `{ organizationId, projectId, enabled }`
- `Document`: `{ organizationId, knowledgeBaseId, status, updatedAt: -1 }`
- `DocumentChunk`: `{ organizationId, knowledgeBaseId, documentId, version }` + Atlas Vector Search prefilter fields (`organizationId`, `knowledgeBaseId`, `version`)
- `Conversation`: `{ organizationId, projectId, status, updatedAt: -1 }`
- `Message`: `{ conversationId, createdAt: 1 }`, sparse unique `{ conversationId, idempotencyKey }`
- `Ticket`: `{ organizationId, projectId, status, priority, updatedAt: -1 }`
- `Webhook`: `{ organizationId, projectId, enabled }`
- `WebhookDelivery`: unique `{ webhookId, eventId }`, `{ organizationId, webhookId, createdAt: -1 }`
- `ExternalIntegration`: unique `{ organizationId, projectId, name }`
- `UsageRecord`: `{ organizationId, createdAt: -1 }`, `{ organizationId, metricType, createdAt: -1 }`, unique `{ organizationId, metricType, idempotencyKey }`

## 5. Production Deployment, Load Testing, Backup Drills & Rollback

### Container Images & Pipeline

- API & Worker image: `infrastructure/docker/Dockerfile.api` (non-root `node` user)
- Dashboard image: `infrastructure/docker/Dockerfile.dashboard` (non-root `node` user)
- Compose reference topology: `infrastructure/docker/docker-compose.production.yml` (all production secrets injected via secret manager environment variables, never committed to source control)
- GitHub Actions release pipeline: `.github/workflows/deploy.yml`

### Automated Verification Drills

- **Staging/Production Smoke Check**: `TARGET_API_URL=https://staging.example.com node scripts/smoke-test.mjs` (or `node scripts/smoke-test.mjs --self-test` locally against the built bundle).
- **Load Benchmark**: `node scripts/load-test.mjs --self-test` (or `--target https://staging.example.com` with `LOAD_TEST_MAX_P95_MS=500`).
- **Backup & Restore Verification Drill**: `node scripts/backup-restore-drill.mjs` verifies snapshot checksums (`SHA-256`) and multi-tenant restore integrity before release.

### Rollback Plan

1. Halt traffic promotion or re-point service orchestrator task definition / container tag to previous verified release tag (`vX.Y.Z`).
2. Keep additive MongoDB schema changes backward-compatible so previous API/worker image versions continue serving without downtime.
3. Re-run `node scripts/smoke-test.mjs` immediately after rollback.

## 6. Incident Runbooks

### A. AI Provider Outage (Gemini)

1. Check `resolveai_ai_provider_errors_total` and filtered Pino error logs (`code: "AI_PROVIDER_ERROR"`).
2. Confirm whether `GEMINI_API_KEY` quota or upstream region outage is occurring.
3. Verify human-handover rules are active so failed AI turns safely transition conversations to `handover_requested` without losing customer messages.

### B. BullMQ Queue Backlog & Webhook Dead-Letters

1. Inspect Redis health via `/ready` and worker logs for `resolveai-ingestion` and `resolveai-webhooks`.
2. Verify worker concurrency and upstream target responsiveness; remember non-retryable SSRF/4xx errors move directly to `dead_letter`.
3. Once root cause clears, operators can replay dead-letter deliveries from `/integrations` or `POST /v1/projects/:projectId/webhooks/:webhookId/deliveries/:deliveryId/replay`.

### C. Private Object Storage Outage

1. Verify volume mount permissions (`/app/.storage/private`) or S3-compatible bucket connectivity and IAM credentials.
2. Monitor failed uploads (`status: "failed"` on `Document`); re-trigger sync once storage recovers without duplicating indexed chunks.

### D. MongoDB Outage / Failover

1. `/ready` reports `503` while `/health` remains up so orchestrators drain traffic cleanly without crash-looping.
2. Check Atlas network allowlist, TLS certs, and replica set primary elections; verify driver auto-reconnect completes and run `scripts/smoke-test.mjs`.
