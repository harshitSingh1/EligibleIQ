# EligibleIQ launch runbook

Status: NOT READY for unrestricted public launch. No live operations are authorized by this document.

## 1. Evidence gates

On the chosen release commit require successful Foundation verification (locked install, boundaries, typecheck, lint, isolated tests, actual next build, production-smoke), Firestore Rules Emulator with demo project and JDK 21, and disposable PostgreSQL 16 replay/security smoke. Rules and PostgreSQL workflows are path-filtered: dispatch explicitly on the release ref and record the tested SHA. Browser checks must cover desktop/mobile, light/dark, keyboard and actual auth flows. HTTP 200 on a page is not proof of authorization or database readiness.

## 2. Owner configuration

Use an isolated staging project first. Configure secrets in the hosting environment, never the repository or browser bundle. Consult .env.example and the backend environment validator for exact configuration. Set APP_URL to the actual HTTPS origin only after verifying ownership; previews should not advertise the production canonical. Configure Firebase authorized domains and supported sign-in providers. Preserve existing Firebase project/database identifiers until the owner explicitly approves a change. Set FIREBASE_PROJECT_ID, FIRESTORE_DATABASE_ID and matching NEXT_PUBLIC_FIRESTORE_DATABASE_ID, plus supported Firebase Admin service account credentials. Configure SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY and SUPABASE_DB_URL where required; service role and database credentials are server-only. Confirm identity linking, OTP, session refresh, logout, and account switching. Do not switch data ownership implicitly.

## 3. Database and rules

Read ELIGIBLEIQ_DATABASE_MIGRATION_RUNBOOK.md and the Firestore inventory runbook before changing anything. Export backups and demonstrate restoration in isolation. Compare hosted ledger to all 26 repository migrations. Confirm the pre-repair 0024 checksum was never applied before applying the corrected historical migration; if applied, stop and prepare a forward-only migration. Never reset or rewrite the hosted ledger. Compare deployed named-database rules and composite indexes against the repository, especially the empty/placeholder index manifest; do not deploy it blindly. Verify protected writes, cross-account denial, organization ownership, public projection and moderation on staging. Obtain explicit owner sign-off before live operations.

## 4. Operational gates

Provision the intended admin through the verified server-owned process, never a client role flag. Configure approved source inventory and publish only verified records. Test worker leases, fencing, retries, monitoring and schedule with a unique CRON_WORKER_SECRET (at least 32 characters); keep scheduler disabled until verification. Test catalogue freshness and pagination limits. External email and push are optional: configure only when actual provider acceptance and failure handling are verified. Account deletion and private verification documents are currently fail-closed; do not enable them until their server lifecycle and tenant-bound storage are verified. Before unrestricted launch, resolve account-deletion/privacy obligations and provide an effective authorized alternative if appropriate; document unavailable features clearly.

## 5. Deployment and rollback

Choose a Node-compatible Next.js hosting target (not static export). Build the exact release SHA using the frozen lockfile; run credential-free smoke first. Deploy to staging with restricted access, verify HTTPS, auth callback URLs, browser flows, cache/security headers and readiness, then promote only after all mandatory gates pass. Record artifact SHA, environment names (not values), migration ledger, rules/index versions, operator and approval. Monitor HTTP errors, provider failure rate, worker backlog and moderation queue. /api/v1/health is a liveness/configuration report, not a remote readiness probe.

On failure, pause scheduler and outbound delivery; revert application deployment to the last verified artifact. Do not automatically roll back SQL migrations or indexes: evaluate compatibility and use the tested restore/forward-repair procedure. Preserve audit evidence, revoke exposed credentials if applicable, and rerun staging gates before promotion.

## 6. Sign-off

Record each gate as passed, failed, blocked or not run, with exact SHA, evidence URL and operator. Never equate an applet compile, a configured workflow or a healthy HTTP endpoint with a production-ready system.
