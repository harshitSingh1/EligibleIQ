# EligibleIQ — Owner Production Activation & Ingestion CLI Runbook (Windows PowerShell)

This runbook documents the exact owner-operated Windows PowerShell workflow for **`scripts/catalogue-operations.ts`** targeting EligibleIQ's authoritative Firebase production database:

- **Firebase Project**: `maukaloop`
- **Firestore Database**: `ai-studio-a0907ed4-b1cc-472e-9c9b-add3e7731d11`
- **Owner Super Admin**: `sharshitsingh007@gmail.com`

All commands reuse EligibleIQ's existing Firestore canonical catalogue, `publicOpportunities` projection, Master Official Source Library, source governance services, recurring program/exam onboarding services, durable ingestion orchestrator, and moderation/audit logging services.

---

## Security & Safety Rules

1. **Dry-run by default**: Every mutating command previews changes without writing to Firestore unless you explicitly pass `--apply`.
2. **Two-stage publication gate**: Importing candidates **always** stages them into `pending_review`. Publishing requires **both** `--apply` AND `--approve-publish` AND explicit selection (`--ids=...` or a reviewed `--manifest=...` file with `"approved": true` per record). Blanket unreviewed publishing is refused.
3. **Identity & target verification**: Before any operation runs, the CLI verifies:
   - Firebase Auth user exists and has a verified email (`emailVerified === true`)
   - Active `super_admin` record in Firestore `adminRoles`
   - Configured Firebase project equals `maukaloop`
   - Configured Firestore database equals `ai-studio-a0907ed4-b1cc-472e-9c9b-add3e7731d11`
4. **Never commit credentials or approval artifacts containing private data** to Git. Never paste private keys or service account JSON into chat or logs.

---

## Step 0 — PowerShell Session Prerequisites

Run from the repository root in Windows PowerShell:

```powershell
# Point Firebase Admin SDK to your local authorized service account JSON file
$env:GOOGLE_APPLICATION_CREDENTIALS = "C:\path\to\maukaloop-service-account.json"

# Confirm target Firebase project & named database (optional if already in firebase-applet-config.json / .env.local)
$env:FIREBASE_PROJECT_ID = "maukaloop"
$env:FIREBASE_FIRESTORE_DATABASE_ID = "ai-studio-a0907ed4-b1cc-472e-9c9b-add3e7731d11"

# Set owner email once for this PowerShell session
$OwnerEmail = "sharshitsingh007@gmail.com"
```

Verify CLI help without touching Firestore:

```powershell
npx tsx scripts/catalogue-operations.ts --help
```

---

## Step 1 — Inspect Authoritative Production Inventory (Read-Only)

```powershell
npx tsx scripts/catalogue-operations.ts inventory --email="$OwnerEmail"
```

---

## Step 2 — Reconcile Legacy Unverified / Expired Opportunities

Preview first (dry-run):

```powershell
npx tsx scripts/catalogue-operations.ts reconcile-legacy --email="$OwnerEmail"
```

Apply once reviewed:

```powershell
npx tsx scripts/catalogue-operations.ts reconcile-legacy --email="$OwnerEmail" --apply --reason="C02.03A owner legacy catalogue reconciliation"
```

---

## Step 3 — Onboard Master Official Source Library, Recurring Programs & Canonical Exams

### 3A. Master Official Source Library (starts as `draft` / `pending_verification`, never auto-activated)

```powershell
# Preview all source groups (or filter with --group="major_tech_ats")
npx tsx scripts/catalogue-operations.ts onboard-sources --email="$OwnerEmail"

# Apply onboarding (add --submit-for-verification to move drafts into pending_verification)
npx tsx scripts/catalogue-operations.ts onboard-sources --email="$OwnerEmail" --submit-for-verification --apply
```

### 3B. Recurring Program Directory Baseline

```powershell
# Dry-run preview
npx tsx scripts/catalogue-operations.ts onboard-programs --email="$OwnerEmail"

# Apply
npx tsx scripts/catalogue-operations.ts onboard-programs --email="$OwnerEmail" --apply
```

### 3C. Canonical Examination Definitions

```powershell
# Dry-run preview
npx tsx scripts/catalogue-operations.ts onboard-exams --email="$OwnerEmail"

# Apply
npx tsx scripts/catalogue-operations.ts onboard-exams --email="$OwnerEmail" --apply
```

