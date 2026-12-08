# MaukaLoop — AI Opportunity Extraction, India-Specific Normalization & Deduplication Architecture (Prompt 22)

> **Document Version:** `22.1.0`  
> **Target Environment:** MaukaLoop Unified Ingestion & Verification Engine (`lib/ingestion/*`, `/api/v1/admin/ingestion`, Supabase PostgreSQL Migration `0013_extraction_intelligence_and_entity_resolution.sql`)  
> **Safety Note:** All examples in this guide use synthetic demonstration records. No real user credentials, personal data, or secret keys are included.

---

## 1. End-to-End Extraction Architecture

MaukaLoop operates a single, unified extraction and normalization pipeline (`executeUnifiedOpportunityExtraction` in `lib/ingestion/ingestion-pipeline.ts` and `lib/ingestion/normalization.ts`) that transforms raw source records discovered by Prompt 21 connectors into evidence-backed, normalized opportunity candidates:

```text
Raw Discovered Record (API / RSS / Sitemap / Permitted Page / Submission)
  │
  ▼
1. Input Envelope Construction (ExtractionInputEnvelope)
  │
  ▼
2. Content-Hash Extraction Cache Lookup (SHA-256 deterministic digest)
  │
  ▼
3. Deterministic-First Normalization & Rule Extraction (India-Specific Rules)
  │
  ▼
4. Optional Controlled Server-Side Gemini Assistant (@google/genai, gemini-3-flash-preview)
   └── Invoked ONLY when enabled AND critical fields remain missing/ambiguous
  │
  ▼
5. Field-Level Evidence & Confidence Binding (FieldExtractionEvidenceRecord)
  │
  ▼
6. Consistency & Prompt-Injection Validation (validateExtractedOpportunityConsistency)
  │
  ▼
7. 5-Stage Deduplication, 9-Signal Similarity & Recurring Cycle Separation
  │
  ▼
8. Cross-Source Entity Resolution & 12-Field Material Change Detection
  │
  ▼
9. Moderator Review Queue & Per-Field Override Controls (Pending Review -> Published)
```

---

## 2. Deterministic vs AI Extraction Responsibilities

| Pipeline Capability | Deterministic Rule Engine (`lib/ingestion/normalization.ts`) | Server-Side Gemini Assistant (`extractStructuredOpportunityWithGemini`) |
| :--- | :--- | :--- |
| **URL Canonicalization** | Primary owner (`canonicalizeUrl`) — strips tracking query parameters (`utm_*`, `fbclid`, `gclid`), enforces HTTPS, normalizes hostnames | Never allowed to invent or rewrite URLs |
| **Indian Academic Terminology** | Primary owner (`normalizeIndianAcademicTerminology`) — maps `B.Tech`/`B.E.`, `CSE`, `ECE`, `BCA`, `MCA`, `M.Tech`, `PhD`, etc. | Provides raw text spans only when unstructured |
| **CGPA & Percentage Rules** | Primary owner (`extractStructuredEligibilityRules`) — extracts `7.5/10` CGPA or `75%` without converting between CGPA and percentage | Never converts CGPA to percentage |
| **Dates & IST Deadlines** | Primary owner (`normalizeIndianDateAndDeadline`) — parses ISO, `DD/MM/YYYY`, `DD MMM YYYY`, rolling, relative, and ambiguous dates | Extracts verbatim deadline text snippet only |
| **INR Compensation & Stipends** | Primary owner (`normalizeIndianCompensationDetails`) — parses `₹`, `INR`, `LPA`, `/month`, `one-time grant`, `unpaid` | Never annualizes monthly stipends or guesses pay |
| **Unstructured Prose Extraction** | Regex & section header parser | Summarizes prose descriptions and locates missing field snippets inside `<untrusted_source_document>` |

---

## 3. Input Envelope & Structured Output Schema

Every extraction call accepts `ExtractionInputEnvelope`:
- `rawRecordId`, `sourceId`, `sourceType`, `acquisitionMethod`
- `sourceUrl`, `canonicalUrl`
- `retrievalTimestamp`, `publicationTimestamp`, `updateTimestamp`
- `title`, `content`, `structuredMetadata`
- `existingOpportunityId`, `connectorVersion`, `extractionVersion`

