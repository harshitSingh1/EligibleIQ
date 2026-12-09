# EligibleIQ Firestore migration and deployment readiness (01B.05E/F)

## Authority and safety
Firestore in project maukaloop, named database ai-studio-a0907ed4-b1cc-472e-9c9b-add3e7731d11, remains authoritative. No database cutover, dual writes, live migration, rules deployment or index deployment is authorized by this document.

## Inventory and reconciliation
The read-only core in lib/backend/services/firestore-inventory.ts accepts a bounded page reader. It returns aggregate counts, ownership issues, noncanonical IDs and tombstones without returning document contents. It is not yet an operator CLI or a complete duplicate/timestamp inventory. Use a separately reviewed, read-only IAM identity and explicit project/database verification for a future live reader. Scan nested applications with the actual parent UID, never infer ownership from email. Incomplete scans must not be interpreted as clean scans. Preserve a protected inventory and backup, and test restore before considering any writes.

Existing student persistence reconciles root and legacy records on read; no bulk copy is required for that path. Preserve originals, compare timestamps and ownership, retain notes/history and deletion tombstones. Guest timestamps cannot override canonical deletion tombstones. Noncanonical tombstones now suppress reconciled reads; review explicit re-bookmark behavior with those records before any migration. Any future write plan must use transactional preconditions, deterministic IDs, bounded batches, persisted checkpoints and retries. No destructive cleanup or deletion of tombstones.

## Index manifest
firebase.json references firestore.indexes.json for the named database. The manifest is initially empty because the inspected application/catalogue queries use single-field filters or equality-only filters. This is NOT a complete query audit or a declaration that no composite indexes exist. Before deployment, enumerate every client and Admin SDK query, compare with actual deployed indexes and preserve existing required indexes. Do not deploy this placeholder manifest or approve index deletion. Test compound queries in a controlled staging database; emulator rules success does not establish production index availability.

## Release gates (all require evidence)
1. Confirm exact GitHub commit and successful Foundation verification (strict typecheck, lint, unit tests, build).
2. Confirm Firestore Security Rules verification with JDK 21 and the isolated demo project, including the correct named database scope.
3. Confirm PostgreSQL security verification on disposable PostgreSQL 16, migration ledger parity and seeded RLS checks.
4. Confirm owner evidence that the pre-repair migration 0024 checksum was never applied to the hosted database; otherwise stop for reviewed recovery. Never rewrite the applied ledger.
5. Verify hosted database schema, backup/restore, Firebase project/database identity, actual required index inventory and storage/IAM configuration.
6. After separate owner approval, stage migrations and index/rules changes and run verified Firebase/Supabase login, guest migration, account switching, tracker, RBAC and tenant browser flows. Verify health reports readiness honestly.
7. Record exact target commit, run URLs, environment, failures, backup reference, rollback/forward recovery plan and operator sign-off. Do not mark deployment ready on mocked tests alone.

No actual emulator, PostgreSQL or hosted execution was performed in this checkpoint. Existing incomplete feature work remains in its assigned later foundation stages.