### 3D. Check Source Governance Status

```powershell
npx tsx scripts/catalogue-operations.ts list-source-status --email="$OwnerEmail"
```

*(Note: Source approval/activation remains governed by your existing Super Admin governance flow before `run-ingestion` executes against an active source.)*

---

## Step 4 — Execute Bounded Live Ingestion (for Approved & Active Sources)

```powershell
# Dry-run preview of eligible active sources (no network fetch or Firestore writes)
npx tsx scripts/catalogue-operations.ts run-ingestion --email="$OwnerEmail" --max-sources=3 --max-records=15

# Execute live ingestion for specific active source(s) (stages into ingestionStagingItems; never auto-publishes)
npx tsx scripts/catalogue-operations.ts run-ingestion --email="$OwnerEmail" --source-ids="src-greenhouse-stripe,src-greenhouse-rubrik" --max-records=15 --apply

# Inspect staged items awaiting moderation
npx tsx scripts/catalogue-operations.ts inspect-staging --email="$OwnerEmail"
```

---

## Step 5 — Bulk Import or Reconcile Verified Opportunity Dataset (JSON / JSONL)

The revalidated Indian opportunity dataset is located at:

- `data/verified-opportunity-candidates-c02-03a.json` (29 re-audited records as of `2026-12-15`: 13 live ATS postings classified as `Deadline unspecified` / `open_deadline_unspecified`, 13 live NSP 2026–27 schemes with verified Specifications PDFs and student deadline `2026-12-31`, plus 3 NSP schemes explicitly flagged for manual review due to portal conflict, renewal-only homepage notice, or null NSP specification PDF link).

### 5A. If Importing Fresh Candidates (Dry-Run First, Then Stage into `pending_review`)

```powershell
# Dry-run preview (zero Firestore writes)
npx tsx scripts/catalogue-operations.ts import-candidates --email="$OwnerEmail" --file="data/verified-opportunity-candidates-c02-03a.json"

# Stage validated candidates into pending_review (never auto-publishes)
npx tsx scripts/catalogue-operations.ts import-candidates --email="$OwnerEmail" --file="data/verified-opportunity-candidates-c02-03a.json" --apply
```

### 5B. If Candidates Are Already Staged in `pending_review` — Apply Non-Destructive Corrections (`correct-pending`)

Use `correct-pending` to repair already-staged `pending_review` records (replacing undocumented `Rolling applications` with `Deadline unspecified`, fixing mislinked NSP PDFs, separating verification deadlines from student deadlines, and recording source conflict / renewal-only flags) without deleting any records or auto-publishing:

```powershell
# Dry-run diff preview (zero Firestore writes)
npx tsx scripts/catalogue-operations.ts correct-pending --email="$OwnerEmail" --file="data/verified-opportunity-candidates-c02-03a.json"

# Apply non-destructive updates to already-staged pending_review records
npx tsx scripts/catalogue-operations.ts correct-pending --email="$OwnerEmail" --file="data/verified-opportunity-candidates-c02-03a.json" --apply --reason="C02.03A.01 non-destructive correction of staged employer deadlines and NSP scheme evidence"
```

---

## Step 5C — Run Automated Live Evidence Revalidation (`revalidate-evidence`)

Re-checks official Greenhouse/Lever APIs, live NSP scheme listings, PDF headers (via bounded Range GET), HTTP 404/410 closures, HTTP 200 soft-closed pages, and redirects to generic career homepages while respecting `robots.txt` and never bypassing login walls or CAPTCHAs:

```powershell
# Dry-run live evidence revalidation for all pending_review candidates (zero Firestore writes)
npx tsx scripts/catalogue-operations.ts revalidate-evidence --email="$OwnerEmail" --scope=pending --max-records=50 --out="tmp-revalidation-report.json"

# Optional: apply non-destructive pending_review status/metadata updates from live revalidation
npx tsx scripts/catalogue-operations.ts revalidate-evidence --email="$OwnerEmail" --scope=pending --max-records=50 --apply --reason="C02.03A.01 live official evidence revalidation"
```

## Step 5D — Raw Database Diagnostics & Non-Destructive Schema Repair (`diagnose-records` & `repair-records`)