And produces `StructuredOpportunityExtractionOutput`:
- `identity`: `title`, `normalizedTitleKey`, `organizationName`, `normalizedOrganizationKey`, `officialSourceUrl`, `canonicalUrl`, `applicationUrl`, `externalRecordId`, `programSeriesName`, `cycleIdentifier`
- `description`: `shortSummary`, `cleanedDescription`, `keyHighlights`, `selectionProcessSummary`, `importantNotes`, `rawTextPreserved`
- `eligibility`: `StructuredEligibilityRuleSet`
- `opportunityDetails`: `taxonomy`, `compensation`, `deadline`, `openingDate`, `requiredDocuments`
- `provenance`: `rawRecordId`, `sourceId`, `extractionTimestamp`, `extractionMethod`, `modelName`, `promptVersion`, `schemaVersion`, `normalizationVersion`, `taxonomyVersion`, `contentHash`, `cacheHit`, `durationMs`, `fieldEvidence`, `validationIssues`, `fieldsRequiringReview`

---

## 4. Field-Level Evidence & Confidence Model

Each major extracted field (`title`, `organization`, `category`, `deadline`, `compensation`, `eligibility`, `location`, `officialApplicationUrl`) is backed by a `FieldExtractionEvidenceRecord`:

```json
{
  "fieldName": "deadline",
  "extractedValue": "2027-02-15",
  "sourceEvidenceExcerpt": "Last date to submit online applications: 15 Feb 2027 (23:59 IST)",
  "sourceUrl": "https://synthetic-institute.ac.in/fellowship-2027",
  "evidenceLocation": "deadline_section",
  "extractionMethod": "deterministic_parser",
  "confidence": "high",
  "validationStatus": "unverified",
  "reviewerOverride": null
}
```

**Hard Invariant:** If a field is proposed with `confidence: 'high'` but has an empty `sourceEvidenceExcerpt`, `buildFieldLevelExtractionEvidence()` automatically downgrades its confidence to `'medium'` and sets `validationStatus: 'needs_review'`.

---

## 5. India-Specific Academic Terminology Normalization

`normalizeIndianAcademicTerminology()` maps Indian higher-education degrees and branches into canonical labels while preserving the raw wording:
- **Degrees:** `B.Tech / B.E.`, `M.Tech / M.E.`, `BCA`, `MCA`, `B.Sc`, `M.Sc`, `B.Com`, `M.Com`, `B.A.`, `M.A.`, `BBA`, `MBA / PGDM`, `LLB / Integrated Law`, `MBBS / Medical`, `B.Des / M.Des`, `B.Arch`, `Diploma / Polytechnic`, `ITI / Vocational`, `PhD / Doctoral`, `Integrated Dual Degree (B.Tech + M.Tech / BS-MS)`
- **Branches:** `Computer Science & Engineering (CSE)`, `Information Technology (IT)`, `Data Science & AI`, `Electronics & Communication Engineering (ECE)`, `Electrical & Electronics Engineering (EE/EEE)`, `Mechanical Engineering (ME)`, `Civil Engineering (CE)`, `Chemical Engineering`, `Aerospace Engineering`, `Biotechnology & Biosciences`, `Mathematics & Computing`
- **No False Equivalency Rule:** When a source explicitly states `"B.Tech CSE only"`, the normalizer does **not** automatically add `BCA` or `B.Sc IT` unless the source states `"or equivalent computer science degree"`.

---

## 6. Eligibility Rule Schema

`extractStructuredEligibilityRules()` extracts:
- `graduationYearMin`, `graduationYearMax`, `explicitBatches` (e.g., `[2026, 2027]`)
- `minimumCgpa` (`value`, `scale: 10 | 4`, `rawText`)
- `minimumPercentage` (`value`, `rawText`)
- `cgpaToPercentageConversionExplicitlyStated: false` (never converts CGPA to percentage or percentage to CGPA)
- `backlogPolicy`: `'no_active_backlogs' | 'backlogs_permitted' | 'unspecified'`
- `enrollmentRequirement`: `'currently_enrolled' | 'already_graduated' | 'enrolled_or_recent_graduate' | 'unspecified'`
- `citizenshipOrResidency`, `genderCriteria`, `ageMin`, `ageMax`
- `conditions`: structured list of `{ criterion, requirementType: 'mandatory' | 'preferred', logicalOperator: 'AND' | 'OR', isAmbiguous }`

