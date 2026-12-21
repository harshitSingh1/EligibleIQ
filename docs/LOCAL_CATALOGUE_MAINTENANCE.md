# Local catalogue maintenance before deployment

The authenticated CLI uses your existing Firebase Admin credentials and verifies the active, email-verified super-admin in the production project's configured Firestore database. No hosted URL, cron worker secret, browser session, or Vercel deployment is required. Do not commit credentials or put them in reports.

From the repository root in PowerShell:

```powershell
git pull origin main
bun install --frozen-lockfile
$Email = "YOUR_VERIFIED_OWNER_EMAIL"
$LocalReport = Join-Path $env:TEMP "MaukaLoop-Local-Maintenance.json"
bun scripts/catalogue-operations.ts maintain-local-catalogue "--email=$Email" "--out=$LocalReport"
```

The preview only reads Firestore: it selects bounded targets for the five phases, does not acquire a lease, advance a cursor, perform employer HTTP requests, expire records, or publish. Review the selected IDs. The apply run reselects current records; its selections may differ from the preview, especially when the offline phase updates evidence for the subsequent live phase.

```powershell
bun scripts/catalogue-operations.ts maintain-local-catalogue "--email=$Email" --apply --verify-live "--out=$LocalReport"
```

Each phase can also be selected individually with `--phase=expiry`, `--phase=offline`, `--phase=live`, `--phase=published`, or `--phase=published_web`. For offline and expiry, only `--apply` is required. Live phases always require both `--apply` and `--verify-live` to execute external checks. All modes use existing governance, HTTP budgets, revision checks and moderation controls.

- Expiry: removes only public projections with a confirmed elapsed official deadline, records the owner in the audit log.
- Offline: recomputes private ATS evidence for due current captures.
- Live: verifies exact pending ATS vacancies when only availability needs refresh.
- Published: checks due ATS listings and creates private moderation tasks for closure/identity conflicts.
- Published web: checks due registered official notices and flags possible closure/change; ambiguous or unavailable responses do not automatically unpublish.

These are bounded sweeps, not full catalogue rechecks. Apply is limited to one completed run per phase per UTC hour, sharing the scheduled maintenance leases. A completed window is a safe no-op; retry next hour if `sweepContinues` is true. Preview does not reserve work, and concurrent operations can change selections. If a later phase fails, earlier phase results remain in the terminal and completed windows are not rerun.

Separate existing commands remain available to discover new records, recover incomplete ATS captures and generate human review packets:

```powershell
bun scripts/catalogue-operations.ts run-ingestion "--email=$Email" --max-sources=2 --max-records=5
bun scripts/catalogue-operations.ts recover-incomplete-ats "--email=$Email" --max-sources=2 --max-records=3
bun scripts/catalogue-operations.ts review-candidates "--email=$Email"
bun scripts/catalogue-operations.ts audit-projections "--email=$Email"
bun scripts/catalogue-operations.ts verify-public-catalogue "--email=$Email"
```

Discovery and recovery default to dry-run; explicitly add `--apply` after reviewing the source scope. Publication still requires a human-reviewed manifest and the separate explicit publication command. No local command here sets a schedule. After hosting, configure production APP_URL, MAUKALOOP_ENV and CRON_WORKER_SECRET and verify the hosted scheduler separately.


## Repair legacy published ATS source references

Use the owner CLI `repair-published-ats-sources --email=... --out=preview.json` to preview the bounded scan. Review the `repair` entries, then execute `repair-published-ats-sources --email=... --file=preview.json --out=applied.json --apply`. Re-run `audit-published-monitoring` afterward.

Only four explicitly known obsolete IDs (Celonis, FamPay, Hevo Data and Rubrik) are eligible, and only when the old source is absent, the exact posting matches its employer's ATS board, and the replacement source already permits that official API request. Apply rechecks the canonical revision and both source records in a transaction; changes are audited. No HTTP requests, source activation, publication, fresh-verification claims or public projection writes occur. Employer-branded Stripe and Rubrik Greenhouse job URLs are routed through their approved API, not through an unapproved crawler.

A missing government scholarship or research source is **not** an ATS alias. In particular, a scholarship guidelines PDF is not proof that the current application window is open. Keep these records in manual verification until an authorized source and current-cycle evidence are established. Do not broaden ingestion permissions merely to make the monitoring audit pass.

## Manual monitoring fallback

The existing `published_web` maintenance phase now also checks whether current non-ATS listings lack an approved automated notice route. It queues up to 15 private published-availability review tasks per run, separately from the three approved web fetch targets. Missing registry entries or policy holds never cause an outbound request or closure claim. Tasks are deduplicated by listing revision and source ID, and resolved tasks become due again after seven days while the listing remains current and held.

Review in Admin → Ingestion & Workers → Published availability review. For NSP scheme-guidelines PDFs, the task links to the official current-cycle scheme directory; check the student application deadline, not institute/officer verification deadlines. For other notices, open the exact official URL. Record factual notes and resolve the task only after human review. Task resolution does not update freshness timestamps or catalogue/publication status; make any supported correction through the governed editorial workflow. Known announced deadlines still expire through the independent expiry phase.

To exercise this before hosting, preview `maintain-local-catalogue --email=... --phase=published_web` and apply with `--apply --verify-live`. Only already-authorized official notice targets can perform external checks. If all targets are manual, HTTP requests remain zero.
