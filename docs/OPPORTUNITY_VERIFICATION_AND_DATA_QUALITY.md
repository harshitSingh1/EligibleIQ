# MaukaLoop — Opportunity Verification & Data Quality Engine (`Prompt 23`)

## 1. Architecture Overview & Reuse Boundaries

MaukaLoop's Opportunity Verification & Data Quality Engine upgrades the existing ingestion, normalization, deduplication, freshness worker, and moderation stack without introducing competing verification engines, duplicate freshness tables, or separate moderation workflows:

- **Reused Ingestion & SSRF Foundations (`Prompt 21`)**:
  - `lib/ingestion/connectors/ssrf-and-robots-guard.ts` (`validateSafeIngestionUrl`, `detectProtectedOrPaywalledHtml`)
  - `lib/ingestion/source-registry.ts` (`detectSuspiciousSourceRedirect`, `OpportunitySourceRegistryManager`)
  - `lib/ingestion/ingestion-pipeline.ts` (`UnifiedIngestionPipelineEngine`)
- **Reused Extraction, Normalization, Deduplication & Change Detection (`Prompt 22`)**:
  - `lib/ingestion/normalization.ts` (`canonicalizeUrl`, `normalizeIndianDateAndDeadline`)
  - `lib/ingestion/change-detection.ts` (`detectComprehensive12FieldMaterialChanges` extended to 13 monitored fields including `opportunityStatus`)
- **Upgraded Verification & Quality Engine (`Prompt 23`)**:
  - `lib/ingestion/verification-engine.ts` (`verifyOfficialOpportunityUrl`, `verifyOpportunityDeadlineIntelligence`, `computeProximityVerificationSchedule`, `evaluateOpportunityDataQualityScore`, `evaluatePublicationGates`, `computeStudentTrustIndicators`)
  - `lib/backend/workers/freshness-worker.ts` (configurable proximity-based verification schedules)
  - `supabase/migrations/0014_verification_and_data_quality_engine.sql` (sequential PostgreSQL migration with forced RLS)

---

## 2. Official Link & Source Verification (`verifyOfficialOpportunityUrl`)

Every candidate opportunity and registered source URL undergoes controlled server-side verification:

1. **Syntax, Protocol & SSRF Guard**:
   - Allows only `http:` and `https:`.
   - Rejects localhost, loopback (`127.0.0.0/8`, `::1`), RFC1918 private networks (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`), link-local/cloud metadata (`169.254.169.254`, `metadata.google.internal`), numeric/hex/octal IPs, `.local`/`.internal` hostnames, and embedded URL credentials.
2. **Hop-by-Hop Redirect & Resolved IP Inspection**:
   - Validates **every redirect hop** and **every resolved IP address** (`validateResolvedIpAddress`) up to `maxRedirects = 5`.
   - Blocks any redirect chain that hops to an internal IP, URL shortener (`bit.ly`, `tinyurl.com`, `t.co`), or unregistered cross-domain host.
3. **Timeouts, Response Limits, Rate Budgets & Caching**:
   - Enforces a 6,000 ms timeout budget, 256 KB response size cap, per-domain rate budget (20 checks/min), and a 15-minute configurable verification cache (`clearLinkVerificationCache`).
4. **8 Link Classifications**:
   - `valid`
   - `redirected`
   - `temporarily_unavailable` (HTTP 429, 5xx, timeout, DNS transient failure — **never** marks an opportunity closed)
   - `not_found` (HTTP 404, 410)
   - `access_restricted` (HTTP 401, 403, login wall, CAPTCHA, or paywall — respected without bypassing)
   - `invalid_url`
   - `suspicious_destination` (SSRF target, parked domain, phishing/WhatsApp fee pattern, or domain mismatch)
   - `unknown`

---

## 3. Deadline Verification & Intelligence (`verifyOpportunityDeadlineIntelligence`)

Distinguishes **9 canonical deadline states**:
1. `confirmed_deadline` (moderator-confirmed date)
2. `date_only_deadline` (explicit calendar date interpreted as `23:59:59` in source timezone)
3. `exact_timestamp_deadline` (explicit date + time such as `17:00 IST` or `23:59 UTC`)
4. `rolling_applications` (preserved as rolling; never converted into a synthetic fixed date)
5. `no_deadline_published` (official notice has no closing date; allowed to publish when verified)
6. `tentative_or_estimated` (relative phrases like `"in 5 days"` or missing year — never treated as confirmed)
7. `conflicting_deadline` (`deadline < openingDate`, `deadline < publicationDate`, or conflicting dates across authoritative sources)
8. `expired_deadline` (deadline precedes reference date)
9. `awaiting_verification` (newly changed deadline or AI-extracted deadline lacking supporting evidence)

**Timezone & AI Guardrails**:
- Uses `Asia/Kolkata` (`IST`) for Indian sources unless another timezone (`UTC`, `GMT`, `EST`, `PST`, etc.) is explicitly stated in the notice.
- A deadline proposed by Gemini (`gemini_ai_assisted`) without a supporting source excerpt is **never** treated as verified (`geminiExtractedWithoutEvidence = true`) and blocks publication until a human moderator confirms it.

---

## 4. Freshness Monitoring & Scheduled Verification (`computeProximityVerificationSchedule`)

Verification intervals are configurable via `VerificationSchedulePolicy` (`DEFAULT_VERIFICATION_SCHEDULE_POLICY`) based on deadline proximity and lifecycle status:
- **Closing within 72 hours**: every `6` hours
- **Closing within 7 days**: every `12` hours
- **Closing within 30 days**: every `48` hours
- **Distant deadline (>30 days) or Rolling**: every `168` hours (7 days)
- **Expired or Archived**: every `720` hours (30 days)

**Single-Failure Protection**:
- A single timeout or HTTP 5xx error increments `consecutiveFailures` and schedules an exponential retry backoff (`2^n` hours) while keeping the published opportunity live. Only confirmed closure announcements or verified expiry transition a listing to expired/closed.

**Required External Cron Configuration**:
- Background workers do not assume an always-on in-process daemon in serverless deployments. Trigger `POST /api/v1/admin/workers` with header `x-cron-worker-secret: $CRON_WORKER_SECRET` from Google Cloud Scheduler or GitHub Actions Cron on a 6-hour cadence.

---

## 5. Explainable 11-Dimension Data Quality Score (`evaluateOpportunityDataQualityScore`)

Evaluates opportunities on a **0–100 scale** across 11 dimensions:
1. `official_source_authority` (15 pts)
2. `source_permission_and_verification` (10 pts)
3. `url_validity` (10 pts)
4. `title_and_organization_completeness` (10 pts)
5. `description_quality` (8 pts)
6. `eligibility_evidence` (10 pts)
7. `deadline_evidence` (10 pts)
8. `application_url_validity` (10 pts)
9. `provenance_completeness` (7 pts)
10. `freshness` (5 pts)
11. `unresolved_material_conflicts` (5 pts)

Returns `overallScore`, `qualityBand` (`High Quality` ≥ 80, `Acceptable` ≥ 60, `Low Quality — Needs Review` < 60, `Blocked`), `dimensionScores`, `missingInformation`, `warnings`, and `blockingIssues`.

---

## 6. Publication Gates & Student-Facing Trust Indicators

### Publication Gates (`evaluatePublicationGates`)
An opportunity can only transition to `Published` when:
1. Source permission and verification requirements are satisfied.
2. Official and application URLs are safe and not suspicious/broken.
3. Title and organization identity fields are complete.
4. Deadline and eligibility conflicts are resolved (legitimate `rolling_applications` and moderator-confirmed `no_deadline_published` opportunities are permitted).
5. Full source provenance is retained.
6. A human moderator (`humanModeratorUid`) approves the record — AI or automated workers can never approve or publish independently.

### Student-Facing Trust Indicators (`computeStudentTrustIndicators`)
Public opportunity cards (`SourceProvenanceLine`) and the Opportunity Detail Drawer display truthful indicators backed by actual verification records:
- `Official source`
- `Source checked`
- `Eligibility reviewed`
- `Deadline confirmed`
- `Recently checked`
- `Information needs review`