---

## 7. Date, Deadline & Timezone Normalization Rules

`normalizeIndianDateAndDeadline()` enforces:
- **Supported Formats:** ISO-8601 (`2027-02-15`), `DD/MM/YYYY` (`15/02/2027`), `DD-MM-YYYY` (`15-02-2027`), `DD MMM YYYY` (`15 Feb 2027`), `DD Month YYYY` (`15 February 2027`).
- **Ambiguous Numeric Dates:** If both day and month are `<= 12` (e.g., `04/05/2027`), it parses under Indian `DD/MM/YYYY` convention (`2027-05-04`) **and** sets `isAmbiguousFormat: true` + `requiresManualReview: true`.
- **Incomplete Dates Without Year:** `"15 March"` sets `isoDate: null`, `isIncompleteDate: true`, `requiresManualReview: true` (never guesses the year).
- **Relative Deadlines:** `"Closes in 7 days"` computes an estimated date relative to `referenceDateIso` and sets `isRelativeEstimate: true` + `requiresManualReview: true`.
- **Timezone Policy:** Defaults to `Asia/Kolkata (IST, UTC+05:30)` (`23:59:59+05:30` for date-only Indian deadlines) while preserving explicit `UTC`/`GMT` timestamps when present.

---

## 8. Compensation & Stipend Normalization Rules

`normalizeIndianCompensationDetails()` parses:
- Monthly stipends (`₹25,000/month`, `Rs. 15,000 - 25,000 per month`) -> `period: 'monthly'`
- Annual CTC (`₹12 LPA`, `8-12 LPA`) -> `period: 'annual'` (`1,200,000 INR`)
- One-time research grants (`₹50,000 one-time grant`) -> `period: 'one_time_grant'`
- Unpaid (`Unpaid`) vs Unknown (`Competitive` / `As per norms` / empty) -> **never** marks unknown compensation as paid or unpaid, and **never** annualizes a monthly stipend into an annual salary.

---

## 9. Category, Discipline & Tag Taxonomy

`classifyOpportunityWithTaxonomy()` maps opportunities into controlled categories (`Internships`, `Workshops`, `Competitions`, `Fellowships`, `Research`, `Scholarships`, `Hackathons`, `Full-Time Roles`, `Grants & Funding`, `Conferences`, `Bootcamps`, `Open Source Programs`), 11 secondary disciplines, and 12 controlled tags. Unapproved free-form AI category labels are rejected and flagged in `rejectedUnapprovedTags`. It also strictly distinguishes `Remote` from `Unspecified` location.

---

## 10. Multi-Stage Deduplication Algorithm (5 Stages + 6 Outcomes)

`evaluateMultiStageDeduplicationAndCycles()` executes:
1. **Stage 1:** Exact URL match (`stage_1_exact_url`)
2. **Stage 2:** Canonical URL match (`stage_2_canonical_url`)
3. **Stage 3:** Source ID + External Provider Record ID match (`stage_3_provider_record_id`)
4. **Stage 4:** Normalized Title + Normalized Organization match (`stage_4_normalized_title_and_org`)
5. **Stage 5:** Weighted 9-Signal Similarity (`stage_5_similarity_score`)

Outcomes:
- `unique_new_opportunity`
- `exact_unchanged_duplicate`
- `same_source_material_change`
- `duplicate_conflict_review`
- `recurring_new_cycle`
- `potential_cross_source_duplicate`

---

## 11. Similarity Scoring & Thresholds (9 Signals)

`computeWeighted9SignalSimilarity()` computes a 0–100 score from:
- Token similarity (`10 pts`)
- Normalized title similarity (`20 pts`)
- Normalized organization similarity (`20 pts`)
- Category agreement (`8 pts`)
- Location agreement (`6 pts`)
- Education-stage overlap (`8 pts`)
- Application URL similarity (`12 pts`)
- Deadline proximity (`8 pts`)
- Program / cycle identity (`8 pts`)

**Anti-False-Merge Safeguard:** If `organizationSimilarity < 0.5` and `applicationUrlSimilarity < 0.9`, the total score is capped at `30/100` so generic titles like `"Software Engineering Intern"` at two different companies are never merged.

