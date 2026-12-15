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

## Step 5 — Bulk Import Researched Verified Opportunity Dataset (JSON / JSONL)

The first live-verified Indian opportunity dataset prepared in C02.03A is located at:

- `data/verified-opportunity-candidates-c02-03a.json` (29 live-verified Indian opportunities: 7 Greenhouse job-detail postings, 6 Lever postings, and 16 live-open Government of India National Scholarship Portal 2026–27 schemes closing `2026-12-31`).

### 5A. Validate & Dry-Run Import (Zero Firestore Writes)

```powershell
npx tsx scripts/catalogue-operations.ts import-candidates --email="$OwnerEmail" --file="data/verified-opportunity-candidates-c02-03a.json"
```

### 5B. Stage Validated Candidates into `pending_review` (Never Auto-Publishes)

```powershell
npx tsx scripts/catalogue-operations.ts import-candidates --email="$OwnerEmail" --file="data/verified-opportunity-candidates-c02-03a.json" --apply
```

---

## Step 6 — Generate Structured Bulk Review Report & Approval Manifest

Export the pending review report and approval manifest template (every entry defaults to `"approved": false`):

```powershell
npx tsx scripts/catalogue-operations.ts review-candidates --email="$OwnerEmail" --out="tmp-review-report.json"
```

Open `tmp-review-report.json`, inspect every record's `officialUrl`, `deadline`, `deadlineExactAt`, `compensation`, `experienceRequirementStatus`, `unknownEligibilityFields`, and `warnings`, then save the `approvalManifestTemplate` object (for example as `tmp-approved-manifest.json`) and flip `"approved": true` **only** on the specific items you approve for student visibility.

---

## Step 7 — Publish Explicitly Approved Opportunities

### Option A — Using Your Reviewed Approval Manifest (Recommended)

```powershell
# Dry-run preview first
npx tsx scripts/catalogue-operations.ts publish-approved --email="$OwnerEmail" --manifest="tmp-approved-manifest.json" --approve-publish

# Apply publication (updates canonical opportunities, syncs publicOpportunities projection, writes adminAuditLogs)
npx tsx scripts/catalogue-operations.ts publish-approved --email="$OwnerEmail" --manifest="tmp-approved-manifest.json" --approve-publish --apply --reason="Owner reviewed and approved verified C02.03A batch"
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
- Zero unverified or expired leaks exist in the public projection.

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

## Known Scalability Boundary

The current catalogue query layer uses a **5,000-record bounded scan** (`MAX_PUBLIC_CATALOGUE_SCAN_DOCS = 5000`) as a temporary safeguard against unbounded Firestore reads while preserving full-set filtering across the active catalogue. Before scaling EligibleIQ substantially beyond a few thousand active listings, migrate public catalogue filtering and sorting to dedicated Firestore composite-indexed server-side pagination / search indexing.
