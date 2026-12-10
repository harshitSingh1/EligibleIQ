# EligibleIQ 2.0 — API Contracts, Security & Reliability (Prompt 01B.08D)

This document provides the authoritative inventory, security classification, authorization model, payload limits, rate limiting, and request/response contracts for all API endpoints implemented in EligibleIQ 2.0.

---

## 1. API Classification & Authorization Architecture

EligibleIQ APIs are classified into six distinct security tiers:

1. **Public (`public`)**: Read-only discovery endpoints. Require no authentication. Cached with short TTLs or served fresh via read-only Firestore public projections (`/publicOpportunities`).
2. **Authenticated Personal (`student`)**: User-scoped student workspace endpoints (`/api/v1/users/me/*`, `/api/v1/notifications`). Require verified Firebase ID Token or valid Supabase session cookie (`HttpOnly; Secure; SameSite=None`), verified email, and strict resource ownership (`recipientUid === auth.identity.uid` or `studentUid === auth.identity.uid`).
3. **Organization-Scoped (`organization`)**: Tenant administration endpoints (`/api/v1/organizations/[id]/*`). Require verified authentication, verified email, and active organization membership (`owner`, `admin`, `editor`, or `viewer`) verified via authoritative database role checks.
4. **Administrative (`admin`)**: Super-admin and platform administration endpoints (`/api/v1/admin/*`). Require verified authentication, active platform admin record in `/admins/{uid}`, and specific RBAC permission grants (`view_opportunities_cms`, `publish_opportunity`, `manage_platform_admins`, etc.).
5. **Internal Worker / Scheduler (`worker`)**: Server-to-server operational trigger routes (`/api/v1/admin/workers`, `/api/v1/admin/ingestion`). Require a strong server-only `CRON_WORKER_SECRET` or timing-safe scheduler authorization (`authorizeScheduler`).
6. **Provider Webhook (`webhook`)**: Inbound event delivery routes (`/api/v1/notifications/webhooks/[provider]`). Require cryptographic signature verification (HMAC-SHA256 / provider-specific headers) against configured secrets (`RESEND_WEBHOOK_SECRET`, `SENDGRID_WEBHOOK_SECRET`).

---

## 2. Endpoint Inventory & Specification Matrix

| Endpoint Route | Classification | Method | Auth Requirement | Payload Limit | Idempotency / Rate Limit | Description |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `/api/v1/health` | Public | GET | None | 16 KB | Global Rate Limit | Liveness and configuration health check. |
| `/api/v1/opportunities` | Public / Student | GET / POST | None (GET) / Verified Student (POST) | 64 KB (POST) | Rate Limited | Public discovery catalogue (GET) and student submission for review (POST). |
| `/api/v1/opportunities/[id]` | Public | GET | None | 16 KB | Global Rate Limit | Retrieve single public opportunity projection. |
| `/api/v1/auth/session` | Authenticated | GET / POST / DELETE | Session Cookie / Bearer | 32 KB | Strict CSRF / Rate Limit | Inspect, refresh, or revoke server authentication session. |
| `/api/v1/users/me` | Authenticated | GET / PATCH | Verified Student | 64 KB | Rate Limited | Retrieve or update student profile and Passport. |
| `/api/v1/users/me/applications` | Authenticated | GET / POST / DELETE | Verified Student | 64 KB | Rate Limited | Manage student tracker applications with tombstone protection. |
| `/api/v1/users/me/export` | Authenticated | POST | Verified Student | 32 KB | Rate Limited | Authoritative export of all account-owned data. |
| `/api/v1/users/me/delete` | Authenticated | POST | Verified Student | 32 KB | Rate Limited | Durable cascading account deletion. |
| `/api/v1/notifications` | Authenticated | GET / PATCH | Verified Student | 32 KB | Rate Limited | List unread/read notifications, mark read, or dismiss. |
| `/api/v1/organizations` | Organization | GET / POST | Verified User | 64 KB | Rate Limited | List or register tenant organizations. |
| `/api/v1/organizations/[id]/*` | Organization | GET / POST / PATCH | Active Org Member | 64 KB | Rate Limited | Tenant profile, membership, campaign, and verification management. |
| `/api/v1/admin/*` | Administrative | GET / POST / PATCH | Platform Admin (RBAC) | 128 KB | Rate Limited | CMS moderation, source registry, taxonomy, and admin role provisioning. |
| `/api/v1/admin/workers` | Internal Worker | POST | `CRON_WORKER_SECRET` | 32 KB | Job-window Idempotency | Durable background worker execution and freshness checks. |
| `/api/v1/notifications/webhooks/[provider]` | Webhook | POST | HMAC Signature | 256 KB | Signature Verification | Provider delivery status receipts. |

---

## 3. Security Hardening & Reliability Guarantees

- **Payload Boundedness**: All request bodies are consumed via `parseBoundedJsonBody` with strict byte caps (default 256 KB, smaller for sensitive routes), rejecting oversized payloads with `413 PAYLOAD_TOO_LARGE`.
- **Client Spoofing Prevention**: `sanitizeUntrustedClientClaims` strips any client-supplied actor identifiers (`uid`, `userId`, `role`, `isAdmin`, `permissions`), ensuring backend authorization is derived strictly from verified server-side identity tokens.
- **Idempotency & Rate Limiting**: State-mutating endpoints enforce sliding-window rate limits and actor-scoped, payload-fingerprinted idempotency stores preventing duplicate processing or conflicting retries.
- **Error Hygiene**: All error responses return standardized envelopes (`{ success: false, error: { code, message, details? }, meta: { requestId, timestamp } }`) with private `Cache-Control: no-store` headers and zero raw stack trace leakage.
