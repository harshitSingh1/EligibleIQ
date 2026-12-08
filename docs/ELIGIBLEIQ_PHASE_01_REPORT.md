# EligibleIQ 2.0 — Phase 01 implementation checkpoint

Partial foundation recovery, not a declaration of production readiness.

## Implemented on main
- Removed committed Firebase Web API key; deployment uses NEXT_PUBLIC_FIREBASE_API_KEY. Historical commits still contain the old key.
- Hardened auth callbacks: exact trusted origins, no session payload, validated redirects, escaped inline JSON, no-store/referrer policies.
- Replaced decoded JWT authorization on protected v1 API handlers with Firebase Admin or live Supabase provider verification. Synthetic tokens are rejected. Admin roles require verified claims or active server-owned role records; temporary memory-only role mutation disabled.
- Disabled two legacy arbitrary outbound URL-probe routes pending a secure, DNS-pinned verification transport and authorization. These endpoints deliberately return 503 rather than risk server-side requests to untrusted destinations.
- Removed duplicate homepage Firebase provider; aligned app ID fallback and validated database URL format; public health reports configuration and unverified readiness honestly.
- Addressed reported TypeScript failures and restored strict build/lint validation. Corrected analytics field mappings, removed invented dashboard counts and health timestamps, updated regression expectations to reflect canonical models.
- Public opportunity catalogue now loads Firestore data rather than seed records; sign-in no longer inserts fixtures, guest browsing uses published-only query, submissions/reports require a verified Firebase identity and await a database write. Old auto-seeded IDs are excluded until evidence-backed verification; no existing records were deleted. Direct opportunity routes and sitemap use actual catalogue; public organization directory still requires a live data migration.
- Added typecheck/verify scripts and credential-free GitHub Actions verification.

## Verification
CI run 48118222310: frozen install and lint passed; 335 tests passed, typecheck failed on pre-existing errors. Build still ignored errors at that point.
CI run 48119122927: strict validation exposed three additional type errors and three outdated analytics assertions (332 passed / 3 failed). Follow-up corrections are committed. Inspect the latest workflow run for the actual final status; no production smoke test or remote database connectivity test has been performed.
https://github.com/harshitSingh1/EligibleIQ/actions

## Owner configuration
- Review and restrict/rotate the flagged Firebase Web API key if necessary. Configure the replacement NEXT_PUBLIC_FIREBASE_API_KEY at build time before deploying.
- Confirm Firebase Web App ID and named Firestore database (ai-studio-a0907ed4-b1cc-472e-9c9b-add3e7731d11) in the maukaloop project.
- Provision the intended administrator in the trusted role registry or using verified Firebase custom claims; do not grant access based on email alone.
- Verify Supabase project availability, correct SUPABASE_DB_URL, opaque key compatibility in remaining legacy adapters and remote migration status.
- Verify storage bucket provisioning. Email and Web Push remain optional and unverified.

## Remaining work
Complete canonical data ownership and modular route/domain refactor, persistent role and tenant authorization, database/RLS and Firestore rules audit/deployment, account export/deletion persistence, live organization records, safe outbound transport and background-worker security, dependency-version alignment, and end-to-end provider/browser smoke tests. Some legacy client/rules authorization still uses email-based roles and must be migrated without locking out legitimate administrators. No cloud settings, billing, or database migrations were changed. No production user data was deleted.

Phase 02 readiness: NOT READY for a verified production foundation until the remaining critical gates pass.