If `review-candidates` or `revalidate-evidence` ever reports `0` pending records unexpectedly (or emits a `parser_incompatibility` / `invalid_persisted_records` warning), **do not reimport the dataset or delete documents**. Run the strictly read-only raw database diagnostic first:

```powershell
# 1. Read-only raw Firestore inspection (zero writes; checks raw vs parsed counts, rejected IDs/reasons, and all 29 dataset IDs)
npx tsx scripts/catalogue-operations.ts diagnose-records --email="$OwnerEmail" --out="tmp-diagnose-records.json"
```

If `diagnose-records` reports schema-incompatible or nullable fields (for example `deadlineExactAt: null`, omitted `maxExperienceMonths`, Firestore `Timestamp` fields, or missing optional arrays), preview and apply the non-destructive repair:

```powershell
# 2. Dry-run preview of field-level repairs (zero writes; shows exact before/after diffs)
npx tsx scripts/catalogue-operations.ts repair-records --email="$OwnerEmail" --out="tmp-repair-preview.json"

# 3. Apply non-destructive schema repairs (preserves IDs, provenance, audit logs, and pending_review status; NEVER auto-publishes or deletes)
npx tsx scripts/catalogue-operations.ts repair-records --email="$OwnerEmail" --apply --reason="C02.03A.02 non-destructive schema repair for persisted pending records"
```

After repairing schema incompatibilities, re-run `correct-pending` (dry-run then `--apply`), `revalidate-evidence`, and `review-candidates` to confirm all pending records reappear cleanly:

```powershell
# 4. Re-check pending dataset corrections (dry-run first)
npx tsx scripts/catalogue-operations.ts correct-pending --email="$OwnerEmail" --file="data/verified-opportunity-candidates-c02-03a.json"
npx tsx scripts/catalogue-operations.ts correct-pending --email="$OwnerEmail" --file="data/verified-opportunity-candidates-c02-03a.json" --apply --reason="C02.03A.02 verify pending dataset alignment after schema repair"

# 5. Re-run live evidence revalidation (dry-run)
npx tsx scripts/catalogue-operations.ts revalidate-evidence --email="$OwnerEmail" --scope=pending --max-records=50 --out="tmp-revalidation-report.json"
```

---

## Step 6 — Generate Compact 4-Group Review Report & Expiring Approval Manifest

Export the grouped bulk review report and expiring, fingerprinted approval manifest template (every entry defaults to `"approved": false` with empty `"verificationNotes": ""` — zero premature human-approval claims):

```powershell
npx tsx scripts/catalogue-operations.ts review-candidates --email="$OwnerEmail" --out="tmp-approved-manifest.json"
```

The CLI prints 4 compact review groups (`evidenceBackedCandidates`, `manualReviewRequired`, `metadataCorrectionRequired`, `closedOrInvalidCandidates`) with exact classification statuses (`ready_for_approval`, `needs_availability_verification`, `needs_deadline_verification`, `conflicting_source_evidence`, `generic_source_url`, `upcoming_not_yet_open`, `closed_or_expired`, `duplicate`, `unsupported_classification`, `material_change_requires_review`).

Open `tmp-approved-manifest.json`:
1. Confirm `manifestExpiresAt` has not passed (manifests expire after 72 hours).
2. Flip `"approved": true` **only** on the specific evidence-backed records you personally approve.
3. Fill in concise `"verificationNotes"` for each approved record (do not edit `evidenceFingerprint` — any change to the underlying record after review automatically blocks publication until you re-run `review-candidates`).

---

## Step 7 — Publish Explicitly Approved Opportunities

### Option A — Using Your Reviewed Approval Manifest (Recommended)

```powershell
# Dry-run preview first (verifies expiry, evidence fingerprints, and live review gates)
npx tsx scripts/catalogue-operations.ts publish-approved --email="$OwnerEmail" --manifest="tmp-approved-manifest.json" --approve-publish

# Apply publication (updates canonical opportunities, syncs publicOpportunities projection, writes adminAuditLogs)
npx tsx scripts/catalogue-operations.ts publish-approved --email="$OwnerEmail" --manifest="tmp-approved-manifest.json" --approve-publish --apply --reason="Owner reviewed and approved verified C02.03A.01 batch"
```

### Option B — Explicitly Selecting Specific Opportunity / Staging IDs

