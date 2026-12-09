# EligibleIQ Ingestion and Background Worker Runbook

This runbook defines operational procedures, governance guardrails, and security controls for EligibleIQ's authoritative source ingestion engine and durable background worker infrastructure.

---

## 1. Approved Source Onboarding

Every ingestion source must be explicitly registered and approved before any network request or extraction can occur.
- **Data Model**: Stored in Firestore `/sources/{sourceId}`.
- **Required Fields**: `name`, `baseUrl`, `connectorType` (`official_api`, `rss_atom_feed`, `permitted_crawler`), `lifecycleState` (`active`, `degraded`, `suspended`), `permissionStatus` (`approved`), `allowedDomains`, `allowedPaths`, `pollingIntervalMinutes`, `rateLimitPerMinute`, `timeoutMs`, `maxPayloadBytes`.
- **Validation**:
  - Sources with `suspended` or unapproved permission status are automatically rejected by `validateApprovedSourceForFetch`.
  - URLs and redirects are validated against strict SSRF protection filters blocking loopback, RFC1918 private, link-local, cloud metadata, and IPv4-mapped IPv6 addresses.

---

## 2. Required Environment Variables

All background worker and ingestion infrastructure operates exclusively on the server side.
- `CRON_WORKER_SECRET`: Strong secret token required in `Authorization: Bearer <secret>` or `X-Cron-Worker-Secret` for triggering worker and ingestion scheduler endpoints. Reject missing, empty, or placeholder values.
- `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` (or `FIREBASE_SERVICE_ACCOUNT_KEY`): Server-side Firebase Admin credentials for durable Firestore persistence and lease coordination.
- `NEXT_PUBLIC_FIREBASE_API_KEY`, `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`, `NEXT_PUBLIC_FIREBASE_PROJECT_ID`: Client configuration for authorized frontend components.

*Note: Never expose `CRON_WORKER_SECRET` or service account keys in client code, public environment variables, or logs.*

---

## 3. Scheduler Configuration

- **Endpoints**:
  - `POST /api/v1/admin/workers` (trigger scheduled background jobs).
  - `POST /api/v1/admin/ingestion` (trigger source synchronization).
- **Execution Fencing**:
  - Endpoints require `authorizeScheduler` verification against `CRON_WORKER_SECRET`.
  - Workers acquire a transactional Firestore lease (`/workerRuns/{jobName}`) with an expiration timeout (default 5 minutes).
  - Execution tokens (`executionToken`) must be validated inside every worker transaction via `assertActiveWorkerLeaseInTransaction` to prevent zombie or replaced workers from committing mutations.

---

## 4. Dry-Run Verification

Before applying connector or ingestion changes to production:
- Use dry-run query parameters (`?dryRun=true` or equivalent test payloads).
- Verify that `validateApprovedSourceForFetch`, SSRF guards, and schema extraction execute successfully without writing records to `/opportunities` or `/ingestionStaging`.
- Inspect extraction results and fingerprint generation for duplicate detection correctness.

---

## 5. Resource and Request Limits

To prevent resource exhaustion and scraper abuse:
- **Wire Size Cap**: Maximum response body size enforced per request (default 5MB).
- **Decompression Bomb Protection**: Strict decompression ratio and output size limits on `gzip`, `deflate`, and `br`.
- **Concurrency Bounds**: Rate limits and batch size limits per worker execution window (default max 50 items per job batch).
- **Timeout Enforcements**: Hard request timeout per external fetch (default 15 seconds).

---

## 6. Retry and Dead-Letter Procedures

- **Idempotency**: Item-level ingestion and worker tasks use deterministic idempotency keys (`/workerItemIdempotency/{key}`) to prevent duplicate processing.
- **Bounded Retries**: Failed items support exponential backoff with jitter and attempt tracking.
- **Dead-Letter Queue (`/workerDeadLetters`)**:
  - Items exceeding maximum retry attempts are moved to the dead-letter queue.
  - Operators can inspect dead-letter records via admin APIs, correct malformed source data or schema definitions, and re-enqueue items manually or via administrative recovery tooling.

---

## 7. Monitoring

- **Execution Metrics**: Tracked in `/workerRuns` and `/workerCheckpoints`, including success counts, failure categories, start/finish timestamps, and attempt counts.
- **Alerting Signals**:
  - Consecutive worker failures or dead-letter accumulation exceeding threshold.
  - Source lifecycle degradation (`degraded` or `suspended` transitions).
  - Unauthorized scheduler trigger attempts (`401` / `403`).

---

## 8. Emergency Worker Disabling

In the event of anomalous scraping behavior, upstream source compromise, or cascading failures:
- **Immediate Action**: Revoke or rotate `CRON_WORKER_SECRET` in server environment variables to immediately block all external scheduler triggers (`501` / `401`).
- **Source Suspension**: Mark problematic sources as `suspended` in Firestore `/sources/{sourceId}` via the admin CMS or direct Firestore console.
- **Active Lease Termination**: Active worker runs can be forcefully cancelled or expired by updating `/workerRuns/{jobName}` lease expiration timestamps.

---

## 9. Incident Recovery

1. **Isolate**: Disable scheduled triggers and suspend affected sources.
2. **Inspect**: Review `/workerDeadLetters`, `/workerRuns`, and `/adminAuditLogs` for failure categories and blast radius.
3. **Reconcile**: Ensure published opportunity records remain untouched by scraped data (scraped items stage in `pending_review`).
4. **Resume**: Rotate secrets, verify ingestion outputs in dry-run mode, and re-enable workers incrementally.

---

## 10. Owner-Approved Deployment

- Deployments of Firestore security rules (`firestore.rules`) and index configurations (`firestore.indexes.json`) require explicit owner review and validation against the Firebase Rules Emulator test suite (`tests/rules/firestore.rules.emulator.mjs`).
- Never deploy rules or indexes without passing automated CI checks.
