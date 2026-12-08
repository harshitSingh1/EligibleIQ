# MaukaLoop — Monetization, Premium Plans & Partnership Strategy

## 1. Executive Summary & Core Principle

**Business Principle:** Essential opportunity discovery, matching, and tracking must remain **forever free**. Monetization adds value through deep preparation roadmaps, workflow efficiency, and institutional administration tools without disadvantaging students who cannot pay.

MaukaLoop is designed to operate sustainably on a free/low-cost infrastructure budget (Supabase Free Tier, Vercel Hobby, first-party analytics) while providing a transparent commercial path that aligns with student success.

---

## 2. Strict Scope Boundaries & Ethical Invariants

1. **Zero Payment Gateway Dependency in Current Phase:**
   - No payment SDKs (e.g. Razorpay, Stripe) or credit card processing forms are integrated.
   - All student and organization workflows are 100% functional without billing configuration.
   - Upgrade flows provide interactive waitlists and early-access confirmations without capturing banking data.

2. **Non-Paywalled Free Guarantees:**
   - **Public Discovery & Search:** Keyword search, faceted filtering, category filtering, and organization indexes are completely free.
   - **Student Passport & Hard Eligibility:** All deterministic eligibility evaluation (degrees, branches, CGPA, backlogs, gender, state, age) remains free.
   - **Basic Application Tracker:** Up to 30 active tracked applications with full stage progress (Bookmarked, Applied, Shortlisted, Interview, Accepted, Rejected).
   - **Essential Deadline Alerts:** 7-day urgent alert window across in-app notifications, browser Web Push, and email digests.
   - **Public Pages:** Full access to all verified opportunities and organization profiles.

3. **Zero Student Data Monetization:**
   - Student Personally Identifiable Information (PII), Passport values, application notes, and resumes are **strictly never sold** or packaged for commercial recruiters.
   - Employers and campus partners only receive aggregated, $k$-anonymized ($k \ge 5$) cohort statistics.

4. **Strict Separation of Verification and Commercials:**
   - Commercial payment **NEVER** grants verification status or moderation pass.
   - An unverified employer purchasing an Employer Standard package remains unverified until manually vetted by the platform moderation team.

5. **Ethical Sponsorship & Disclosure Charter:**
   - Sponsored opportunities carry mandatory disclosure tags (e.g., `"Sponsored"` or `"Featured Partner"`) and explanatory notes.
   - Sponsored placements **never** override hard eligibility rules (an ineligible student still sees "Not Eligible").
   - Sponsored placements do not displace organic high-match results.

---

## 3. Student Plans & Entitlement Matrix

| Capability / Feature Key | MaukaLoop Free | Scholar Pro (Monthly) | Scholar Pro (Annual) | Rationale & Policy |
| :--- | :---: | :---: | :---: | :--- |
| **Public Discovery & Search** | Included | Included | Included | Public good; never paywalled. |
| **Student Passport Matching** | Included | Included | Included | Students must always know if they qualify. |
| **Active Application Tracking** | Up to 30 items | Unlimited | Unlimited | 30 items cover 95% of active applicants. |
| **Essential Deadline Alerts** | 7-day window | 60-day window | 60-day window | Early planning window for complex fellowships. |
| **In-App & Push Notifications** | Included | Included | Included | Standard notification channels. |
| **Tailored Preparation Roadmaps** | — | Included | Included | 30/60-day milestone and skill checklists. |
| **Cohort Benchmark Analytics** | — | Included | Included | Peer acceptance and eligibility insights. |
| **Multi-Resume Tailoring Tags** | — | Included | Included | Organize applications by tailored resume variant. |
| **Side-by-Side Comparison** | Up to 2 items | Up to 5 items | Up to 5 items | Deeper comparison for multi-offer scenarios. |
| **Calendar (.ics) Sync & CSV Export** | — | Included | Included | 1-click sync to Google Calendar / Outlook. |
| **Proposed Pricing (INR)** | **₹0** | **₹149 / mo** | **₹999 / yr** *(~₹83/mo)* | *All rates marked proposed/exploratory.* |

