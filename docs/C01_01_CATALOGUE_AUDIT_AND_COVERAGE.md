# C01.01 Catalogue Audit, Data Architecture Reconciliation & Coverage Analysis

## 1. Purpose & Scope

This document records the **C01.01 Existing Catalogue Audit and Coverage Analysis** for EligibleIQ's opportunity data expansion phase. It reconciles every authoritative storage layer, editorial discovery pointer, development fixture, and sample configuration across the codebase, establishes deterministic coverage and metadata hygiene auditing, and surfaces unregistered official portals into Source Studio without bypassing verification gates or initiating C01.02 data acquisition.

---

## 2. Reconciled Data Architecture Layers

EligibleIQ separates authoritative production records from informational guides, fixtures, and sample templates:

### 2.1 Authoritative Durable Firestore Collections
1. **Canonical Opportunities & Public Catalogue Projection**:
   - `/opportunities/{id}` (admin CMS, moderation, full operational metadata, verification evidence)
   - `/publicOpportunities/{id}` (read-only public projection written strictly through `publicCatalogueRecord()` in `lib/catalogue/records.ts` only when `lifecycleStatus === 'published'` and explicit verification evidence is present)
2. **Governed Ingestion Pipeline**:
   - `/sources/{id}` (official source registry, allowlisted domains/paths, `robotsTxtStatus`, permission basis)
   - `/ingestionCheckpoints/{sourceId}` (ETag/cursor state and polling freshness)
   - `/ingestionRuns/{runId}` (per-source fetch outcomes and error codes)
   - `/ingestionRawRecords/{id}` (captured raw snapshots)
   - `/ingestionStagingItems/{id}` (staged candidate listings and material-change diffs awaiting human moderator approval)
3. **Program & Examination Definitions**:
   - `/recurringPrograms/{slug}` (admin-curated recurring cycle schedules)
   - `/examDefinitions/{slug}` (qualification & exam preset records)
4. **Governance, Organizations & Workers**:
   - `/organizations`, `/organizationOpportunitySubmissions`, `/campaigns`, `/reports`, `/adminAuditLogs`, `/workerRuns`, `/workerDeadLetters`

### 2.2 Editorial Discovery Resources (Non-Publishable Reference Guides)
- **`lib/discovery/program-directory.ts` (`PROGRAMS`, 28 entries)**:
  - Combines 10 core recurring program directories and 18 official resource pointers (ISRO/IIRS, DRDO/RAC, BARC, IIT/IISc/IISER/ICTS-TIFR, CSIR, NPTEL, Science Academies, NSP, NATS, NAPS, Code for GovTech, Outreachy, LFX, AICTE Career Portal, TCS iON NQT, Forage, NCS, Unstop, Devpost, Kaggle, etc.).
  - Marked `"Current availability not asserted"`. Used strictly as educational pathway pointers and onboarding candidates, never as live openings or auto-approved sources.
- **`lib/discovery/career-hubs.ts` (`CAREER_HUBS`, 11 hubs; `EXAM_PATHWAYS`; `GOV_TECH_ROUTES`; `EXPERIENCE_TRACKS`)**:
  - Covers `freshers`, `exam-to-career`, `government-tech`, `open-source`, `internships`, `hackathons`, `developer-programs`, `virtual-experience`, `research-fellowships`, `scholarships`, and `apprenticeships`.
- **`lib/passport/exam-passport.ts` (`EXAM_PASSPORT_PRESETS`, 7 presets)**:
  - Self-reported qualification templates: `TCS iON NQT`, `GATE`, `UGC NET`, `CSIR NET`, `CAT`, `JEE Advanced`, and `TCS NQT`.

### 2.3 Development Fixtures & Sample Configurations (Never Published)
- **`lib/opportunities-data.ts` (`INITIAL_OPPORTUNITIES`) & `fixtureIds` (`lib/catalogue/records.ts`)**:
  - Local seed fixtures tagged with `isDemoData` / `fixtureIds`. Excluded from authoritative CMS scans, analytics counts, and student discovery.
- **`lib/ingestion/ingestion-data.ts` (`INITIAL_REGISTERED_SOURCES`, `DEMO_SOURCE_CDAC`, `DEMO_FIXTURE_EXTRACTIONS`)**:
  - Reference configuration blueprints and extraction dry-run examples only.

---

## 3. Coverage & Hygiene Audit Model (`lib/catalogue/coverage-audit.ts`)

`analyzeCatalogueCoverage()` evaluates bounded authoritative Firestore reads (up to 500 records in Analytics/CMS via `loadAdminOpportunityCatalogue` and 200 records in `/recurringPrograms` & `/examDefinitions`) and never fakes `0` when authoritative storage is unavailable (`availability: 'unavailable'`).