```powershell
# Dry-run preview
npx tsx scripts/catalogue-operations.ts publish-approved --email="$OwnerEmail" --ids="opp-stripe-swe-new-grad-blr-2027,opp-rubrik-swe-ui-winter-intern-2027" --approve-publish

# Apply publication
npx tsx scripts/catalogue-operations.ts publish-approved --email="$OwnerEmail" --ids="opp-stripe-swe-new-grad-blr-2027,opp-rubrik-swe-ui-winter-intern-2027" --approve-publish --apply --reason="Owner spot-approved verified roles"
```

---

## Step 8 — Verify Student-Facing Public Catalogue Projection

```powershell
npx tsx scripts/catalogue-operations.ts verify-public-catalogue --email="$OwnerEmail"
```

Confirms:
- Every record in `publicOpportunities` is strictly published, verified, non-demo, non-quarantined, and non-expired (honoring both IST calendar deadlines and exact closing timestamps).
- Zero unverified, closed, upcoming-prep, or expired leaks exist in the public projection.

---

## Step 9 — Published Catalogue Correction & Projection Reconciliation (C02.03A.03)

Use this exact sequence when verified candidates are already in `published` status and require publication auditing, non-destructive metadata/lifecycle correction, and `publicOpportunities` projection reconciliation:

### 9.1 Inspect Publication History (Strictly Read-Only)

```powershell
npx tsx scripts/catalogue-operations.ts audit-publications --email="$OwnerEmail" --out="tmp-publication-audit.json"
```

### 9.2 Preview Published Catalogue Corrections (Dry-Run — Zero Firestore Writes)

```powershell
npx tsx scripts/catalogue-operations.ts reconcile-published --email="$OwnerEmail" --file="data/verified-opportunity-candidates-c02-03a.json" --out="tmp-reconcile-published-preview.json"
```

Review `tmp-reconcile-published-preview.json` to confirm:
- Safe metadata corrections for the 13 live employer ATS opportunities (`Rolling applications` -> `Deadline unspecified` / `open_deadline_unspecified`) and 13 open NSP schemes.
- Expiry transition for `opp-iitb-fossee-2026` (past `2026-11-28` deadline) with stale projection removal.
- Non-public review/quarantine transitions (with projection removal) for `opp-gsoc-2027-prep` (recurring program directory candidate), `opp-jpmorgan-virtual-sim` (generic Forage homepage), `opp-nsp-depwd-top-class-disabilities-2026-27` (conflicting deadline), `opp-nsp-pm-usp-sss-jkl-2026-27` (renewal-only conflict), and `opp-nsp-mnre-nref-fellowship-2026-27` (missing NSP specification PDF link).

### 9.3 Apply Authorized Published Catalogue Corrections

```powershell
npx tsx scripts/catalogue-operations.ts reconcile-published --email="$OwnerEmail" --file="data/verified-opportunity-candidates-c02-03a.json" --apply --reason="C02.03A.03 owner-authorized published catalogue correction and availability gate enforcement" --out="tmp-reconcile-published-applied.json"
```

*(Preserves canonical document IDs, student bookmarks, application tracker relationships, and provenance; never deletes records, creates duplicates, or fabricates verification notes.)*

### 9.4 Audit & Reconcile Stale or Drifted Public Projections

```powershell
# Read-only projection audit across all 6 anomaly classes
npx tsx scripts/catalogue-operations.ts audit-projections --email="$OwnerEmail" --out="tmp-projection-audit.json"

# Dry-run preview of projection reconciliation (zero writes)
npx tsx scripts/catalogue-operations.ts reconcile-projections --email="$OwnerEmail"

# Apply projection reconciliation (removes stale/orphaned projections; refreshes actionable published projections; NEVER publishes unpublished records)
npx tsx scripts/catalogue-operations.ts reconcile-projections --email="$OwnerEmail" --apply --reason="C02.03A.03 publicOpportunities projection reconciliation"
```

### 9.5 Revalidate Live Public Catalogue & Inventory

```powershell
npx tsx scripts/catalogue-operations.ts verify-public-catalogue --email="$OwnerEmail"
npx tsx scripts/catalogue-operations.ts inventory --email="$OwnerEmail"
```

### 9.6 Review Quarantined Candidates Requiring Renewed Owner Approval

