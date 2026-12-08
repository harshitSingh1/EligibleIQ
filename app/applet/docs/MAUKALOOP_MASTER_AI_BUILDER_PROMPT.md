# MaukaLoop — Master AI Builder Specification & System Architecture

> **Authoritative System Specification**  
> **Version:** 1.0.0 — Production Readiness Release  
> **Scope:** Full-stack opportunity discovery, eligibility matching, student application tracking, organization portal, admin CMS, and first-party analytics engine.

---

## 1. Executive Summary & Product Vision

**MaukaLoop** is an equitable, free-first opportunity discovery and application management platform engineered specifically for Indian higher-education students, early-career researchers, and young professionals.

### Key Value Proposition
- **Democratized Opportunity Access:** Essential discovery of scholarships, fellowships, research grants, hackathons, internships, and government schemes remains permanently free for all students.
- **Hard-Eligibility Matching Engine:** Deterministic rule evaluation matches students to opportunities using explicit criteria (education tier, stream, age, income ceiling, gender quota, state residency, minimum CGPA/percentage) with 4-state transparent explanations (`MATCH`, `MISSING_CRITERIA`, `PARTIAL_MATCH`, `DISQUALIFIED`).
- **Student Passport:** A unified, portable profile storing verified educational credentials, demographic data, skills, and portfolio evidence to eliminate repetitive application form entries.
- **Organization & Publisher Portal:** Multi-tenant workspace for educational institutions, government bodies, non-profits, and corporate CSR arms to publish, manage, and verify opportunities with SLA-backed moderation workflows.
- **Scholar Pro Entitlements:** Value-add productivity, advanced analytics, and custom workflow features provided under a tier structure **without active payment gateways or paid infrastructure barriers**.

---

## 2. Technical Stack & System Architecture

| Architecture Layer | Technology & Framework | Design Rationale & Implementation Notes |
| :--- | :--- | :--- |
| **Framework & Router** | Next.js 15 (App Router) | React Server Components, server actions, route handlers (`app/api/*`), streaming UI. |
| **Language & Type System** | TypeScript 5.x | Strict mode enabled, zero `any` types across core domain engines and API schemas. |
| **Database & ORM** | PostgreSQL 16 / PGlite (Drizzle ORM) | 20 SQL migrations (`0001`–`0020`), 47 domain tables, 58 composite indexes, Row-Level Security (RLS) across all tenant boundaries. |
| **Authentication Bridge** | Firebase Auth + Google OAuth 2.0 | Client-side Google sign-in and email OTP. Server-side session verification via Firebase Admin SDK. |
| **Cache & Real-time State** | Firebase Firestore | Real-time notification sync, user profile caching, and session status flags. |
| **Notification Engine** | In-App + Browser Web Push (VAPID) + Email (Resend/SendGrid) | Low-cost notification dispatch with user preference matrix. **SMS and WhatsApp are 100% decommissioned.** |
| **Styling & UI Components** | Tailwind CSS v4 + Lucide React | Clean, high-contrast, fully responsive UI supporting dark/light mode and WCAG 2.1 AA accessibility. |
| **Security & Validation** | Zod + DOMPurify + Node `crypto` | Server-side schema validation, HTML content sanitization, SSRF IP blocking, and AES-256-GCM data encryption. |

---

## 3. Database Architecture & Schema Map (Migrations 0001–0020)

The system relies on 47 core relational tables across 14 functional domains:

- **1. Users & Auth:** `users`, `auth_identities`, `user_roles`
- **2. Student Passport:** `student_passports`, `education_history`, `skills_certifications`
- **3. Opportunities:** `opportunities`, `opportunity_categories`, `opportunity_tags`
- **4. Eligibility:** `eligibility_rules`, `rule_evaluation_logs`, `student_match_scores`
- **5. Application Tracker:** `application_tracker`, `application_stages`, `application_notes`
- **6. Notifications:** `notifications`, `push_subscriptions`, `notification_preferences`
- **7. Organization:** `organizations`, `organization_members`, `organization_verification_logs`
- **8. Moderation & CMS:** `moderation_queue`, `audit_logs`, `source_registry`
- **9. Ingestion Pipeline:** `ingestion_jobs`, `raw_payloads`, `verification_queue`
- **10. Analytics:** `raw_events`, `daily_aggregates`, `k_anonymity_cache`
- **11. Scholar Pro:** `scholar_pro_entitlements`, `plan_tiers`, `feature_flags`
- **12. Security & Compliance:** `security_events`, `dpdp_requests`, `data_exports`

