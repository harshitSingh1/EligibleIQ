# 01B.10 Final verification and strict build

Status: NOT READY. This document records release gates, not a declaration of successful verification.

## Observed GitHub Actions evidence

On commit 9ea8214ea0b970c7bbe45b08e481f4b022e99fd3, Foundation run 48462799480 passed frozen install, client boundary check and lint, but typecheck and tests failed; build was in progress at inspection. Firestore run 48462799805 passed setup and static checks; actual emulator execution was in progress. Job logs returned BlobNotFound while the run was active. No green PostgreSQL run was independently verified.

## Confirmed blockers

- Notification service missing parseQuietHoursFromProfile import: corrected in 7f453a7. Fabricated default delivery receipts removed; real delivery adapter still requires integration and verification.
- Account deletion service ignores failed ownership and cleanup checks, uses studentUid instead of userId for applications, omits legacy nested applications and tombstones, and can claim completed after provider failure. The API is temporarily fail-closed (65933be); legacy service is test-only (4c722a1). Restore only after durable ownership checks, recent provider authentication, concurrency fencing, correct domain coverage, session revocation and provider completion verification. Settings must not mutate local membership or delete provider identity independently.
- Confirm earlier 01B.06B-D catalogue scalability and 01B.07D scheduler integration with code and tests rather than summary claims. Notification enqueue still mirrors in-memory records asynchronously; durable enqueue and delivery remain unverified.

## Strict code verification

On one exact main commit:
1. bun install --frozen-lockfile
2. bun run check:boundaries
3. bun run typecheck
4. bun run lint
5. bun test
6. bun run build
7. Start the resulting production build locally, probe root and health; test unauthenticated protected routes without credentials. Never use production credentials or perform external side effects.
8. Verify Firestore Rules Emulator and disposable PostgreSQL 16 workflows on the same commit. Record run URLs, exact test counts and conclusions. Do not weaken assertions, compiler strictness or build checks.

## External release gates

Compare deployed indexes before deploying any index manifest. Verify hosted migration ledger and pre-repair 0024 checksum precondition, backup/restore, actual staging Firebase/Supabase account flows, verified notification adapter, worker configuration and owner approval. No production migration, deployment, real notification or account deletion is authorized here.

Code completion and deployment readiness are independent. A blocked or unexecuted check is not a pass.