---

## 12. Cross-Source Entity Resolution Rules

`resolveCrossSourceOpportunityEntity()` links observations of the same opportunity across official portals (`trustRank = 100`), university noticeboards (`trustRank = 80`), official RSS feeds (`trustRank = 70`), and third-party aggregators (`trustRank = 40`). It always selects the highest-authority official source as canonical, preserves all linked source provenance records in `public.opportunity_cross_source_links`, and routes any deadline/compensation/URL discrepancies to moderator review.

---

## 13. Recurring Opportunity Cycle Separation Rules

When an incoming listing matches an existing opportunity's organization and base program title (`>= 65%` similarity) but carries a different explicit cycle year (e.g., `Smart India Hackathon 2026` vs `Smart India Hackathon 2027`), `evaluateMultiStageDeduplicationAndCycles()` returns `outcome: 'recurring_new_cycle'` so the new cycle is created as a distinct opportunity record linked via `recurringSeriesSlug` without overwriting historical or active cycle data or user application history.

---

## 14. Material Change Detection & Reprocessing Rules

`detectComprehensive12FieldMaterialChanges()` compares all 12 material fields:
1. Title, 2. Organization, 3. Description, 4. Eligibility, 5. Academic requirements, 6. Compensation, 7. Deadline, 8. Start date, 9. Application URL, 10. Required documents, 11. Location, 12. Work mode.

`applySafeReprocessingWithFieldProtection()` ensures that re-running extraction on an opportunity with moderator-verified fields never overwrites verified values with low-confidence AI outputs.

---

## 15. Moderator Review & Override Workflow

In `/components/SourceGovernancePanel.tsx` (**Discovery Review Queue**) and `POST /api/v1/admin/ingestion` (`action: 'override_extracted_field'`), moderators can inspect each field's extracted value, source evidence excerpt, confidence badge, and 9-signal similarity breakdown, and click **Accept Field** or **Flag / Reject** (or provide an edited value) with full audit provenance (`reviewerOverride`).

---

## 16. Prompt-Injection Defense & Malformed Output Handling

- All raw source text passed to Gemini is sanitized and enclosed in `<untrusted_source_document>` delimiters with explicit system instructions to ignore embedded commands (`Ignore previous instructions...`, `<script>`, `javascript:`).
- `validateExtractedOpportunityConsistency()` scans extracted fields for prompt-injection residue, HTML/script tags, `javascript:`/`data:` URLs, and logical date inversions (`deadline < publicationDate`, `startDate < deadline`).
- If Gemini returns malformed JSON or fails validation, `extractStructuredOpportunityWithGemini()` catches the error and falls back cleanly to deterministic parsing.

---

## 17. Cost, Rate-Limit, Caching & Fallback Controls

- **Content-Hash Extraction Cache:** `executeUnifiedOpportunityExtraction()` computes a SHA-256 content hash and caches structured outputs in `globalExtractionCache` (and `public.source_extraction_cache` in PostgreSQL). Re-extracting an unchanged record returns `cacheHit: true` in `< 1ms` with zero AI token spend.
- **Deterministic-First Execution:** Gemini is skipped whenever `enableGeminiAssist` is false or when structured metadata already supplies core fields.

---

## 18. Versioning & Schema Evolution Strategy

Every provenance record and cached extraction stores:
- `extraction_model_version`: `'gemini-3-flash-preview'`
- `extraction_prompt_version`: `'prompt22-v2.1.0'`
- `normalization_version`: `'22.1.0'`
- `taxonomy_version`: `'22.1.0'`

---

## 19. Troubleshooting Common Extraction & Deduplication Issues

| Symptom | Root Cause | Resolution |
| :--- | :--- | :--- |
| Field marked `needs_review` despite `proposedConfidence: 'high'` | `sourceEvidenceExcerpt` was empty | Ensure the connector or parser captures the verbatim text snippet from the source document |
| Numeric date `04/05/2027` routed to review | Both day and month are `<= 12` (`isAmbiguousFormat: true`) | Confirm the date format in the Discovery Review Queue override input |
| Two internships with identical title not flagged as duplicate | Different organizations and different application URLs | Expected behavior (anti-false-merge cap at `30/100`) |
