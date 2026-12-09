# EligibleIQ Phase 01B.04 — Data ownership and cutover

## Actual runtime authority (not aspirational schema)

| Domain | Current authority | Pending |
| --- | --- | --- |
| Google sign-in | Firebase Auth, verified ID tokens | Live browser verification |
| Email OTP / Supabase session | Supabase Auth; migration 0021 identity/session ledger in PostgreSQL | Owner applies reviewed migration and verifies providers; no runtime embedded fallback |
| Student core profile | Firestore users/{uid} | Consolidate older provider direct-write path |
| Extended Passport | Firestore studentPrivateState/{uid}, server API | Live same-account restoration and guest reconciliation |
| Applications | Firestore applications/{uid}_{opportunityId}, studentApplicationDetails sidecar | Read reconciliation of old nested users/{uid}/applications; no destructive copy/delete |
| Personal reminders / saved collections | Existing local owner-scoped state | Durable adapters and checkpointed migration |
| Opportunities | Existing Firestore catalogue | Ingestion, moderation/publication and public projection verification |
| Organizations / roles | Firestore organizations, organizationMemberships, organizationInvitations, admins | Live provisioning, rules emulator, verification |
| Organization drafts / campaigns | Firestore organizationOpportunitySubmissions and campaigns; private opportunity drafts | Moderator publication integration; no automatic publication |
| Verification documents | Firebase Storage intended | Private binary + metadata persistence unavailable pending integration |
| Audit | Firestore adminAuditLogs and organizationAuditEvents | Remaining domain operations need audit integration |
| Analytics/outbox/workers | SQL schema present; runtime not durably wired across domains | Later foundation stages |
| Export / deletion | Not complete | Owner-verified durable lifecycle workflow in 01B.08 |

## Safe deployment order

1. Confirm the configured Firebase project, named Firestore database and Supabase project. Take provider backups/export appropriate to the actual available plan. Do not assume backups are enabled.
2. Inspect the actual Supabase migration history and schema. Never edit or rerun historical applied files blindly. Review 0021_durable_auth_persistence.sql and prerequisite tables/functions from 0001–0020. Test on an isolated database first.
3. Apply pending migrations with the project owner through the appropriate migration tool, after review and confirmation. No code editor has applied these migrations. Existing unhashed session rows remain preserved; old sessions require a new sign-in. The new RPCs are service-role-only; browser roles cannot invoke them.
4. Verify actual Firebase Admin credentials and the service-role Supabase client in the deployment environment without printing them. Confirm exact project/database IDs. Do not invent credentials or add infrastructure. Email OTP will fail closed if the durable schema or its permissions are absent.
5. Verify Google sign-in, OTP, refresh, logout and account-switch behavior in a browser. Test actual Firestore transactions for profiles, applications and organization drafts. Do not deploy the candidate rules until emulator checks and migration compatibility are confirmed.
6. Run read-only data inventories by owner UID, count records and compare key fields, identify legacy application duplicates, reconcile by explicit ownership and timestamps, then design idempotent migration checkpoints. Preserve originals until reconciliation and owner approval. Do not use the embedded migration test engine as the hosted database.
7. No automatic relational cutover or dual-writing: Firestore stays authoritative for application domains until a deliberate, verified migration, rollback plan and RLS policy cutover.

## Limitations

The source repository includes test-only embedded PostgreSQL, isolated mocked Firestore providers, and legacy helpers. Passing local tests does not prove remote migrations, RLS grants, IAM, Storage bucket availability, provider email delivery or browser behavior. Existing provider direct writes, pending guest migration domains, private documents, admin moderation and analytics remain follow-up work. The new student cookie API requires verified Supabase identity and an expected account UID for protection from stale account-switch requests.
