# C02.01 Hidden and Recurring Opportunity Program Directory Expansion

## Overview

EligibleIQ's recurring program directory (`/lib/discovery/program-directory.ts`) was expanded from the 28-entry baseline to 67 official-source-backed student opportunity programs and pathways, integrated cleanly with authoritative Firestore governance (`/recurringPrograms`), Career Hubs, Eligibility Explorer, and Student Dashboard Passport recommendations.

## Expanded Coverage Categories

1. **Academic & Summer/Winter Research Fellowships**: IIT Madras, IIT Bombay, IIT Delhi, IIT Kanpur, IIT Kharagpur, IIT Roorkee, IIT Guwahati, IIT Hyderabad, IISc Bengaluru, IISERs (Pune, Kolkata, Bhopal, Mohali, Thiruvananthapuram, Tirupati, Berhampur), NISER, TIFR VSRP, ICTS-TIFR, JNCASR SRFP, ISI Kolkata/Bengaluru/Delhi, IMSc Chennai, NIT Surathkal, Science Academies SRFP (IASc/INSA/NASI), CSIR-CDRI, and CSIR national laboratories.
2. **ISRO, National Laboratories & Government Internships**: AICTE National Internship Portal, ISRO Centre Student Internships, IIRS External Student Internship, DRDO Student Internship & Project Training, BARC Practical Training, MoEFCC, NITI Aayog, RBI Summer Placement, MeitY Digital India Internship, DPIIT, and MEA Internship.
3. **Open-Source Mentorships**: Google Summer of Code (GSoC), Outreachy, LFX Mentorship (Linux Foundation), MLH Fellowship, GirlScript Summer of Code, and Summer of Bitcoin.
4. **Student Developer & Leadership Programs**: Google Cloud Arcade, GitHub Campus Experts, Microsoft Learn Student Ambassadors, AWS Educate & Cloud Clubs, IBM SkillsBuild, Cisco Networking Academy, Oracle Academy, and Red Hat Academy.
5. **Qualification-Based Recruitment & Hidden Portals**:
   - **TCS iON NQT** (`qualification_portal`): Strictly separated from direct TCS company drives; explicitly covers candidates' access to the account-based TCS iON NQT Job Listing Portal.
   - **TCS All India NQT Hiring** (`direct_employer_hiring`): Separate company hiring drive with batch/CGPA limits.
   - **NPTEL Course-Performance Internships** (`qualification_portal`): Merit-based IIT/IISc faculty research internships for top NPTEL course performers.
   - **GATE Score Pathways**, **BARC OCES & DGFS**, **DRDO RAC Scientist Recruitment**, **POWERGRID Recruitment**, **CSIR NET JRF**, **UGC NET JRF**, and **ICMR Biomedical Fellowships**.
6. **Corporate Hiring Competitions & National Hackathons**: Smart India Hackathon (SIH), TCS CodeVita, Infosys HackWithInfy, Flipkart GRiD, Walmart CodeHers & Sparkplug, JPMorganChase Code for Good, Amazon ML Challenge & Summer School, Microsoft Imagine Cup, and Kaggle.
7. **Virtual Job Simulations & Structured Training**: Forage Job Simulations (strictly labeled `virtual_simulation_practice` and never employment or supervised internships), AICTE EduSkills, Infosys Springboard, NASSCOM FutureSkills Prime, and Microsoft Learn Applied Skills.
8. **Graduate & Diploma Apprenticeships**: NATS (National Apprenticeship Training Scheme) and NAPS (National Apprenticeship Promotion Scheme).
9. **Scholarships, Grants & Student Funding**: National Scholarship Portal (NSP), AICTE Pragati / Saksham / Swanath, PM-USP Central Sector Scholarship, PM-Vidyalaxmi Education Loans, ONGC & Foundation for Excellence (FFE) Scholarships, and Reliance Foundation Undergraduate & Postgraduate Scholarships.
10. **International Student & Research Programs Open to Indians**: DAAD WISE (Germany), Mitacs Globalink Research Internship (Canada), CERN Openlab & Summer Student Programme, ETH Zurich SSRF, EPFL Summer@EPFL, and IUSSTF Khorana / S.N. Bose Scholars (explicitly classified as `dormant` until verified host relaunch notices confirm otherwise).

## Truthfulness & Availability Classification

- Every program carries explicit `programCondition` (`verified_open`, `seasonal_reference`, `unannounced`, `dormant`, `suspended`, `discontinued`) and `outcomeClassification` metadata.
- Historical cadence (`historicalGuidance`) is kept strictly separate from verified active application cycles (`explicitCycles` and verified `/opportunities` catalogue matches).
- No recurring program without verified open postings is seeded into `/opportunities`.
- `checkProgramMisrepresentationGuardrails` in `/lib/programs-exams/types.ts` blocks publishing Forage/practice simulations as jobs or internships, GSoC as Google employment, TCS iON NQT as direct TCS hiring, or any guaranteed selection claim.

## Authoritative Persistence & Idempotent Onboarding

- `/lib/programs-exams/server.ts` persists the expanded classification, eligibility, qualification relationship, historical guidance, and provenance fields inside `/recurringPrograms`.
- `adoptCanonicalProgramServer` and `onboardCanonicalProgramsBatchServer` run inside Firestore transactions (`db.runTransaction`), checking both document ID (`prog-<slug>`) and `slug` so existing edited or published records are strictly preserved without overwriting or creating duplicates.
- Admins can filter the Canonical Directory Baseline Shelf in `AdminProgramExamWorkspace` by keyword or Career Hub and idempotently onboard filtered baseline entries via `POST /api/v1/admin/programs-exams` (`action: "onboard_canonical_programs"`).

## Public & Student Discovery Integration

- **Program Library** (`/programs`, `ProgramsDirectoryClient`): Filters by Student Pathway / Audience (`Research`, `Qualification pathways`, `Early-year students`, `Final-year students`, `Fresh graduates`, `International`), Availability condition, Career Hub, and extended alias/exam search.
- **Program Details** (`/programs/[slug]`, `ProgramDetailView`): Displays Outcome Classification, Availability Condition (with clear dormant/suspended warnings), Eligibility Scope, Qualification Link notices, Historical Timing vs. Verified Cycles, and Source Provenance.
- **Career Hubs** (`/careers/[hub]`, `CareerHub`): Surfaces matching recurring & hidden programs for each hub above live verified openings.
- **Eligibility Explorer** (`/eligibility-explorer`, `EligibilityExplorer`): Displays stage-, degree-, and exam-aligned recurring programs after private evaluation.
- **Student Dashboard** (`StudentDashboardWorkspace`): Highlights up to 4 tailored "Hidden & recurring pathways for your Passport" inside Personalized Recommendations, clearly separated from live open postings.