```powershell
npx tsx scripts/catalogue-operations.ts review-candidates --email="$OwnerEmail" --out="tmp-renewed-approval-manifest.json"
```

---

## Portable Opportunity Import Schema (`eligibleiq.opportunity-candidates.v1`)

Both **JSON** (envelope object `{ "schemaVersion": "eligibleiq.opportunity-candidates.v1", "candidates": [...] }` or plain JSON array) and **JSONL** (one candidate JSON object per line) are supported (limits: 5 MB max file size, 250 candidates per batch).

Key accuracy fields enforced by `lib/catalogue/bulk-import-and-review.ts`:

- `officialUrl`, `applicationUrl`, `canonicalUrl`: must be valid public `https://` or `http://` URLs (private/loopback IPs, `javascript:`, and `data:` schemes are rejected).
- `deadline` (`YYYY-MM-DD` or `'Rolling'`) + optional `deadlineExactAt` (ISO-8601 timestamp with offset, e.g., `2026-12-15T17:00:00+05:30`). Exact closing timestamps are **never** extended to midnight.
- `maxExperienceMonths` (`number | null`) + `experienceRequirementStatus` (`'zero_experience_explicit' | 'explicit_range' | 'unknown'`). Unknown experience **must** use `maxExperienceMonths: null` and `experienceRequirementStatus: 'unknown'` — never `0`.
- `unknownFields`: explicit array of eligibility/compensation/deadline fields omitted in the official source.
- Provenance fields: `sourceIdentifier`, `sourceType`, `sourceName`, `availabilityEvidence`, `eligibilityEvidence`, `deadlineEvidence`, `compensationEvidence`, `verifiedAt`.

---

## Step 10 — Automated Employer ATS Onboarding, Owner Approval & First Production Ingestion (C02.03B)

Use this exact sequence to onboard the **67 live-verified official employer ATS boards** (`employer_ats_boards`: 40 Greenhouse, 10 Lever, 17 Ashby), approve and activate the **10-board starter batch** under owner `super_admin` governance, execute EligibleIQ's first durable production ingestion run, and review privately staged candidates before any publication.

### 10.1 Onboard the Employer ATS Board Group (Starts Unverified / Pending Permission Review)

```powershell
# Dry-run preview (zero Firestore writes)
npx tsx scripts/catalogue-operations.ts onboard-sources --email="$OwnerEmail" --group="employer_ats_boards" --submit-for-verification

# Apply idempotent onboarding (creates unverified Pending Verification sources with connectors disabled)
npx tsx scripts/catalogue-operations.ts onboard-sources --email="$OwnerEmail" --group="employer_ats_boards" --submit-for-verification --apply
```

### 10.2 Preview the Curated 10-Board Starter Batch with Live Endpoint Smoke Tests (Read-Only)

```powershell
# Read-only governance validation + live secureExternalFetch smoke test on the 10 starter boards
npx tsx scripts/catalogue-operations.ts preview-source-activation --email="$OwnerEmail" --starter-batch --out="tmp-source-activation-manifest.json"
```

Open `tmp-source-activation-manifest.json` and review every entry's `endpointUrl`, `allowedDomains`, `connectorType`, and `smokeTest` result. For each board you personally authorize:
1. Change `"ownerApproved": false` to `"ownerApproved": true`.
2. Fill in `"ownerVerificationNotes"` (at least 10 characters). Do not alter `endpointUrl` or `manifestFingerprint`.

### 10.3 Approve Reviewed Sources (Transitions to `verified` + `Paused` / Approved-Inactive)

```powershell
# Dry-run preview (zero Firestore writes)
npx tsx scripts/catalogue-operations.ts approve-sources --email="$OwnerEmail" --manifest="tmp-source-activation-manifest.json" --notes="Owner verified official public ATS job board APIs for C02.03B starter batch"

# Apply approval (sources remain Paused/inactive until explicitly activated; never auto-activates)
npx tsx scripts/catalogue-operations.ts approve-sources --email="$OwnerEmail" --manifest="tmp-source-activation-manifest.json" --notes="Owner verified official public ATS job board APIs for C02.03B starter batch" --apply
```

### 10.4 Activate Approved Sources (Transitions Approved Sources to `Active` + Connector Enabled)

