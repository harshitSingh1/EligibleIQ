# MaukaLoop — Prompt 26: Search, Filtering, SEO & Public Discovery Engine

## 1. Executive Summary & Objective
Prompt 26 equips MaukaLoop with fast, indexed opportunity search, multi-faceted filtering, stable public routes, and search-engine-friendly metadata without requiring visitor sign-in. Visitors can freely discover, search, filter, and inspect verified opportunities and organizations, while personal actions (saving, application tracking, custom reminder schedules, and private Student Passport synchronization) remain safely authenticated.

---

## 2. Architecture & Public Routes

### 2.1 Public URL Structure
- `/`: Main interactive Opportunity Radar with URL-persisted search parameters (`?q=`, `?category=`, `?location=`, `?education=`, `?sort=`, etc.) and instant restoration across page refreshes and browser history navigation.
- `/opportunities/[id]` or `/opportunities/[slug]`: Server-rendered, search-engine-friendly public opportunity landing page with unique metadata, canonical links, verified deadlines, eligibility criteria, official source references, and direct application links.
- `/organizations/[slug]`: Public organization profile directory displaying verified institutional details, active published opportunities, and corporate/university verification credentials.
- `/campaigns/[slug]`: Public campaign landing page for verified hiring/scholarship cohorts.
- `/sitemap.xml` (`/app/sitemap.ts`): Dynamic Next.js sitemap including the root discovery hub, verified organization directories, and all active published opportunities.
- `/robots.txt` (`/app/robots.ts`): Directs search engines to index public opportunity and organization routes while explicitly disallowing internal administrative routes (`/admin`, `/organization`), user settings (`/settings`), backend API routes (`/api/*`), and authentication routes (`/auth/*`).

### 2.2 Strict Publication & Safety Boundaries
Public discovery and search engines are strictly isolated from internal or unverified data:
1. **Unpublished Record Exclusion**: Opportunities with status other than `'published'` or in lifecycle states `rejected`, `needs_review`, `discovered`, `extracted`, or `archived` are never indexed, searchable, or accessible via public URLs (returning HTTP 404).
2. **Demo Fixture Isolation**: Synthetic ingestion test fixtures marked with `isDemoData: true` are excluded from search, sitemaps, and public detail pages.
3. **Internal Moderation Sanitization**: Reviewer notes (`privateReviewerNotes`, `internalModerationChecklist`), representative personal emails/phone numbers, and administrative audit trails are stripped prior to rendering.

---

## 3. Fast, Useful Search & Filtering Engine

### 3.1 Tokenized, Case-Insensitive & Typo-Tolerant Search
Implemented in `lib/seo/public-discovery-engine.ts`:
- Tokenizes queries into normalized terms.
- Performs weighted field matching: Title (40 pts) > Organization (30 pts) > Required Skills (25 pts) > Category (20 pts) > Location (15 pts) > Summary (10 pts).
- Prefix and substring tolerance (>= 3 chars) allows matching terms like "intern" to "internships" or "python" to "Python & ML".
- Integrates seamlessly with PostgreSQL full-text search tsvector and B-tree text pattern indexes in migration `0017`.

### 3.2 Advanced Filters & Facets
Supports compact, responsive multi-select and toggle facets:
- **Opportunity Category & Pillars**: Career & Internships, Financial Aid & Grants, Academic Research, Competitions & Challenges, Government & Exams.
- **Education Level & Degree**: Undergraduate, Postgraduate, Recent Graduate, Doctoral / PhD; B.Tech, M.Tech, MCA, MBA, B.Sc, etc.
- **Graduation Batches**: Class of 2025, 2026, 2027, 2028, etc.
- **Location & Work Mode**: Remote, Hybrid, On-site, and city-level queries.
- **Skills & Focus Areas**: Technology tags (e.g. React, Python, C++, Robotics, VLSI).
- **Compensation & Funding**: Paid only toggle, minimum monthly stipend in INR (e.g. >= ₹20,000/mo), Scholarships & Grants, Hackathon Prize Pools.
- **Application Deadline State**: Closing within 24h, closing within 7 days, closing within 30 days, rolling applications, and confirmed dates.
- **Verification Trust State**: Officially verified sources only.

---

## 4. Schema.org Structured Data (JSON-LD) & SEO Standards

In strict accordance with the `applet-seo` guidelines and truthful data standards:
- **JobPosting** (for Internships, Jobs, Apprenticeships): Includes title, description, hiringOrganization, employmentType (`INTERN`, `FULL_TIME`), jobLocation, directApply: true, and baseSalary when a numerical monetary amount genuinely exists.
- **Event** (for Hackathons and Competitions): Includes eventAttendanceMode (`OnlineEventAttendanceMode` vs `OfflineEventAttendanceMode`), eventStatus, organizer, and dates.
- **EducationalOccupationalProgram** (for Fellowships, Scholarships, Research): Includes provider, applicationDeadline, and educationalProgramMode.
- **Organization** (for Organization Profiles): Includes name, legalName, officialWebsite, and locality.
- **Truthful Data Guarantee**: MaukaLoop never invents salaries, reviews, ratings, or deadline dates. When compensation is unpaid or unspecified, no fake salary is published in JSON-LD.

---

## 5. PostgreSQL Migration 0017 Summary

Added additive migration `/supabase/migrations/0017_search_filtering_seo_and_public_discovery.sql`:
1. `search_tsv` stored generated `tsvector` column and GIN index on `public.opportunities` (`setweight` on title 'A', provider_name 'B', summary 'C', description 'D').
2. Lowercase text pattern B-tree indexes (`lower(title) text_pattern_ops`, `lower(provider_name) text_pattern_ops`) for rapid prefix and case-insensitive discovery.
3. Multi-column composite index `idx_opportunities_public_discovery_filters` on `(status, category_slug, location_mode, deadline_at ASC)`.
4. `search_tsv` stored generated `tsvector` column and GIN index on `public.organizations`.
5. Lowercase text pattern B-tree index on `public.organizations(lower(name) text_pattern_ops)` and lookup index `idx_organizations_slug_verified`.

---

## 6. Verification & Test Coverage

### Test Suites Passed:
- `lib/seo/__tests__/prompt26-search-seo-public-discovery.test.ts`: **7/7 tests pass (41 assertions)**
- `lib/database/__tests__/supabase-postgres.test.ts`: **7/7 tests pass (230 assertions)** across all 17 migrations (0001–0017)
- `lib/tracker/__tests__/prompt25-deadline-and-notifications.test.ts`: **10/10 tests pass (80 assertions)**
- `lib/passport/__tests__/prompt24-eligibility-and-recommendations.test.ts`: **14/14 tests pass (147 assertions)**
- `lib/ingestion/__tests__/prompt23-verification-and-quality.test.ts`: **10/10 tests pass (83 assertions)**
- **Total**: 48 test suites, 0 failures, 581 expect() calls.
