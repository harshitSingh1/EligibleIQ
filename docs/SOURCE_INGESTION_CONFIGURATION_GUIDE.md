# MaukaLoop — Opportunity Source Registry & Ingestion Engine Configuration Guide (Prompt 21)

This production operations guide covers end-to-end administration of the **MaukaLoop Opportunity Source Registry and Data Ingestion Engine** across all 7 legitimate acquisition methods (`official_api`, `authorized_partner_feed`, `permitted_public_web_crawler`, `rss_atom_feed`, `manual_submission`, `organization_portal_submission`, and `admin_created`).

---

## 1. How to Register a New Source

1. Sign in as a `super_admin` or `admin` (`sharshitsingh007@gmail.com`) and open `/admin` -> **Sources** -> **Source Registry** tab (or `POST /api/v1/admin/sources` with `action: "register_source"`).
2. Provide the required Source Registry fields:
   - `name`: Official title of the source portal or feed.
   - `sourceCategory`: One of the 6 configurable taxonomy categories (`official_government_ministry`, `official_university_research_institute`, `official_corporate_foundation_csr`, `authorized_partner_feed`, `verified_organizer_portal`, `public_rss_structured_feed`).
   - `ingestionMethod`: Acquisition method (`official_api`, `authorized_partner_feed`, `permitted_public_web_crawler`, `rss_atom_feed`, `manual_submission`, `organization_portal_submission`, `admin_created`).
   - `officialWebsiteUrl` and `sourceEndpointUrl`: Must share the canonical domain or be explicitly listed in `allowedDomains`. URL shorteners (`bit.ly`, `tinyurl.com`, `t.co`, etc.) and private/internal IPs are blocked automatically.
   - `permissionStatus` and `permissionBasis`: Document the legal/technical basis for ingestion.
3. Newly registered sources are created in `Draft` or `Pending Verification` state and **cannot** execute automated background sync jobs until verified.

---

## 2. How to Verify a Source

Before transitioning a source to `Active`, a reviewer must complete the verification checklist (`POST /api/v1/admin/sources` with `action: "verify_and_activate_source"`):

1. **Domain & Redirect Verification**: Confirm `sourceEndpointUrl` resolves within `canonicalDomain` or `allowedDomains` with no suspicious third-party redirect.
2. **Duplicate Source Check**: Confirm no existing registered source already uses the same canonical endpoint URL or title.
3. **API / Partner Authorization Evidence**: If `ingestionMethod` is `official_api` or `authorized_partner_feed`, at least one official API documentation or partner agreement URL must be recorded in `evidenceUrls`.
4. **Robots & Terms Compliance**: If `ingestionMethod` is `permitted_public_web_crawler`, `robotsTxtStatus` must be verified as `"permitted"`.
5. Click **Verify & Activate** in the Source Registry UI (or invoke `verify_and_activate_source`). Every transition is recorded in the append-only `public.source_audit_history` table.

---

## 3. How to Configure an Official API Connector (`official_api`)

1. Register and verify the source with `ingestionMethod: "official_api"` and `permissionStatus: "explicit_api_terms"` or `"partner_agreement"`.
2. Store any partner/API key in a **server-only** environment variable (e.g., `PARTNER_OPPORTUNITY_API_KEY`). **Never** prefix connector secrets with `NEXT_PUBLIC_`, and never store raw API keys in public database columns.
3. Update the connector configuration via `POST /api/v1/admin/sources` (`action: "update_connector_config"`):
   ```json
   {
     "action": "update_connector_config",
     "connectorConfig": {
       "id": "cfg-src-partner-api",
       "sourceId": "src-partner-api",
       "connectorType": "official_api",
       "authMode": "bearer_env_ref",
       "secretEnvVarName": "PARTNER_OPPORTUNITY_API_KEY",
       "endpointUrl": "https://api.partner.example.org/v1/opportunities",
       "httpMethod": "GET",
       "paginationConfig": { "mode": "cursor", "maxPages": 5, "cursorParam": "cursor" },
       "fieldMapping": {
         "itemsArrayPath": "items",
         "externalIdField": "id",
         "titleField": "title",
         "organizationField": "organization",
         "deadlineField": "applicationDeadline",
         "detailUrlField": "url"
       },
       "isEnabled": true
     }
   }
   ```

---

## 4. How to Configure an RSS / Atom Feed Connector (`rss_atom_feed`)

1. Set `ingestionMethod: "rss_atom_feed"`, `connectorType: "rss_atom_feed"`, and `permissionStatus: "public_rss_feed"`.
2. Provide the feed XML URL in `sourceEndpointUrl`.
3. The `RssAtomFeedConnector` automatically:
   - Enforces `validateXmlFeedSafety()` to block `<!ENTITY` (XXE) and external DTD (`SYSTEM`/`PUBLIC`) attacks.
   - Parses both RSS 2.0 (`<item>`) and Atom (`<entry>`) feeds.
   - Stores and sends `ETag` and `Last-Modified` checkpoints in `public.source_sync_checkpoints` so unchanged feeds return `304 Not Modified` without creating duplicate raw records.

---

## 5. How to Configure a Permitted Public-Web Crawler Source (`permitted_web_crawler`)

1. Set `ingestionMethod: "permitted_public_web_crawler"`, `permissionStatus: "robots_txt_permitted"`, and `robotsTxtStatus: "permitted"`.
2. Configure `crawlPolicy` in `source_connector_configs`:
   - `maxDepth`: `1` (single notice board or listing page).
   - `maxResponseBytes`: `524288` (512 KB cap).
   - `requireRobotsTxt`: `true`.