### Zero Payment Gateway & Zero SMS Schema Guarantee
- **No Card / Gateway Tables:** No tables exist for credit cards, payment tokens, Stripe/Razorpay webhooks, or subscription billing charges.
- **Decommissioned SMS/WhatsApp Schema:** All legacy phone/SMS columns are flagged obsolete or omitted from active notification dispatch schema.

---

## 4. Core Business Rules & Execution Logic

### 4.1 Hard Eligibility Matching Engine
The engine processes candidate criteria against student passports using deterministic logic:
1. **Education Tier & Stream:** Exact string match or set intersection against student current enrolled program.
2. **Age Ceiling & Floor:** Evaluated against `date_of_birth`.
3. **Income Ceiling:** Evaluated against `annual_family_income_inr`.
4. **Gender & Reservation Quotas:** Matches explicit policy requirements or marks as neutral.
5. **State / District Residency:** Checked against address records.
6. **Academic Performance:** Minimum CGPA (scale of 10) or Percentage (scale of 100).

**Outcome States:**
- `MATCH`: Student satisfies 100% of hard criteria.
- `PARTIAL_MATCH`: Student satisfies all mandatory criteria, missing optional preferences.
- `MISSING_CRITERIA`: Student passport lacks data required for complete evaluation.
- `DISQUALIFIED`: Student fails one or more hard constraints (with transparent rule failure breakdown).

### 4.2 Application Tracker & Reminders
- **Kanban Stages:** `SAVED` -> `PREPARING` -> `APPLIED` -> `INTERVIEWING` -> `OFFER` -> `REJECTED` -> `ARCHIVED`.
- **Calendar Sync:** `.ics` export generation for deadlines and custom application milestones.
- **Deadline Intelligence:** Automatic triggers at 7 days, 3 days, 1 day, and 6 hours prior to opportunity closure.

### 4.3 Organization Portal & Moderation Workflow
- **Multi-Tenant Access:** Roles include `ORG_ADMIN`, `ORG_EDITOR`, `ORG_VIEWER`.
- **SLA Verification Checklist:** Submitted opportunities undergo 5-step validation (Domain ownership, Link integrity, Eligibility clarity, Contact verification, Non-discrimination policy).
- **Admin CMS Moderation:** Admins approve, request changes, or reject submissions with structured audit trail.

### 4.4 Analytics & Privacy Engine
- **First-Party Telemetry:** Privacy-first event recording for opportunity views, searches, bookmarks, and application tracking.
- **k-Anonymity Filter ($k \ge 5$):** Aggregated metrics are suppressed if cohort size is less than 5 individuals.
- **DPDP Act 2023 Compliance:** Automated right-to-be-forgotten account purge, full JSON data export, and consent log tracking.

---

## 5. Security & Technical Constraints

### Prohibited Patterns
1. **No Paid Infrastructure:** Do NOT add Stripe, Razorpay, Twilio, SMS gateways, or paid analytics dependencies.
2. **No Mock Fallbacks in Production Routes:** API routes MUST query live database state or return explicit HTTP 404/422 status codes.
3. **No Unsanitized User Content:** All opportunity descriptions and rich text inputs MUST pass through DOMPurify HTML sanitization.
4. **No SSRF Vulnerabilities:** Ingestion preview endpoints MUST validate target URLs against private IP blocks (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `127.0.0.0/8`, `169.254.169.254`).
5. **No Secret Leakage:** Environment variables prefixed with `NEXT_PUBLIC_` MUST ONLY contain public configuration keys. All private keys (`GEMINI_API_KEY`, `FIREBASE_SERVICE_ACCOUNT_KEY`, `SUPABASE_SERVICE_ROLE_KEY`) MUST remain strictly server-side.

---

## 6. Verification & Quality Assurance Standards

Before approving any build artifact or release:
- **Build Cleanliness:** `compile_applet` (`next build`) MUST complete with 0 errors.
- **Lint Standards:** `lint_applet` (`eslint .`) MUST pass with 0 errors and 0 warnings.
- **Test Coverage:** All unit, integration, and security tests (`bun test`) MUST pass cleanly.

---
*MaukaLoop Architecture Team — Master AI Builder Specification*
