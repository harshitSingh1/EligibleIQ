# C01.02 - Master Official Opportunity Source Registry

## 1. Purpose and Scope

EligibleIQ C01.02 extends the existing authoritative Firestore source governance system (`/sources/{sourceId}`) with an expandable, audit-ready **Master Official Source Registry** candidate library. No parallel database or replacement ingestion pipeline was introduced.

All candidate entries represent discovery pointers to official portals, public-sector employers, academic research programs, open-source mentorships, developer communities, competitions, simulations, and exam pathways. Onboarding a candidate creates only an unverified `Draft` or `Pending Verification` record inside Firestore `/sources` and never enables automated crawling or extraction without explicit human verification and documented permission evidence.

## 2. Candidate Library Structure (`lib/ingestion/master-source-library.ts`)

### Source Groups (`MasterSourceCandidateGroup`)

1. **Government & National Portals (`government_national`)**:
   AICTE National Internship Portal, AICTE Corporate Hub & Industry Schemes, AICTE Student Career Portal, AICTE EduSkills Virtual Internships, National Career Service (NCS), India Science Technology & Innovation (ISTI) Portal, NATS 2.0, NAPS, National Scholarship Portal (NSP), MyGov India, YUVA & MY Bharat, ISRO ICRB Careers, ISRO Student Internship, ISRO IIRS External Student Internship, DRDO, DRDO RAC, BARC Recruitment, CSIR HQ, C-DAC, MeitY, NITI Aayog, RBI Opportunities, SEBI, NABARD, SSC, UPSC, IBPS, MoEFCC Internship Scheme, NIELIT, and representative State Public Service Commissions (UPPSC, MPSC, TNPSC, BPSC, KPSC).
2. **Public Sector Undertakings (`psu_employers`)**:
   POWERGRID, NPCIL, NTPC, IOCL, HPCL, BPCL, ONGC, GAIL, BHEL, BEL, HAL, Coal India, NLC India, and SAIL.
3. **Academic Research & Institutes (`academic_research`)**:
   Covers summer/winter internships, research fellowships, visiting student programs, project trainees, and research assistantships across IITs (Gandhinagar SRIP, Bombay, Delhi, Madras, Kanpur, Kharagpur, Roorkee, Guwahati, Hyderabad), IISc Bengaluru, IISERs (Pune, Kolkata, Bhopal, Mohali, Thiruvananthapuram), IIITs/NITs (IIIT Hyderabad, IIIT Delhi, NIT Rourkela, NIT Karnataka Surathkal), NISER, TIFR, ICTS-TIFR, JNCASR, Indian Statistical Institute (ISI), IMSc, National Science Academies SRFP (IASc/INSA/NASI), and CSIR-CDRI.
4. **Open Source Mentorships (`open_source`)**:
   Google Summer of Code, Outreachy, Linux Foundation LFX Mentorship, Code for GovTech (C4GT), Summer of Bitcoin, Season of KDE, MLH Fellowship, FOSSEE (IIT Bombay), GirlScript Summer of Code (GSSoC), CNCF & Apache Community Mentoring, and Good First Issue.
5. **Developer & Student Programs (`developer_student_programs`)**:
   Google Cloud Skills Boost & Arcade, GDG on Campus, GitHub Education, Microsoft Learn Student Ambassadors, AWS Educate & Cloud Clubs, IBM SkillsBuild, Salesforce Trailhead, Cisco Networking Academy, Oracle Academy, and Red Hat Academy.
6. **Hackathons & Hiring Challenges (`hackathons_competitions`)**:
   TCS CodeVita, Infosys HackWithInfy, Flipkart GRiD, Walmart CodeHers, JPMorgan Code for Good, Amazon ML Challenge, Smart India Hackathon (SIH), Microsoft Imagine Cup, Devpost, Devfolio, Unstop, HackerEarth, HackerRank, Kaggle, Major League Hacking (MLH), DoraHacks, and MyGov Innovate India.
7. **Virtual Experiences & Simulations (`virtual_experiences`)**:
   Forage Employer Job Simulations, Infosys Springboard, NASSCOM FutureSkills Prime, and Microsoft Learn Applied Skills (supplemented by AICTE EduSkills under national portals).
8. **Qualification & Exam-Based Pathways (`qualification_based`)**:
   TCS iON NQT Scorecard & Participating Job Portal, Direct TCS NQT / NextStep Recruitment, GATE COAP / PSU Pathways, CSIR-HRDG NET JRF & Fellowships, UGC NET & National Research Fellowships, NPTEL Topper Internships, and BARC OCES & DGFS.