---

## 4. Organization Packages & Campus Placement Radar

### A. Starter Organization (₹0 / Lifetime Free)
- Up to 3 active opportunity listings.
- Standard direct application URL redirection.
- Basic view count metrics.
- Standard moderation queue review.

### B. Employer Standard (Proposed ₹4,999 / Quarter)
- Up to 25 simultaneous active listings.
- Enhanced organization profile page with video and banner.
- Aggregated applicant demographic insights ($k$-anonymized).
- Direct ATS referral parameter pass-through.
- **Verification Mandatory:** Must be manually vetted before publishing.

### C. Campus Placement Radar (Proposed ₹24,999 / Year)
- Institutional dashboard for college Training & Placement (T&P) cells.
- Curated opportunities filtered by college branch and batch.
- **NIRF & NAAC Accreditation Export Reports:** Tracks student non-campus competitive success to satisfy NAAC Criteria 5.2.
- Bulk notification dispatch for campus-exclusive deadlines.
- Integration with college domain emails (`@college.edu.in`).

### D. Institutional Sponsor (Proposed ₹49,999 / Year)
- Featured partner badge and banner in Opportunity Radar.
- 1 dedicated ethical weekly digest spotlight placement.
- Hosting slot for national student hackathon / scholarship launch.
- Adherence to MaukaLoop ethical sponsorship standards.

---

## 5. Database Schema & Migration Manifest (Migration 0020)

Migration `0020_monetization_plans_and_entitlements.sql` introduces 4 PostgreSQL tables with full Row-Level Security (RLS):

1. `public.student_subscriptions`:
   - Tracks plan ID (`free`, `pro_monthly`, `pro_annual`), billing status, period timestamps, and entitlements JSON.
   - Owner-only and admin RLS policies.
2. `public.organization_subscriptions`:
   - Tracks package ID (`starter_free`, `employer_standard`, `campus_partner`, `institutional_sponsor`), active listings limit, and feature flags.
3. `public.sponsored_placements`:
   - Stores transparent sponsorship metadata, tier, disclosure notes, impressions, and clicks.
   - Public read access for active placements; admin-only management.
4. `public.pricing_experiments`:
   - Hypotheses registry tracking price elasticity, target audience, and validation status (`proposed_exploratory`, `market_validated`, `deprecated`).

---

## 6. Sustainable Unit Economics & Low-Cost Infrastructure

Under our current free-tier stack:
- **Hosting & Database:** Supabase Free Tier (500 MB database, 50,000 MAU) + Vercel Hobby ($0/mo).
- **First-Party Analytics:** Internal PostgreSQL event tables with automated 90-day partition pruning ($0/mo).
- **Notification Delivery:** Web Push (VAPID) + Email digests via free SMTP/transactional quotas ($0/mo).
- **Break-Even:** With an estimated operational overhead of ~₹1,000–₹1,500/month if quotas are upgraded, **just 2 annual Scholar Pro subscribers or 1 Campus Partner package covers 100% of platform hosting costs for the entire year**.

---

## 7. Implementation Status & Future Roadmap

| Area | Current Status | Future Roadmap (When Ready) |
| :--- | :--- | :--- |
| **Core Discovery & Passport** | Implemented & locally tested | Permanent free guarantee maintained. |
| **Student Plans & Entitlements** | Implemented in `monetization-engine.ts` | Ready for live feature gating. |
| **Student Upgrade UI Modal** | Implemented in `StudentPlanUpgradeModal.tsx` | Connect to live webhook callbacks. |
| **Admin Monetization Console** | Implemented in `AdminDashboardWorkspace.tsx` | Live coupon generation and placement scheduling. |
| **Database & RLS** | Implemented in Migration `0020` | Automated billing ledger table. |
| **Payment Gateway** | Decommissioned / Zero Dependency | Integrate Razorpay / Cashfree when business validates demand. |
