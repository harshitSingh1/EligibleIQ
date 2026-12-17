# C02.03C.02A.02: Automated Evidence-Based Verification

## 1. Overview & Security Architecture

EligibleIQ / MaukaLoop separates **quality heuristics** (`qualityReport.overallScore`) from **evidence-backed verification readiness** (`PersistedVerificationAssessment.readiness`) while preserving strict human-in-the-loop publication governance:

1. **Pure Deterministic Core (`lib/ingestion/evidence-verification.ts`)**:
   - Zero network, database, or environment side effects.
   - Evaluates **10 ordered criteria**: `identity`, `source`, `application_url`, `availability`, `deadline`, `eligibility`, `summary`, `compensation`, `duplicate`, and `metadata`.
   - Produces **6 explicit criterion outcomes**: `passed`, `failed`, `conflict`, `not_applicable`, `unavailable`, and `unknown`.
   - Distinguishes stored capture timestamps (`evidenceCapturedAt`) from fresh exact-vacancy live verification timestamps (`verifiedAt`).
   - Enforces category-specific optional criterion policies (`getCategoryMetadataPolicy`), bounded excerpts (`buildBoundedExcerpt`), material eligibility drift audits (`auditMaterialEligibilityProposal`), and staleness checks (`evaluateAssessmentFreshness`).

2. **Trusted Server Adapter (`lib/ingestion/evidence-assessment-service.ts`)**:
   - Assembles `VerificationInput` exclusively on the server from `/ingestionStagingItems`, `/ingestionRawRecords`, `/opportunities`, and `/sources` (`getFirebaseAdminFirestore`).
   - Never trusts client-provided evidence findings, observations, or readiness labels.
   - **Offline by default** (`verifyLive: false`): zero outbound network requests; produces `captured_only` / `needs_evidence` or `blocked` depending on provenance and source approval.
   - **Authorized live verification** (`verifyLive: true` and `authorizeLiveVerification: true` plus RBAC `verify_source_url`):
     - Validates approved source permissions, allowed domains, SSRF, DNS pinning, redirect safety, and robots.txt rules.
     - Reuses `revalidateSingleOpportunityEvidence` (`lib/catalogue/evidence-revalidation.ts`) with shared `atsBoardCache` so Greenhouse, Lever, and Ashby boards fetch **at most once per board per batch**.
     - Enforces batch size `<= 25`, concurrency `<= 2`, and a bounded HTTP budget (`<= 50`, default `30`).
     - HTTP 200 alone never proves availability; timeouts, HTTP 429s, 5xx errors, and network failures resolve cleanly to `unavailable` or `unknown` and never establish closure.

## 2. Extraction, Normalization & Category Integrity Fixes

- **Deadlines (`lib/ingestion/normalization.ts`)**: Explicit `"Unspecified"` / `"Deadline unspecified"` values are never turned into `"Rolling"` or fabricated IST dates.
- **Compensation (`lib/ingestion/normalization.ts`, `ats-eligibility-and-relevance.ts`)**: Omitted or undisclosed compensation resolves to `'Not disclosed'` instead of `'Unpaid / Academic'`.
- **Preferred vs Mandatory Eligibility (`normalization.ts`, `ats-eligibility-and-relevance.ts`, `evidence-verification.ts`)**: Generic `"Bachelor's degree"` and preferred/desirable clauses (e.g. Meesho *Trainee Recruitment Coordinator* mentioning preferred B.Tech/MBA) never fabricate mandatory `B.Tech / B.E.` restrictions, and material change proposals adding unsupported restrictions are flagged as blocking conflicts.
- **Experience Extraction (`normalization.ts`, `ingestion-service.ts`)**: Omitted experience leaves `maxExperienceMonths: null` and `experienceRequirementStatus: 'unknown'`; explicit no-experience expressions yield `0` / `explicitly_stated`.
- **Recurring Programs & Non-Employment Tracks**: Portal existence alone never confirms an open cycle for *Open source*, *Student programs*, *Scholarships*, *Fellowships*, or *Exam-based recruitment*; *Virtual experiences* are marked as structured skill simulations (`optionalCriteria: ['compensation', 'deadline']`).

## 3. Private Persistence & Versioning

Assessments are persisted strictly in private admin collections without modifying `/opportunities` or `/publicOpportunities`:

- **Latest assessment**: `/evidenceVerificationAssessments/{targetKind}__{targetId}`
- **Immutable history**: `/evidenceVerificationAssessments/{targetKind}__{targetId}/revisions/v{N}`

Only single-document `getAll` lookups and single-field bounded queries with in-memory sorting are used, requiring **no new Firestore composite indexes** for basic operation.

### Recommended (UNDEPLOYED) `firestore.rules` & `firestore.indexes.json` Additions

These files were intentionally left **untouched and undeployed** per operational boundaries. When deploying governance updates later:

1. **Recommended `firestore.rules` rule**:
   ```
   match /evidenceVerificationAssessments/{assessmentId} {
     allow read, write: if false;
     match /revisions/{revisionId} {
       allow read, write: if false;
     }
   }
   ```
   (Server Admin SDK writes only; zero direct browser reads or writes.)

2. **Recommended `firestore.indexes.json` optional index** (if adding server-ordered queries later):
   - Collection `evidenceVerificationAssessments`: `(targetKind ASC, readiness ASC, assessedAt DESC)`.

## 4. Admin APIs, CLI & Unified Moderation UI

- **`GET /api/v1/admin/moderation?include=inbox`**: Hydrates `evidenceAssessmentByStagingId` (persisted docs or offline server-computed fallback), `verificationSummary`, supports `?verificationReadiness=...`, and includes evidence columns in CSV/JSON candidate review exports.
- **`POST /api/v1/admin/moderation` & `POST /api/v1/admin/ingestion`**: Supports `action: 'assess_evidence_verification'` with RBAC checks (`approve_reject_opportunity` + `verify_source_url` for live mode), optimistic concurrency checks (`409 CONFLICT`), and explicit rejection (`400`) of client-injected payloads.
- **PowerShell CLI (`scripts/catalogue-operations.ts`)**:
  ```powershell
  bun run scripts/catalogue-operations.ts assess-evidence --scope=pending --batch-size=15 --out=reports/evidence.json --csv-out=reports/evidence.csv
  # Authorized live check & persist:
  bun run scripts/catalogue-operations.ts assess-evidence --scope=pending --verify-live --apply --batch-size=15 --max-requests=25
  ```
- **Unified Moderation UI**:
  - `AdminUnifiedStagingPanel.tsx`: Server readiness filter, readiness/freshness summary counts, `"Assess visible offline"`, and optimistic-lock `assessEvidence`.
  - `AdminSourceStagingQueue.tsx` & `AdminModerationEntityInspectors.tsx`: 10-point audit card displayed separately from quality score with `Assess offline` / `Verify live source` buttons; manual `verificationStatus`, `verificationMethod`, and `verificationNotes` fields always remain blank until explicitly filled by a human moderator.

## 5. Preserved Boundaries & Verification Scope

- Live Firestore databases, `firestore.rules`, `firestore.indexes.json`, `.env*`, and SQL migrations were **not modified or deployed**.
- Live backlog runs, source activations, approvals, and publications were **not executed**.
- Verified with zero paid external AI APIs, deterministic offline checks, and targeted mock Firestore/fetcher HTTP tests.
