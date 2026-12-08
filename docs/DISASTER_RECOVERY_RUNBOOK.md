# MaukaLoop — Disaster Recovery Runbook & Business Continuity Plan

## 1. Executive Summary & Recovery Targets

This runbook defines emergency response procedures for critical operational incidents affecting the MaukaLoop opportunity intelligence platform.

### Proposed Recovery Targets
- **Recovery Point Objective (RPO)**:
  - **Relational Database (Supabase PostgreSQL)**: Proposed target $\le 1$ hour.
  - **Firebase Firestore Compatibility Cache**: Proposed target $\le 24$ hours.
  - **Private Verification Storage**: Proposed target $\le 24$ hours.
- **Recovery Time Objective (RTO)**:
  - **Application Service Restoral (Frontend & API)**: Proposed target $\le 2$ hours.
  - **Full Relational Database Point-in-Time Recovery**: Proposed target $\le 4$ hours.

> **Operational Note**: RPO and RTO represent proposed engineering targets based on free/low-cost infrastructure capabilities. They become achieved guarantees only after automated automated point-in-time recovery (PITR) is provisioned on a paid Supabase Pro plan.

---

## 2. Backup Strategy & Verification Schedules

| Subsystem | Backup Mechanism | Frequency | Storage Location | Retention |
| :--- | :--- | :--- | :--- | :--- |
| **Supabase PostgreSQL** | Automated `pg_dump` snapshot / Supabase Daily Backup | Daily at 02:00 IST | Encrypted Private Storage / Supabase Vault | 30 Days |
| **Firebase / Firestore** | Google Cloud Firestore Export (`gcloud firestore export`) | Weekly on Sunday | Google Cloud Storage (`maukaloop.firebasestorage.app`) | 60 Days |
| **Verification Documents** | Cloud Storage Object Versioning | Real-time object versioning | `maukaloop.firebasestorage.app` | 90 Days |
| **Source Code & Migrations** | Git repository tag on release | On every release deploy | GitHub / Source Control | Permanent |

---

## 3. Incident Response Playbooks

### Playbook A: PostgreSQL Database Corruption or Accidental Data Loss

**Symptom**: Unhandled database errors, missing tables, or corrupted records reported in `/api/v1/health`.

**Step-by-Step Response**:
1. **Declare Incident & Isolate**:
   Set `MAUKALOOP_ENV="maintenance"` to display a graceful maintenance banner to public visitors while preserving read-only static discovery.
2. **Inspect System Health**:
   ```bash
   curl -s "https://maukaloop.in/api/v1/health" | jq .data.subsystems.supabasePostgresDatabase
   ```
3. **Verify Migration Integrity**:
   Run the migration validator CLI script:
   ```bash
   bun test ./lib/database/__tests__/supabase-postgres.test.ts
   ```
4. **Restore Latest Uncorrupted Snapshot**:
   If uncorrupted data exists in a daily backup snapshot (`maukaloop_backup_YYYYMMDD.sql`):
   ```bash
   # Restore schema and data using service role credentials
   psql "$SUPABASE_DB_URL" -f maukaloop_backup_latest.sql
   ```
5. **Re-apply Pending Migrations**:
   Re-run ordered migrations `0001` through `0020`:
   ```bash
   supabase db push --db-url "$SUPABASE_DB_URL"
   ```
6. **Verify RLS & Table Counts**:
   Confirm that all 47 domain tables have RLS forced and `/api/v1/health` reports status `healthy`.

---

### Playbook B: External Authentication or OAuth Callback Failure

**Symptom**: Students report "Authentication Failed" when signing in via Google OAuth or Email OTP.

**Step-by-Step Response**:
1. **Check OAuth Domain Whitelist**:
   Verify that `maukaloop.in` and `maukaloop.firebaseapp.com` are listed in Firebase Console -> Authentication -> Settings -> Authorized Domains.
2. **Inspect Google Cloud OAuth Credentials**:
   Ensure `https://maukaloop.firebaseapp.com/__/auth/handler` is registered in Google Cloud Console -> APIs & Services -> Credentials -> Authorized Redirect URIs.
