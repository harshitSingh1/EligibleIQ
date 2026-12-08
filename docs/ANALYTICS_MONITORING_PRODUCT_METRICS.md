# MaukaLoop — First-Party Analytics, Monitoring & Product Metrics Documentation
**Milestone:** Prompt 29  
**Version:** 2026.1  
**Infrastructure Policy:** Free / Low-Cost (Strict Zero Paid Telemetry, SMS & WhatsApp Decommissioned)

---

## 1. Executive Summary & Architectural Decisions

MaukaLoop is deployed under a **strict free/low-cost infrastructure budget**. To eliminate recurring external vendor costs and uphold stringent student data privacy:
1. **100% First-Party Telemetry**: Replaces third-party trackers (Google Analytics, Mixpanel, Datadog) with a local PostgreSQL / Supabase append-only event schema (`public.analytics_events`, `public.ingestion_health_logs`, `public.system_health_snapshots`).
2. **Decommissioned Channels**: **SMS** (Indian DLT/TRAI) and **WhatsApp** (Meta Business Cloud API) have been formally decommissioned from active functionality. No SMS or WhatsApp credentials or gateways are configured or required.
3. **Supported Notification Channels**:
   - **In-App Notifications**: Real-time timeline inside Dashboard, Drawer, and Tracker.
   - **Browser Web Push**: VAPID service worker push subscriptions (`public/service-worker.js`).
   - **Transactional Email**: Resend or SendGrid API with cryptographic webhook delivery receipts.
   - **Authentication**: Email OTP and Google OAuth.
4. **Privacy-by-Design**: Strict PII stripping, query obfuscation, daily rotating session hashes (no device/canvas fingerprinting), and **$k$-Anonymity ($k \ge 5$)** cohort suppression.

---

## 2. Event Taxonomy & Schema

First-party events are stored in `public.analytics_events` (Migration `0019`):

| Event Type | Category | Description | Permitted Metadata |
| :--- | :--- | :--- | :--- |
| `public_discovery_view` | Discovery | Public catalog impression | `category`, `workMode`, `location` |
| `opportunity_search` | Search | Opportunity search executed | `hasQuery`, `queryLength`, `resultsCount`, `category` |
| `filter_applied` | Discovery | Filter facet toggled | `filterKey`, `filterValue`, `activeCount` |
| `opportunity_viewed` | Discovery | Opportunity drawer opened | `opportunityId`, `category`, `deadlineState` |
| `opportunity_saved` | Tracker | Opportunity saved to student tracker | `opportunityId`, `category` |
| `opportunity_unsaved` | Tracker | Opportunity removed from saved | `opportunityId` |
| `collection_created` | Tracker | Student curated collection created | `collectionId`, `itemCount` |
| `tracker_stage_changed` | Tracker | Opportunity stage updated (Applied, Interviewing) | `opportunityId`, `fromStage`, `toStage` |
| `application_started` | Application | Outbound application link initiated | `opportunityId`, `urlDomain` |
| `student_onboarding_started` | Passport | Student initiated Hero Passport | `source` (`hero`, `modal`) |
| `student_onboarding_completed` | Passport | Core passport requirements met | `completionTimeSeconds` |
| `passport_field_completed` | Passport | Section completed | `section` (`core_profile`, `preferences`) |
| `eligibility_evaluated` | Matching | Match engine computed compatibility | `opportunityId`, `eligibilityStatus` |
| `recommendation_viewed` | Matching | Opportunity card recommended | `opportunityId`, `matchScore` |
| `reminder_created` | Notification | Reminder scheduled in outbox | `channel` (`in_app`, `email`, `push`) |
| `notification_clicked` | Notification | Student interacted with notification | `channel`, `category` |
| `digest_opened` | Notification | Email digest link opened | `digestType` (`weekly`, `closing_soon`) |
| `org_registered` | Organization | Organizer registered for account | `orgType` |
| `opportunity_submitted` | Organization | Organizer submitted listing | `submissionId`, `category` |
| `opportunity_approved` | Moderation | Admin approved submission | `opportunityId`, `reviewerUid` |
| `opportunity_published` | Moderation | Opportunity moved to live catalog | `opportunityId`, `sourceType` |
| `opportunity_expired` | Moderation | Deadline passed / listing archived | `opportunityId`, `expiredAt` |

### Prohibited Fields (Never Recorded)
The sanitizer (`sanitizeAnalyticsProperties`) drops any occurrence of:
- Personal Identifiable Information (PII): `email`, `phone`, `password`, `address`, `pincode`.
- Academic & Sensitive Attributes: `cgpa`, `percentage`, `backlogs`, `income`, `caste`, `notes`, `resume_text`.
- Raw Search Queries: Raw strings are converted to `queryLength` and `hasQuery` booleans to prevent deanonymization.
- Authentication Secrets: `token`, `access_token`, `refresh_token`, `secret`.

---

## 3. Product & Business Metric Formulas

$$\text{Active Unique Users} = |\text{Unique Authenticated UIDs} \cup \text{Unique Daily Session Hashes}|$$