```powershell
# Dry-run preview (refuses any unverified source)
npx tsx scripts/catalogue-operations.ts activate-sources --email="$OwnerEmail" --manifest="tmp-source-activation-manifest.json" --reason="Activate owner-approved C02.03B starter ATS boards"

# Apply activation
npx tsx scripts/catalogue-operations.ts activate-sources --email="$OwnerEmail" --manifest="tmp-source-activation-manifest.json" --reason="Activate owner-approved C02.03B starter ATS boards" --apply

# Confirm truthful governance state breakdown
npx tsx scripts/catalogue-operations.ts list-source-status --email="$OwnerEmail"
```

### 10.5 Execute First Durable Production Ingestion Run (Private Staging Only — Zero Auto-Publishing)

```powershell
# Dry-run preview of eligible active sources
npx tsx scripts/catalogue-operations.ts run-ingestion --email="$OwnerEmail" --max-sources=10 --max-records=25

# Apply bounded durable ingestion (stages new/changed items privately into ingestionStagingItems; never auto-publishes)
npx tsx scripts/catalogue-operations.ts run-ingestion --email="$OwnerEmail" --max-sources=10 --max-records=25 --apply
```

### 10.6 Inspect Staged Candidates, Review & Optionally Publish Approved Entries

```powershell
# Inspect private ingestionStagingItems & pending_review opportunities
npx tsx scripts/catalogue-operations.ts inspect-staging --email="$OwnerEmail"

# Generate 4-group review report & expiring approval manifest (default approved=false)
npx tsx scripts/catalogue-operations.ts review-candidates --email="$OwnerEmail" --out="tmp-ats-approved-manifest.json"

# After manually reviewing tmp-ats-approved-manifest.json and flipping approved=true on selected records:
npx tsx scripts/catalogue-operations.ts publish-approved --email="$OwnerEmail" --manifest="tmp-ats-approved-manifest.json" --approve-publish
npx tsx scripts/catalogue-operations.ts publish-approved --email="$OwnerEmail" --manifest="tmp-ats-approved-manifest.json" --approve-publish --apply --reason="Owner reviewed and approved first C02.03B ATS batch"

# Confirm authoritative inventory & student-facing public projection parity
npx tsx scripts/catalogue-operations.ts verify-public-catalogue --email="$OwnerEmail"
npx tsx scripts/catalogue-operations.ts inventory --email="$OwnerEmail"
```

---

## Step 11 — Production Candidate Quality, Staging Reconciliation, Permission Compliance & Incremental Continuation (C02.03B.01)

Use this sequence to audit source permission compliance, normalize existing pending staging items (employer aliases, experience classification, availability honesty, `incomplete_title_summary_only` gating, and noisy `chg_*` diff suppression), drain deferred Greenhouse enrichment/batch continuations, and export both JSON + CSV review reports.

> **Windows UTF-8 BOM Note**: PowerShell editors and `Set-Content -Encoding UTF8` in Windows PowerShell 5.1 prepend a UTF-8 BOM (`\uFEFF`). `scripts/catalogue-operations.ts` automatically strips leading UTF-8 BOMs from all `--file` and `--manifest` inputs, and you can also write clean UTF-8 without BOM using `Set-Content -Encoding utf8NoBOM` in PowerShell 7+.

### 11.1 Audit & Reconcile Source Permission Compliance (Backfill Verified ATS Terms/Docs & Flag Missing Scope)

```powershell
# Strictly read-only permission compliance audit across active/verified sources
npx tsx scripts/catalogue-operations.ts audit-source-permissions --email="$OwnerEmail" --out="tmp-source-permission-audit.json"

# Dry-run backfill of verified official ATS API docs/terms URLs & Meesho 20s timeout
npx tsx scripts/catalogue-operations.ts audit-source-permissions --email="$OwnerEmail" --backfill-verified-metadata --pause-non-compliant

# Apply metadata backfill (and pause any non-compliant Active sources lacking documented API/terms evidence)
npx tsx scripts/catalogue-operations.ts audit-source-permissions --email="$OwnerEmail" --backfill-verified-metadata --pause-non-compliant --apply --reason="C02.03B.01 source permission governance audit and timeout update"
```

### 11.2 Audit & Non-Destructively Reconcile Existing Pending Staging Quality

