# Hosted catalogue maintenance (opt-in)

MaukaLoop is currently unhosted. This is a deployment-independent runner, not an active production scheduler. The existing authenticated POST ingestion endpoint remains the only execution path; all newly discovered and changed records are privately staged, and human publication approval remains required. The only automatic canonical transition is a recorded officially announced deadline passing. No Firebase credentials are needed by the scheduler itself.

## Before enabling

1. Deploy the Next.js application to a supported Node runtime and configure the actual Firebase project/database and server secrets. Verify production authentication, Firestore rules, admin catalogue health and source governance. A Cloudflare hosting choice still requires a complete Node/Firebase Admin compatibility test.
2. In hosted server settings set a high-entropy `CRON_WORKER_SECRET` (at least 32 characters). Do not expose as a public variable. Put the same secret in GitHub Actions repository Secrets. Never paste it in the terminal transcript or repository.
3. Set repository Actions variable `MAUKALOOP_APP_ORIGIN` to the deployed HTTPS origin only. Leave `MAUKALOOP_SCHEDULER_ENABLED` unset/false. In Actions, run Hosted catalogue ingestion with operation `preview`. It performs only local mocked safety tests and prints a bounded request plan, without a network call.
4. Verify the production server's staging-only policy, test manual owner ingestion, test retry and active lease behavior, and confirm safe runtime duration. Review the existing ingestion lease guarantees; do not assume that timing out the HTTP client cancels an in-flight server operation.
5. Set `MAUKALOOP_SCHEDULER_ENABLED=true` only after those checks. Manually run `ingestion`, inspect Admin Ingestion & Workers and Moderation Queue, then `recovery`. Run maintenance after inspecting the preview. A configured GitHub schedule uses all phases approximately every two hours. If the owner needs manual-only operation, leave the variable false and use the existing owner CLI until ready.
6. Disable by removing the enable variable, then rotate the server secret if needed in an incident. Do not force-retry busy or ambiguous timed-out requests. Use the same GitHub run retry window or wait for the recorded lease to resolve.

## Scope

The runner limits new ingestion to two approved sources with five records each and targeted ATS recovery to three records across two sources per invocation. It respects server-side backoff, has a stable GitHub run-based idempotency window, refuses redirects and non-HTTPS origins, and does not log credentials or raw response bodies. It stops on errors rather than calling a publication endpoint. The maintenance phases are also bounded: known deadline expiry (25 per window), pending offline evidence and live checking (6 per phase), published exact ATS rechecking (6 per window). Public scans use 250-record rotating cursor pages. Pending staging triage currently scans up to 250 rows; monitor truncation as the catalogue grows.

- Expiry checks only officially announced concrete closing times or dates, confirms the current deadline again in the fenced Firestore transaction, marks the canonical record expired, removes its public projection and writes an audit event. No raw or canonical records are deleted. Unknown, contradictory and estimated deadlines are not automatically changed.
- Offline and live evidence refresh reuse current-revision, source permission, budget and freshness safeguards. They never authorize a source or publish staging.
- Published ATS rechecking uses registered official sources and exact vacancy identity; records with distinct open availability reports are prioritized, but reports never establish closure. The checker writes private versioned evidence and places definite closure/identity conflicts into Ingestion & Workers → Published availability review. Inconclusive or blocked observations are retained as evidence, not interpreted as closure. Review the official source and update the canonical record through normal moderation if needed; resolving a task only acknowledges the review and records an audit event.
- Existing complete-feed closure proposals remain in the moderation queue. Non-ATS published records, source permission, and owner review still require source-specific treatment. Increase limits/schedule only after measuring actual request budgets and hosting execution time.


Local verification: `node --test scripts/run-hosted-catalogue-maintenance.test.mjs` and `node scripts/run-hosted-catalogue-maintenance.mjs preview`.