3. **Verify Identity Bridge State**:
   Check if the user exists in `public.profiles` or if an identity link record is missing in `public.user_identity_links`:
   ```sql
   SELECT p.firebase_uid, p.email, u.supabase_user_id
   FROM public.profiles p
   LEFT JOIN public.user_identity_links u ON u.firebase_uid = p.firebase_uid
   WHERE p.email = 'affected_student@college.edu';
   ```
4. **Fallback Local Session**:
   Advise student to use local browser guest mode (which stores Passport answers locally) while identity bridge sync resolves.

---

### Playbook C: Background Worker Failure or Dead Letter Queue Buildup

**Symptom**: Freshness evaluations or deadline alerts are not triggering; dead letter queue depth $> 10$.

**Step-by-Step Response**:
1. **Inspect Worker Status**:
   ```bash
   curl -s -H "Authorization: Bearer $ADMIN_TOKEN" "https://maukaloop.in/api/v1/admin/workers"
   ```
2. **Analyze Dead Letter Queue**:
   Review failed items in `deadLetterQueue` payload to determine if failures stem from upstream source timeouts (HTTP 504) or malformed source HTML.
3. **Manual Trigger & Retries**:
   Re-trigger worker processing with a reduced batch size:
   ```bash
   curl -X POST "https://maukaloop.in/api/v1/admin/workers" \
     -H "Content-Type: application/json" \
     -H "x-cron-worker-secret: $CRON_WORKER_SECRET" \
     -d '{"jobName": "opportunity_freshness_evaluation", "batchSizeLimit": 10}'
   ```
4. **Quarantine Unresponsive Ingestion Source**:
   If a specific source endpoint causes repeated timeouts, transition its lifecycle state to `failing_investigation` in the Admin Source Registry so worker pipelines skip it automatically.

---

### Playbook D: Accidental Admin Mutation or Unauthorized Role Escalation

**Symptom**: Unauthorized role assignment change detected in `public.admin_audit_logs`.

**Step-by-Step Response**:
1. **Identify Actor & Action**:
   Query append-only audit trail in PostgreSQL:
   ```sql
   SELECT * FROM public.admin_audit_logs
   WHERE action_type = 'role_assignment_changed'
   ORDER BY created_at DESC LIMIT 5;
   ```
2. **Revoke Compromised Role**:
   Revoke administrative permissions by executing a server-authenticated role mutation:
   ```bash
   curl -X POST "https://maukaloop.in/api/v1/admin/moderation" \
     -H "Content-Type: application/json" \
     -H "Authorization: Bearer $SUPER_ADMIN_TOKEN" \
     -d '{
       "action": "mutate_admin_role",
       "targetUid": "compromised_uid",
       "newRole": "viewer",
       "reason": "Emergency security revocation following unauthorized role mutation."
     }'
   ```
3. **Invalidate Public Caches**:
   Trigger immediate cache invalidation across all public endpoints:
   ```bash
   curl -X POST "https://maukaloop.in/api/v1/admin/moderation" \
     -H "Content-Type: application/json" \
     -H "Authorization: Bearer $SUPER_ADMIN_TOKEN" \
     -d '{"action": "invalidate_public_caches"}'
   ```

---

## 4. Post-Incident Review & Postmortem Template

Following any severity-1 or severity-2 operational incident, the lead engineer must complete a postmortem document using this template:

```markdown
# Incident Postmortem — [INCIDENT-TITLE]

- **Date / Time (IST)**:
- **Duration**: [HH:MM]
- **Impacted Services**: [Public Discovery / Auth / Worker / Admin]
- **Lead Responder**:

## 1. Summary of Impact
[Brief summary of student or organization impact, e.g., 45 minutes of delayed deadline notifications.]

## 2. Root Cause Analysis (5 Whys)
1. Why: ...
2. Why: ...
3. Why: ...

## 3. Timeline of Events (IST)
- **HH:MM**: Alert triggered or anomaly detected.
- **HH:MM**: Incident response initiated; root cause identified.
- **HH:MM**: Fix applied / playbook executed.
- **HH:MM**: Service verified healthy via /api/v1/health.

## 4. Corrective Actions & Preventative Tasks
- [ ] Task 1: Update automated test suite to prevent recurrence.
- [ ] Task 2: Adjust worker timeout or rate-limit thresholds.
```