```powershell
# Read-only quality audit + normalized diff check (also writes inspectable CSV)
npx tsx scripts/catalogue-operations.ts audit-staging-quality --email="$OwnerEmail" --supersede-noisy-chg --csv-out="tmp-staging-audit.csv" --out="tmp-staging-audit.json"

# Dry-run preview of non-destructive staging metadata normalization (never auto-publishes or deletes)
npx tsx scripts/catalogue-operations.ts reconcile-staging --email="$OwnerEmail" --supersede-noisy-chg

# Apply non-destructive normalization (canonicalizes aliases like Rubrik Job Board -> Rubrik, Fam (FamPay) -> FamPay; holds incomplete/experienced/uncertain items; supersedes noisy chg_* items with zero substantive drift)
npx tsx scripts/catalogue-operations.ts reconcile-staging --email="$OwnerEmail" --supersede-noisy-chg --apply --reason="C02.03B.01 normalize pending staging metadata and suppress noisy diffs"
```

### 11.3 Retry Meesho & Drain Incremental ATS Continuations (`pendingEnrichmentExternalIds` / `pendingBatchExternalIds`)

```powershell
# Retry Meesho with updated 20000ms bounded timeout + transient retry/backoff
npx tsx scripts/catalogue-operations.ts run-ingestion --email="$OwnerEmail" --source-ids="src-master-ats-meesho" --max-records=25 --apply

# Continue draining deferred Greenhouse/Lever/Ashby enrichments or batches across active boards (safe continuation skips 304 and skips cls_* closure until snapshotComplete=true)
npx tsx scripts/catalogue-operations.ts run-ingestion --email="$OwnerEmail" --max-sources=10 --max-records=25 --apply
```

### 11.4 Export Side-by-Side CSV & Refreshed Fingerprinted Approval Manifest

```powershell
# Generate CSV review sheet (open in Excel/VS Code) AND refreshed fingerprinted approval manifest (all approved=false)
npx tsx scripts/catalogue-operations.ts review-candidates --email="$OwnerEmail" --out="tmp-ats-approved-manifest.json" --csv-out="tmp-ats-review.csv"
```

