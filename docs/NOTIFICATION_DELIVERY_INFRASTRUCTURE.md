# MaukaLoop — Notification Delivery Infrastructure & India Compliance (Prompt 27)

This document specifies MaukaLoop’s production notification delivery infrastructure across **Email, SMS, Web Push, and WhatsApp**, integrated with the Prompt 25 notification engine and PostgreSQL outbox.

---

## 1. Provider Adapter Architecture

MaukaLoop employs a modular, decoupled provider adapter pattern (`lib/notifications/notification-delivery-engine.ts`):

| Channel | Supported Providers | Verification & Compliance Status |
| :--- | :--- | :--- |
| **Email** | Resend, SendGrid, SMTP | Cryptographic HMAC webhook verification, suppression lists, bounce handling. |
| **SMS** | MSG91, Kaleyra, Airtel IQ | **TRAI / DLT Mandatory Enforcement**: Requires approved Principal Entity ID, registered 6-char Header (e.g. `MAUKAL`), and approved Content Template ID. |
| **Web Push** | VAPID Service Worker Push | Browser Push API using RFC 8292 VAPID keys and `/public/service-worker.js`. |
| **WhatsApp** | Official Meta WhatsApp Business Cloud API | Enforces explicit opt-in consent and pre-approved WhatsApp message templates outside the 24-hour customer window. |

---

## 2. Environment Variables & Secret Isolation

All provider secrets must remain server-side only in `.env` (never prefixed with `NEXT_PUBLIC_`):

```bash
# ============================================================================
# MULTI-CHANNEL NOTIFICATION DELIVERY INFRASTRUCTURE
# ============================================================================
TRANSACTIONAL_EMAIL_FROM="notifications@maukaloop.in"
RESEND_API_KEY=""
RESEND_WEBHOOK_SECRET=""
SENDGRID_API_KEY=""

# India TRAI / DLT Registered SMS Configuration
DLT_SMS_PROVIDER="unconfigured" # Options: 'msg91' | 'kaleyra' | 'airtel_iq' | 'custom_dlt'
DLT_SMS_API_KEY=""
DLT_PRINCIPAL_ENTITY_ID=""       # Mandatory TRAI Registration ID (e.g. 1701xxxxxxxxxxxx)
DLT_SENDER_HEADER="MAUKAL"      # Approved 6-char sender header
DLT_SMS_WEBHOOK_SECRET=""

# Web Push (VAPID Keys for Service Worker Delivery)
NEXT_PUBLIC_VAPID_PUBLIC_KEY="" # Public VAPID key shared with browser
VAPID_PRIVATE_KEY=""             # Server-only private key
VAPID_SUBJECT="mailto:security@maukaloop.in"

# WhatsApp Business Platform Cloud API
WHATSAPP_PHONE_NUMBER_ID=""
WHATSAPP_WABA_ID=""
WHATSAPP_ACCESS_TOKEN=""
WHATSAPP_WEBHOOK_VERIFY_TOKEN=""
WHATSAPP_WEBHOOK_SECRET=""

NOTIFICATION_MAX_RETRIES="4"
NOTIFICATION_BASE_BACKOFF_MS="2000"
```

---

## 3. Truthful Delivery Lifecycle & State Transitions

MaukaLoop **never simulates fake external delivery** or treats gateway acceptance as final proof of delivery:

```
[Trigger Event]
       │
       ▼
[Durable Outbox: status = 'queued']
       │
       ▼
[Authorization Check] ──(Quiet Hours / No Opt-In)──► [status = 'suppressed']
       │
   (Authorized)
       │
       ▼
[Provider Dispatch] ──(Awaiting API Credentials)──► [status = 'awaiting_credentials']
       │
   (Configured)
       │
       ├─► [Provider Accepts] ──────► [status = 'accepted']
       │                                     │
       │                                 (Webhook)
       │                                     │
       │                                     ▼
       │                             [status = 'delivered']
       │
       └─► [Provider Rejects / 5xx] ──► [status = 'retrying' with exponential backoff]
                                             │
                                     (Max Retries Exceeded)
                                             │
                                             ▼
                                     [status = 'permanently_failed' / dead-letter]
```

---

## 4. India-Specific Regulatory Safeguards

### 4.1 TRAI / DLT SMS Enforcement
1. **Mandatory Registration Check**: Any attempt to dispatch SMS without a valid DLT Principal Entity ID or Content Template ID is intercepted and failed before hitting any network API (`DLT_COMPLIANCE_ERROR`).
2. **Indian Phone Number Validation**: Validates that recipient mobile numbers match Indian telecom specifications (`+91` or 10-digit mobile starting with 6, 7, 8, or 9).
3. **Template Locking**: Message text must conform to the template approved on DLT portals (e.g. Vilpower/Jio, Smartping, Airtel DLT).

### 4.2 WhatsApp Business Policies
1. **Explicit Opt-in**: WhatsApp messages require verified student opt-in in `student_channel_consents`.
2. **24-Hour Messaging Window**: Business-initiated notifications outside the user's last interaction window strictly enforce Meta pre-approved message templates (`maukaloop_deadline_reminder_v1`).

---

## 5. Webhook Endpoints & Signature Verification

Provider delivery status receipts and unsubscribes are received at:
`POST /api/v1/notifications/webhooks/[provider]`

Supported providers:
- `/api/v1/notifications/webhooks/resend`: Verifies `x-resend-signature` HMAC SHA-256.
- `/api/v1/notifications/webhooks/whatsapp`: Verifies Meta `x-hub-signature-256` HMAC and supports `GET` challenge handshake.
- `/api/v1/notifications/webhooks/sendgrid`: Verifies signed delivery events.
- `/api/v1/notifications/webhooks/sms_gateway`: Verifies gateway signature header.

---

## 6. Implementation Readiness Classification

1. **Implemented and Locally Tested**:
   - Modular Provider Adapters (`EmailNotificationAdapter`, `IndianDltSmsAdapter`, `WebPushNotificationAdapter`, `WhatsAppCloudApiAdapter`).
   - TRAI / DLT regulatory validator and WhatsApp 24-hour window compliance checker.
   - Student Channel Consent & Preferences evaluation engine with quiet hours and global unsubscribe.
   - Cryptographic Webhook signature verification endpoint (`/api/v1/notifications/webhooks/[provider]`).
   - Browser Service Worker Push handler (`/public/service-worker.js`).
   - Database Migration `0018_notification_delivery_infrastructure.sql` with RLS.
2. **Configured with Real Credentials**:
   - In-app notification center (Active and functional across guest and registered accounts).
3. **Awaiting External Registration / Credentials**:
   - Resend / SendGrid API keys (`RESEND_API_KEY`, `SENDGRID_API_KEY`).
   - Indian Telecom DLT Registration (Entity ID and Sender Header approved via Indian telecom operators).
   - VAPID keys for browser push (`NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`).
   - Meta WhatsApp Business Platform Cloud API credentials (`WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`).
