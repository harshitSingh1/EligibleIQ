# C02.03C.01 - Large-Scale Official Employer Source Discovery, Registry Expansion and Automated Source Intelligence

## 1. Executive Summary

Phase C02.03C.01 expands MaukaLoop's employer source discovery architecture cleanly and safely on top of the existing Master Official Source Library (`lib/ingestion/master-source-library.ts`), Firestore `/sources` governance schema, SSRF-hardened external transport (`secureExternalFetch`), and owner-operated CLI (`scripts/catalogue-operations.ts`).

It adds structured, honestly classified official employer leads across 7 early-career employer segments, eliminates TypeScript/JSON manifest duplication, enforces truthful unverified state guarantees, refines 6-tier India geographic eligibility and experience-based non-overinclusion, raises Firestore source scan limits for multi-hundred-source scaling, and provides bounded read-only verification (`verify-discovered-sources`) plus a paginated, inspectable Admin Sources view.

---

## 2. Discovery Manifest & Registry Architecture

- **Single Source of Truth**: `data/employer-ats-discovery-c02-03c-01.json` holds **65** genuinely researched official employer ATS and career portal entries across **7 employer segments** (`indian_startups_and_tech`, `global_tech_and_product`, `ai_saas_and_cybersecurity`, `fintech_and_financial_services`, `consulting_analytics_and_enterprise`, `engineering_manufacturing_and_research`, `student_friendly_and_non_swe`).
- **Zero Duplication & Strict Client Safety**: `lib/ingestion/employer-ats-discovery.ts` imports `data/employer-ats-discovery-c02-03c-01.json` directly with a BOM-safe validator (`validateEmployerDiscoveryManifest`) and contains zero `node:*` imports so Admin client components stay isolated from server-only transport/filesystem modules.
- **Starter Batch Preservation**: Curated `STARTER_ATS_ACTIVATION_CANDIDATES` remains strictly capped at the 10 verified starter boards; discovered leads never enter active ingestion batches automatically.
- **Multi-Key Deduplication & Migration History**: `deduplicateDiscoveryCandidates` deduplicates across `deterministicSourceId`, candidate ID, `(provider, boardId)`, canonical endpoint URL, normalized employer aliases, and careers URLs while preserving distinct early-career/regional boards (e.g., `zyngaearlycareers` alongside `zynga`) and recording ATS migration notes when an employer switches ATS platforms.

---

## 3. Honest Provider Separation & Unverified State Invariants

1. **Supported vs Unsupported Automated ATS Providers**:
   - **Supported JSON Connectors**: `greenhouse` (17 discovered leads + 40 baseline), `lever` (3 discovered leads + 10 baseline), `ashby` (15 discovered leads + 17 baseline).
   - **Unsupported / Manual or Endpoint-Unresolved Portals**: `workday` (4), `smartrecruiters` (3), `workable` (4), `icims` (1), `sap_successfactors` (1), `oracle_recruiting` (1), `eightfold` (1), `darwinbox` (1), `zoho_recruit` (1), and homepage-only `custom_portal` (13). These are tracked honestly with `automationEligible: false`, `recommendedConnectorType: 'manual_and_org_submission'`, `discoveryLifecycleState: 'unsupported_provider' | 'discovered_endpoint_unresolved'`, and explicit `unsupportedProviderReason` explanations.
2. **No Fabricated Counts or Dates**: `createAtsBoardCandidate` omits `liveVerifiedSnapshot`, leaves `lastSuccessfulApiVerificationAt: null`, sets `verificationOutcome: 'not_run'`, and never stamps `'2026-12-15'` or fake `0` vacancy counts on unverified entries.
3. **Zero Implicit Approvals**: Every newly discovered lead defaults to `permissionStatus: 'prohibited_or_unverified'`, `ownerApproved: false`, and `starterActivationRecommended: false`, entering Firestore `/sources` only in `Draft` or `Pending Verification`.

---

## 4. Granular India Geography, Early-Career Filtering & Verification Tooling

- **6-Tier India Geographic Classification** (`lib/ingestion/ats-eligibility-and-relevance.ts`): Classifies postings into `india_based`, `remote_india`, `global_remote_india_eligible`, `international_india_eligible`, `geographic_eligibility_unknown`, and `not_india_relevant`. Bare `"Remote"` remains excluded (`geographic_eligibility_unknown`) until India eligibility is explicitly verified.
- **Seniority / Experience Guard**: Titles such as `Associate`, `Graduate`, or `Junior` are rejected from student/fresher staging whenever required minimum experience is 18+ months.
- **Server-Only Bounded Verifier** (`lib/ingestion/employer-discovery-verifier.ts`):
  - Uses `secureExternalFetch` exclusively (no raw `fetch`).
  - Defaults to offline validation (`verifyLive: false`, zero HTTP calls, zero Firestore writes).
  - Live opt-in (`--verify-live`) caps `batchSize <= 25` and `concurrency <= 2`, honors `Retry-After` headers and exponential backoff + jitter on transient `429`/`5xx`, halts cleanly on repeated `403`/`429` blocks, never retries permanently prohibited or `401`/`403` entries, rejects HTTP `200` HTML responses returned for JSON endpoints (`failed_html_unexpected`), distinguishes valid empty boards (`passed_empty_board`), and supports JSON checkpoints + CSV exports.
- **Registry Scaling**: Raised `listSourcesFromFirestore` ceiling to `2000` (`lib/ingestion/durable-firestore-store.ts`), `/api/v1/admin/sources?mode=durable` query limit to `1000`, and governance duplicate-check limits to `2000`.