$$\text{Guest-to-Authenticated Ratio} = \frac{\text{Guest Sessions}}{\text{Guest Sessions} + \text{Authenticated Sessions}}$$

$$\text{View-to-Save Conversion Rate (\%)} = \left(\frac{\text{Unique Opportunity Saves}}{\text{Unique Opportunity Views}}\right) \times 100$$

$$\text{Save-to-Apply Conversion Rate (\%)} = \left(\frac{\text{Unique Applications Initiated}}{\text{Unique Opportunity Saves}}\right) \times 100$$

$$\text{Zero-Result Search Rate (\%)} = \left(\frac{\text{Searches Returning 0 Results}}{\text{Total Searches Executed}}\right) \times 100$$

$$\text{Onboarding Completion Rate (\%)} = \left(\frac{\text{Onboarding Completed Events}}{\text{Onboarding Started Events}}\right) \times 100$$

$$\text{Notification Interaction Rate (\%)} = \left(\frac{\text{Notification Clicked} + \text{Digest Opened}}{\text{Total Notifications Delivered}}\right) \times 100$$

---

## 4. Privacy Safeguards & $k$-Anonymity Enforcement

1. **$k$-Anonymity ($k \ge 5$)**:
   - Any demographic or cohort aggregation (e.g. popular categories, locations, degrees) with fewer than 5 unique students is suppressed or grouped under "Other (<5)".
   - This mathematically prevents re-identifying minority student populations in niche institutions or specializations.
2. **Ephemeral Guest Session Hashing**:
   - `generateEphemeralSessionHash(sessionId)` computes a truncated SHA-256 hash using a daily rotating salt: `SHA256(YYYY-MM-DD + sessionId + salt)[0:16]`.
   - Prevents multi-day student tracking or cross-site profiling.
3. **Prompt 28 Non-Essential Analytics Opt-Out**:
   - When a student opts out of non-essential analytics in their Settings privacy panel, `allowNonEssentialAnalytics: false` halts first-party telemetry collection.
4. **Independent In-App State**:
   - In-app notification timelines and application trackers continue to function locally even when external telemetry is paused.

---

## 5. Ingestion Health & Source Governance Monitoring

Source synchronization health is calculated from real worker jobs (`public.source_sync_jobs` and `public.ingestion_health_logs`):

1. **Pipeline Funnel**:
   - `Raw Discovered` $\rightarrow$ `Normalized Canonical` $\rightarrow$ `Deduplicated` $\rightarrow$ `Sent to Review Queue`.
2. **Failure Metrics**:
   - Ingestion Job Failure Rate: $\frac{\text{Failed Sync Jobs}}{\text{Total Sync Jobs}} \times 100$.
   - Average Job Duration (latency in milliseconds).
3. **Error Categorization**:
   - `http_error`: 403, 404, 500 status codes.
   - `timeout`: Network socket timeouts.
   - `dns_failure`: `ENOTFOUND` or domain resolution issues.
   - `schema_mismatch`: Unparsable HTML/RSS structure.
   - `rate_limit`: 429 Too Many Requests.
4. **Source Health States**:
   - `healthy`: Recent successful sync, failure rate $< 10\%$.
   - `warning`: Paused source or failure rate between $10\% - 50\%$.
   - `critical`: Degraded source or failure rate $> 50\%$.

---

## 6. Notification Delivery & Operational Monitoring

| Channel | Operational Status | Active Provider | Notes |
| :--- | :--- | :--- | :--- |
| **In-App** | `Active` | Internal Notification Timeline | 100% operational; displays in Dashboard and Drawer. |
| **Email** | `Active / Awaiting Key` | Resend / SendGrid API | Queues in outbox; dispatches when `RESEND_API_KEY` is provisioned. |
| **Web Push** | `Opt-In Supported` | VAPID Service Worker | Registered via `/public/service-worker.js`. |
| **SMS** | **DECOMMISSIONED** | *None* | Decommissioned under low-cost policy. All dispatch calls rejected with `CHANNEL_DECOMMISSIONED`. |
| **WhatsApp** | **DECOMMISSIONED** | *None* | Decommissioned under low-cost policy. All dispatch calls rejected with `CHANNEL_DECOMMISSIONED`. |

---

## 7. Database Migration & RLS Security

- **Migration**: `0019_first_party_analytics_and_monitoring.sql`.
- **Database Tables**:
  - `public.analytics_events`: Stores append-only privacy-safe event logs.
  - `public.ingestion_health_logs`: Stores source sync run telemetry and error classifications.
  - `public.system_health_snapshots`: Stores background worker execution states and outbox metrics.
- **Row-Level Security (RLS)**:
  - `anon` and `authenticated` roles can `INSERT` analytics events via `/api/v1/analytics/events`.
  - `SELECT` and `ADMIN` operations on analytics, ingestion health, and system snapshots are restricted strictly to users with `primary_role = 'admin'` via `public.app_current_firebase_uid()`.