3. **Strict Guardrails**:
   - The crawler validates every target URL with `validateSafeIngestionUrl()` (blocking `localhost`, `127.0.0.0/8`, `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`, `169.254.0.0/16` cloud metadata, IPv6 private ranges, and non-allowlisted domains).
   - The crawler strips all `<script>` and `<style>` tags and refuses to bypass login walls, paywalls, CAPTCHAs, or Cloudflare challenges.

---

## 6. How to Record Permission Basis and `robots.txt` Compliance

- Every source record in `public.opportunity_sources` stores:
  - `permission_status`: `'explicit_api_terms' | 'partner_agreement' | 'public_rss_feed' | 'robots_txt_permitted' | 'organization_self_submitted' | 'prohibited_or_unverified'`
  - `permission_basis`: Human-readable citation of the terms of service, public syndication policy, or partner agreement.
  - `robots_txt_status`: `'permitted' | 'disallowed' | 'not_applicable' | 'unreachable' | 'unverified'`
  - `attribution_requirement`: Required attribution string copied into `public.opportunity_provenance`.
- If a source's `robots.txt` changes to disallow `MaukaLoopBot` or `*`, the connector aborts with `errorClassification: "robots_disallowed"` and does not scrape the page.

---

## 7. How to Configure Polling Intervals and Rate Limits

- Per-source polling and rate controls are stored on `public.opportunity_sources`:
  - `polling_interval_minutes`: Minimum `5` minutes, default `720` minutes (12 hours).
  - `rate_limit_per_minute`: Default `6`–`10` requests/minute.
  - `timeout_ms`: Default `8000` ms.
  - `max_records_per_run`: Default `100` records per sync job.

---

## 8. How to Trigger a Manual Sync Job

- **Via Admin Console UI**: Go to `/admin` -> **Sources** -> **Source Registry** tab and click **Run Sync Job** next to any `Active` source.
- **Via REST API**:
  ```bash
  curl -X POST https://ais-dev-ocivh62xmxlvqmap2au2uk-61586131024.asia-east1.run.app/api/v1/admin/ingestion \
    -H "Content-Type: application/json" \
    -H "Authorization: Bearer <ADMIN_ACCESS_TOKEN>" \
    -d '{"action":"trigger_source_sync_job","sourceId":"src-drdo-rac","idempotencyKey":"manual-drdo-20261105"}'
  ```

---

## 9. How to Configure Scheduled Background Ingestion

- Scheduled Cloud Run Jobs / Cloud Scheduler triggers call `POST /api/v1/admin/ingestion` or `POST /api/v1/admin/workers` with the header `x-cron-worker-secret: <CRON_WORKER_SECRET>`.
- Each sync job acquires a per-source worker lease (`worker_lease_owner`, `lease_expires_at`) and enforces `idempotency_key` uniqueness so overlapping or retried cron invocations never duplicate records.

---

## 10. How to Review Discovered Opportunities

1. Open `/admin` -> **Sources** -> **Discovery Review Queue** tab.
2. Every discovered opportunity, Organization Portal submission, or partner feed entry starts in `queueState: "Pending Review"` and `verificationState: "Unverified"`.
3. Reviewers can step through the 6-state verification model (`Unverified` -> `Source Checked` -> `Eligibility Checked` -> `Deadline Checked` -> `Fully Reviewed` -> `Rejected`).
4. If an opportunity has an ambiguous or missing deadline (`deadline: "Unknown (Needs Review)"`), publication is blocked until the reviewer supplies a confirmed deadline from the official circular.

---

## 11. How to Resolve Duplicate Candidates & Recurring Cycles

- The 5-stage deduplication engine evaluates:
  1. `stage_1_exact_url`
  2. `stage_2_canonical_url`
  3. `stage_3_provider_record_id`
  4. `stage_4_normalized_title_and_org`
  5. `stage_5_similarity_score`
- **Recurring Cycle Separation**: When the same organization publishes a new annual cohort (e.g., `2027` vs `2026`), the pipeline classifies it as `recurring_new_cycle` (`reviewType: "recurring_cycle_separation"`) so historical or active cycles are never overwritten.
- **Cross-Source Conflicts**: When a third-party source conflicts with a verified official source on deadline or compensation, the conflict is highlighted in `fieldConflicts` and verified fields are preserved.

---

## 12. How to Handle Degraded or Failing Sources

- Transient HTTP/network failures increment `consecutiveFailures` and schedule exponential backoff retries (`nextRetryAt`).
- After `3` consecutive failures, the source transitions from `Active` to `Degraded` (`healthStatus: "failing"`), and exhausted jobs enter `status: "dead_letter"`.
- **Single-Failure Safety Rule**: A single failed fetch never marks existing published opportunities as closed or expired; existing verified fields remain intact with a freshness indicator.
- Once upstream availability is restored, an admin can click **Resume Active** or run a verification sync to return the source to `Active`.

---

## 13. Required Environment Variables and Secrets

| Variable Name | Scope | Purpose |
| :--- | :--- | :--- |
| `SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_URL` | Server & Client | Supabase project URL for PostgreSQL & Auth |
| `SUPABASE_SERVICE_ROLE_KEY` | **Server-Only** | Privileged PostgreSQL ingestion & worker writes |
| `GEMINI_API_KEY` | **Server-Only** | Optional controlled structured extraction assistant (`gemini-3.8-flash`) |
| `CRON_WORKER_SECRET` | **Server-Only** | Authenticates scheduled background ingestion worker triggers |
| `FIREBASE_SERVICE_ACCOUNT_KEY` | **Server-Only** | Firebase Admin SDK credentials for `maukaloop` |