### 3.1 Dimensional Coverage
- **13 Canonical Categories**: `Jobs`, `Internships`, `Research`, `Fellowships`, `Scholarships`, `Competitions`, `Hackathons`, `Open source`, `Student programs`, `Developer benefits`, `Apprenticeships`, `Virtual experiences`, and `Exam-based recruitment`.
- **Academic & Cohort Dimensions**: `eligibleDegrees`, `eligibleBranches`, 6 canonical `eligibleStages` (`First Year`, `Second Year`, `Third Year`, `Final Year`, `Recent Graduate`, `Early Career (0-3 Yrs)`), `eligibleBatches`, and `requiredExam`.

### 3.2 12 Specialized C01.01 Student Segments
1. Fresher / zero-experience roles (`maxExperienceMonths === 0`)
2. Qualification & exam-linked opportunities (`requiredExam !== 'None'`)
3. Summer internships
4. Winter & rolling / year-round internships
5. Research institutions & national labs (ISRO/NRSC/IIRS, DRDO, BARC, IIT/IISc/IISER/ICTS-TIFR, CSIR, NPTEL, Science Academies)
6. Open-source & developer benefit programs
7. Scholarships & financial aid
8. Apprenticeships (NATS / NAPS / PSU trades)
9. Virtual job simulations
10. Hiring competitions & hackathons
11. Official & authorized primary sources (`Official source`, `Authorized partner source`)
12. Third-party & community listings (`Trusted third-party source`, `Community submission`)

### 3.3 Verification, Freshness & Metadata Hygiene Rules
- Audits `verificationStatus` breakdown (`officially_verified`, `verified_third_party`, `needs_review`, `community_unverified`, `rejected`), `quarantinedForReview`, missing verification evidence (`verificationMethod` / `verificationNotes` / `supportingEvidence`), stale (`>30 days`), and never-checked counts.
- Audits 11 metadata quality rules separately across `publishedAffected` and `totalAffected`, flagging missing/invalid `officialUrl`, missing/unknown/historically-estimated deadlines, expired-while-published listings, missing `eligibleDegrees`, `eligibleBranches`, `eligibleStages`, `eligibleBatches`, `ambiguousEligibilityNote`, and missing or `"Not specified"`/`"Unknown"` compensation.

---

## 4. Source Onboarding Intelligence & Portal Governance

`buildSourceOnboardingCandidates()` deduplicates official portals across `PROGRAMS` (28 entries) and `CAREER_HUBS` guides/tracks/routes/pathways by normalized host and path, matching them against durable Firestore `/sources`:

- **`manual_curator_only`**: Account-gated or user-session portals such as `aicte-career` (`student-career-portal.aicte-india.org`), `tcs-ion-nqt`, `theforage.com`, and `ncs.gov.in`. Pre-fills strictly as `manual_submission` with `robotsTxtStatus: 'not_applicable'` so automated crawling is never enabled.
- **`public_portal_review_required`**: Public official pages (government ministries, IIT/IISER/ICTS/ISRO/DRDO/BARC research labs, scholarships, open-source foundations). Pre-fills as `permitted_public_web_crawler` with `permissionStatus: 'prohibited_or_unverified'` and `robotsTxtStatus: 'unverified'`.
- **Approval Gate**: Pre-filling from Analytics (`Catalogue intelligence`) or Source Studio (`Register Official Source`) always creates a `Draft` or `Pending Verification` record and never auto-activates fetching or auto-publishes opportunities.

---

## 5. Console Integrations & Fix Summary

1. **Analytics & Audit Studio (`AdminAnalyticsAuditPanels.tsx`, `app/api/v1/admin/analytics/route.ts`)**:
   - Added `Branch` and `Batch` coverage tabs, the 12 C01.01 specialized segment grid, authoritative program/exam counts, the 11-row metadata hygiene table, Source Onboarding Intelligence with group/status filters and one-click **"Pre-fill in Source Studio"**, deterministic expansion roadmap tracks, and the collapsible Data Architecture Classification inspector.
2. **Opportunity Editorial Studio CMS (`AdminOpportunityManager.tsx`)**:
   - Added a collapsible **Catalogue Coverage & Metadata Hygiene Audit** panel with category coverage count, fresher & research published totals, missing verification evidence alert, one-click category gap filter chips, and `"Needs Verification"` jump control.
3. **Source Management Studio (`DurableSourceWorkspace.tsx`, `AdminSourceRegistrationForm.tsx`)**:
   - Fixed response envelope checks across `DurableSourceWorkspace.tsx` (`jsonSuccess` returns `{ success: true, data }` rather than `{ ok: true }`).
   - Added an expandable unregistered editorial candidate picker inside the Register tab and clean `initialDraft` pre-fill state syncing.

---

## 6. Roadmap Into C01.02+ (Next Phases)

1. Verify `robots.txt`, crawl terms, and rate bounds for priority `public_portal_review_required` portals covering zero-coverage categories (`Scholarships`, `Apprenticeships`, `Open source`, `Student programs`, `Developer benefits`, `Virtual experiences`, `Research`).
2. Manually curate & verify high-priority gated portals (`manual_curator_only`) via Opportunity CMS with primary notice URLs and explicit evidence.
3. Resolve existing published metadata gaps (missing branches, batches, and unverified evidence) prior to expanding automated batch ingestion in C01.02.
