# MaukaLoop — Production Launch Readiness Checklist & Staged Rollout Plan

## 1. Launch Status Summary Across 14 Operational Domains

Status Legend:
- `[READY]` — Code implemented, verified locally (`bun test`), built (`npm run build`), and fully functional.
- `[NEEDS CONFIG]` — Code implemented & tested; awaiting live production API keys or domain injection.
- `[NOT VERIFIED]` — Requires post-deployment live provider verification once credentials are supplied.
- `[BLOCKED]` — Incomplete or failing gate (0 domains currently blocked).

| Operational Domain | Status | Key Verification / Requirements |
| :--- | :---: | :--- |
| **1. Authentication & Session** | `[READY]` | Google OAuth and Email OTP login implemented. Identity bridge links Firebase UID to PostgreSQL `public.profiles`. Mobile SMS OTP removed. |
| **2. Public Opportunity Discovery** | `[READY]` | Keyword search, 13 categories, 5 pillar filters, debounced search, and pagination verified (`discovery-engine.test.ts`). |
| **3. Student Passport & Eligibility** | `[READY]` | Deterministic eligibility evaluator (`evaluateHardOpportunityEligibility`), 4-state explanations, CGPA/degree/branch matching verified (`prompt24-eligibility-and-recommendations.test.ts`). |
| **4. Application Tracker & Calendar** | `[READY]` | 6 application stages (Bookmarked, Applied, Shortlisted, Interview, Accepted, Rejected), Kanban view, `.ics` calendar generation, and reminder sync verified. |
| **5. Organization Portal & Submissions** | `[READY]` | Multi-tenant organization dashboard, team role access (Owner, Admin, Editor, Viewer), and submission moderation queue verified (`organization-engine.test.ts`). |
| **6. Admin Console & CMS** | `[READY]` | RBAC permission matrix (Super Admin, Moderator, Verifier, Viewer), verification checklist, and append-only audit logging verified (`admin-engine.test.ts`). |
| **7. Supabase Database & Migrations** | `[READY]` | All 20 SQL migrations (`0001`–`0020`), 47 domain tables, 58 indexes, and forced RLS across 10 roles verified (`supabase-postgres.test.ts`). |
| **8. Backup & Disaster Recovery** | `[READY]` | Runbook created (`docs/DISASTER_RECOVERY_RUNBOOK.md`). Target RPO = 1h / RTO = 2h defined. Backup CLI scripts prepared. |
| **9. Multi-Channel Notifications** | `[NEEDS CONFIG]` | Code & templates ready (`notification-delivery-engine.ts`). In-App active. Awaiting `RESEND_API_KEY` / `VAPID_PRIVATE_KEY`. SMS & WhatsApp decommissioned. |
| **10. Ingestion Governance & AI** | `[READY]` | Extraction intelligence, India-specific normalization, 9-signal deduplication, material change detection, and SSRF guards verified (`prompt22-extraction-normalization-dedup.test.ts`). |
| **11. Background Scheduler** | `[READY]` | 6 worker jobs implemented with `CRON_WORKER_SECRET` authentication and idempotency keys (`prompt25-deadline-and-notifications.test.ts`). |
| **12. Production Monitoring** | `[READY]` | Uptime endpoint `/api/v1/health`, worker logs, dead letter queue monitoring, and PII-redacting structured logger verified (`prompt29-analytics-monitoring-metrics.test.ts`). |
| **13. Privacy & Student Consent** | `[READY]` | Granular notification consent controls, quiet hours (IST), right-to-data export, right-to-deletion (`/api/v1/users/me/delete`), and $k$-anonymity ($k \ge 5$) verified. |
| **14. SEO, Accessibility & Performance** | `[READY]` | Plus Jakarta Sans headings, Inter body, WCAG 2.2 AA keyboard navigation, `data-theme="light"` default, `sitemap.xml`, `robots.txt`, and zero ESLint errors verified. |

---

## 2. Staged Production Launch Plan

To guarantee a safe deployment, MaukaLoop follows a 4-stage rollout plan:

```
[Stage 1: Internal Verification] ──> [Stage 2: Limited Campus Beta] ──> [Stage 3: Controlled Public Launch] ──> [Stage 4: Post-Launch Operational Review]
        (Day 1)                                (Days 2 - 7)                         (Days 8 - 30)                            (Ongoing)
```

### Stage 1: Internal Technical Verification (Day 1)
- **Actions**:
  1. Apply migrations `0001`–`0020` to production Supabase database.
  2. Verify `/api/v1/health` returns status `healthy` with all 20 migrations applied.
  3. Verify Super Admin bootstrap using `SUPER_ADMIN_BOOTSTRAP_SECRET`.
  4. Perform test login via Google OAuth and Email OTP.
  5. Test creating an organization and submitting an opportunity in the moderation queue.
- **Exit Criteria**: 100% of health subsystem checks report `up` or `Implemented and deployed`.

### Stage 2: Limited Campus Beta (Days 2 – 7)
- **Target Audience**: 100 invited student beta testers from 3 partner engineering/degree colleges in Bengaluru & Delhi NCR.
- **Actions**:
  1. Invite beta students to complete Student Passport and test opportunity matching.
  2. Monitor first-party analytics for zero-result search terms and error rates.
  3. Test 7-day email digest generation and Web Push deadline reminders.
  4. Verify that no SMS or WhatsApp messages are dispatched or attempted.
- **Exit Criteria**: Zero critical security or data-isolation defects reported.

### Stage 3: Controlled Public Launch (Days 8 – 30)
- **Actions**:
  1. Enable search engine indexing (`robots.txt` and `sitemap.xml`).
  2. Announce public availability to student communities and campus T&P cells.
  3. Activate automated hourly worker cron triggers for freshness evaluation and deadline transitions.
  4. Open organization portal self-registration for verified hiring partners.
- **Exit Criteria**: Stable uptime (>99.9%), zero unhandled backend exceptions.

### Stage 4: Post-Launch Operational Review (Ongoing)
- **Actions**:
  1. Weekly review of dead letter queues and ingestion source reliability.
  2. Monthly review of $k$-anonymized student search analytics to identify missing opportunity categories.
  3. Quarterly security audit of RLS policies, admin role assignments, and storage access logs.

---

## 3. Explicit Launch Declarations

1. **Zero Payment Collection**: No payment gateway (Stripe, Razorpay, Cashfree) is active at launch. Scholar Pro and Campus Partner tiers are exploratory waitlists; no credit card or banking data is requested or collected.
2. **Zero Student Data Sales**: Student resumes, contact details, and Passport answers are strictly never sold or shared with commercial recruiters.
3. **Decommissioned Channels**: SMS and WhatsApp channels are 100% decommissioned and removed from active pipelines.