Review `tmp-ats-review.csv` first (`proposalKind`, `targetOpportunityId`, `canonicalOrganization`, `audienceRelevanceCategory`, `experienceRequirementStatus`, `enrichmentStatus`, `availabilityStatus`, `materialChangeSummary`, `blockingReasons`, `officialEvidenceLinks`):
- **`chg_*` (`material_change_requires_review`)**: Approving updates `targetOpportunityId` in-place cleanly without creating duplicates (and requires keeping the manifest's `expectedEvidenceFingerprint` unchanged plus explicit `verificationNotes`).
- **Held items (`incomplete_title_summary_only`, `experience_unknown`, `geographic_eligibility_uncertain`, `experienced_only`)**: Keep `"approved": false` (or reject in Admin Moderation Console).

### 11.5 Publish Explicitly Approved Candidates & Verify Live Catalogue Parity

```powershell
# Dry-run check of edited manifest
npx tsx scripts/catalogue-operations.ts publish-approved --email="$OwnerEmail" --manifest="tmp-ats-approved-manifest.json" --approve-publish

# Apply publication/update (BOM-safe even if edited in Windows PowerShell 5.1 / Notepad)
npx tsx scripts/catalogue-operations.ts publish-approved --email="$OwnerEmail" --manifest="tmp-ats-approved-manifest.json" --approve-publish --apply --reason="Owner reviewed C02.03B.01 CSV and approved verified ATS listings"

# Verify zero public projection anomalies & confirm inventory
npx tsx scripts/catalogue-operations.ts audit-projections --email="$OwnerEmail"
npx tsx scripts/catalogue-operations.ts verify-public-catalogue --email="$OwnerEmail"
npx tsx scripts/catalogue-operations.ts inventory --email="$OwnerEmail"
```

---

## Known Boundaries & Limitations

1. **Catalogue Query Scalability**: The current catalogue query layer uses a **5,000-record bounded scan** (`MAX_PUBLIC_CATALOGUE_SCAN_DOCS = 5000`) as a temporary safeguard against unbounded Firestore reads while preserving full-set filtering across the active catalogue. Before scaling EligibleIQ substantially beyond a few thousand active listings, migrate public catalogue filtering and sorting to dedicated Firestore composite-indexed server-side pagination / search indexing.
2. **NSP Specification PDF Response Cap (Deferred to C02.03D)**: External evidence revalidation enforces a strict 32 KB bounded response cap when inspecting PDF headers/bodies. Larger official government PDFs (such as the Ishan Uday Special Scholarship Scheme specification PDF) remain honestly unresolved rather than raising or removing global response caps; dedicated streamed PDF parsing and official government document verification are scheduled for C02.03D.

---

## Step 12 — Cross-Platform Development, Resource-Safe Verification & Windows Browser Checklist (C02.03B.03)

All `package.json` scripts (`dev`, `build`, `start`, `lint`, `typecheck`) invoke `scripts/run-with-env.mjs` so Windows PowerShell, `cmd.exe`, Linux, macOS, Bun, GitHub Actions, and Vercel execute identically without Unix-only `VAR=val` prefixes or hardcoded `/tmp/` paths.

### 12.1 Windows PowerShell Development & Heap Override

```powershell
# Default bounded heap (1664 MB) — safe for 4 GB containers and local Windows
bun run dev

# Optional custom dev heap on higher-RAM Windows workstations
$env:ELIGIBLEIQ_DEV_HEAP_MB = "3072"
bun run dev
```

### 12.2 Sequential Resource-Safe Verification Order

On memory-constrained hosts (4 GB RAM, 0 swap), ensure `next dev` is stopped before building or running the full isolated suite:

```powershell
bun run check:boundaries
bun run typecheck
bun run lint
bun run test
bun run build
node scripts/production-smoke.mjs
```

### 12.3 Windows Local Browser Verification Checklist (`NOT RUN` in headless container)

1. Start `bun run dev` locally with valid `NEXT_PUBLIC_FIREBASE_*` and server environment variables configured.
2. Open `http://localhost:3000` in Chrome/Edge and confirm guest discovery renders public verified opportunities with zero console errors or hydration warnings.
3. Verify auth states:
   - With `NEXT_PUBLIC_FIREBASE_API_KEY` unset, confirm SSR/page load never crashes with `auth/invalid-api-key`, `authReady` finishes loading, and clicking Google Sign-In or Password Reset surfaces a clear configuration error rather than failing silently.
   - With valid Firebase config, test Google Sign-In, Passwordless Email OTP, account switching, and Sign Out; verify private tracker/workspace state clears immediately on sign-out.
4. Open `/programs`, filter by `Qualification pathways` and `Dormant / Verify status`, and inspect `/programs/tcs-ion-nqt` and `/programs/iusstf-khorana-bose` for accurate domain notices.
5. Sign in as Super Admin (`sharshitsingh007@gmail.com`) and verify `/admin` Overview, Moderation Queue, Analytics (`CatalogueIntelligencePanel`), and Source Ingestion panels render cleanly.

---

## Step 13 - Employer Discovery Validation & Bounded Live Probes (C02.03C.01)

`verify-discovered-sources` is strictly read-only against Firestore (it executes **zero Firestore writes**, even if `--apply` is passed) and validates `data/employer-ats-discovery-c02-03c-01.json` offline by default.

```powershell
$OwnerEmail = "sharshitsingh007@gmail.com"

# 1. Offline schema, deduplication, and provider classification audit (zero HTTP calls, zero Firestore writes)
npx tsx scripts/catalogue-operations.ts verify-discovered-sources --email="$OwnerEmail" --out="tmp-discovery-offline.json" --csv-out="tmp-discovery-offline.csv"

# 2. Filter strictly to unsupported providers or unresolved career portals (offline)
npx tsx scripts/catalogue-operations.ts verify-discovered-sources --email="$OwnerEmail" --only-unsupported --csv-out="tmp-unsupported-portals.csv"
npx tsx scripts/catalogue-operations.ts verify-discovered-sources --email="$OwnerEmail" --only-unresolved --csv-out="tmp-unresolved-portals.csv"

# 3. Opt-in bounded read-only live probe of India-relevant Greenhouse leads with checkpoint resumption
npx tsx scripts/catalogue-operations.ts verify-discovered-sources --email="$OwnerEmail" --verify-live --provider=greenhouse --only-india-relevant --batch-size=10 --max-requests=20 --checkpoint="tmp-discovery-checkpoint.json" --resume --out="tmp-discovery-live-greenhouse.json" --csv-out="tmp-discovery-live-greenhouse.csv"
```