### Honest Acquisition Classifications & Endpoint Confidence

Every candidate includes explicit governance classifications without fabricating API endpoints, partner deals, or `robots.txt` statuses:

- **Acquisition Classifications (`SourceAcquisitionClassification`)**:
  - `official_api` -> canonical `official_api`
  - `authorized_partner_feed` -> canonical `authorized_partner_feed`
  - `rss_atom_xml` -> canonical `rss_atom_feed`
  - `permitted_public_html` -> canonical `permitted_public_web_crawler`
  - `official_pdf_circulars` -> canonical `manual_submission` (curator-reviewed until a structured notice feed exists)
  - `manual_editorial_discovery` -> canonical `manual_submission`
  - `organization_submission` -> canonical `organization_portal_submission`
  - `restricted_account_based` -> canonical `manual_submission` (strictly link-only / non-crawled)
- **Endpoint Confidence (`SourceEndpointConfidence`)**:
  - `established_official`: Specific discovery or noticeboard URL verified directly.
  - `homepage_only_unresolved`: Official parent domain verified; exact careers/internship circular endpoint must be resolved and inspected by an admin before verification.
  - `login_gated_restricted`: Authenticated portal (AICTE Career Portal, TCS iON NQT, Forage, NCS full employer listings, NATS/NAPS, LMS platforms) kept on manual or link-only pathways unless an official API or partner agreement is established.

## 3. Idempotent Onboarding & Security Governance

### Deterministic Source IDs & Duplicate Prevention

- `computeDeterministicSourceId` (`lib/ingestion/source-registry.ts`) produces stable, Firestore-safe IDs (`src-{candidateId}` or canonical endpoint slug + deterministic FNV-1a hash), replacing non-deterministic timestamp IDs in durable registration.
- `detectDuplicateSourceRegistration` and `matchMasterCandidateToDurableSources` check deterministic ID, `masterCandidateId`, canonical endpoint URL, normalized domain+path, and source display name.
- `createSourceIfAbsentInFirestore` (`lib/ingestion/durable-firestore-store.ts`) uses a Firestore transaction to ensure existing `/sources/{sourceId}` documents are never overwritten.

### Safe Onboarding & Activation Gates

- `onboardMasterCandidateDurableServer` (`lib/ingestion/durable-source-governance.ts`) resolves candidate metadata strictly on the server from `MASTER_SOURCE_CANDIDATES`, runs DNS/SSRF/redirect validation (`validateSafeIngestionUrl`, `detectSuspiciousSourceRedirect`), and returns idempotently with `preservedExisting: true` if an existing record (including verified/active sources) already matches.
- All newly onboarded candidates initialize with `permissionStatus: 'prohibited_or_unverified'`, `lifecycleState: 'Draft' | 'Pending Verification'`, and `verificationStatus: 'unverified' | 'pending_verification'`.
- `validateSourceVerificationRequirements` and `validateApprovedSourceForFetch` (`lib/ingestion/source-registry.ts`) reject public web crawling for `login_gated_restricted` or `restricted_account_based` sources, require explicit permission basis and evidence URLs before API/partner activation, and require `robotsTxtStatus: 'permitted'` before public HTML crawling.
- `POST /api/v1/admin/sources` (`action: 'onboard_master_candidate'`) requires server-verified admin authentication with `manage_sources` permission (`requireServerAdminPermission`).

## 4. Admin Studio Integration

- **`lib/admin/source-studio.ts`**: Added `'library'` to `SourceStudioTab`.
- **`components/AdminSourceLibraryPanel.tsx`**: Compact Source Library browser with group tabs, filters (opportunity category, organization type, geographic scope, acquisition method, live Firestore registration state), keyword search, duplicate status indicators, access/endpoint warnings, idempotent `"Onboard as Draft"` / `"Submit for Verification"` actions, `"Customize"`, and `"Inspect in Registry"`.
- **`components/DurableSourceWorkspace.tsx` & `components/AdminSourceRegistrationForm.tsx`**: Wired the `"Master Source Library"` tab, idempotent API calls, registry refresh, and deterministic prefill metadata propagation.

## 5. Verification Status & Phase Boundary

- Verification commands (`tsc`, `eslint`, tests, production builds) were not executed during this implementation stage per task instructions.
- C02.01 has not started.
