# EligibleIQ 2.0 — Phase 01 implementation checkpoint

This is a partial foundation recovery, not a production-readiness declaration.

## Implemented on main

- Removed the committed Firebase Web API key from current configuration. Client initialization reads NEXT_PUBLIC_FIREBASE_API_KEY without a repository key fallback.
- Reduced callback disclosure: exact trusted opener origin, no session payload, escaped inline JSON, safe redirect validation, no email query parameter, no-store and no-referrer headers.
- Replaced broad Cloud Run hostname matching with exact deployment and explicit configured HTTPS origins.
- Removed duplicate Firebase provider on the homepage.
- Aligned client/server Firebase Web App ID fallback order; actual intended registered app still needs owner confirmation.
- Added database connection URL format checks and truthful configured-but-unverified status for Supabase and email.
- Public health reporting distinguishes liveness from unverified readiness and no longer discloses internal configuration details or claims remote schema verification.
- Added explicit typecheck and combined verify scripts. Added focused regression assertions.
- Ignored TypeScript incremental build artifacts.

## Verification limitations

GitHub contents were inspected after the commits. Full dependency installation, TypeScript compilation, lint, tests, browser smoke tests, and production build have NOT been executed. The execution environment cannot resolve github.com for a local checkout. Known pre-existing TypeScript errors and build-error suppression remain unresolved; do not consider the combined verify gate passing. Removing suppression before repairing the existing errors can break deployments. No remote database migrations or cloud configuration changes were performed.

## Required owner configuration

- Review Firebase Web API key restrictions and usage in the maukaloop Google Cloud project; rotate if necessary after deploying the replacement. Historical commits still contain the old key. Configure NEXT_PUBLIC_FIREBASE_API_KEY at build time.
- Confirm the intended Firebase Web App ID in Firebase Console. Configure FIRESTORE_DATABASE_ID and NEXT_PUBLIC_FIRESTORE_DATABASE_ID to ai-studio-a0907ed4-b1cc-472e-9c9b-add3e7731d11.
- Verify Supabase project availability and correct SUPABASE_DB_URL using the project's connection settings. Do not share credentials in chat.
- Verify Firebase Storage bucket provisioning before enabling upload workflows; email and Web Push providers remain optional and unverified.
- Run bun install --frozen-lockfile followed by bun run typecheck, bun run lint, bun test, and bun run build in a configured checkout. Use bun run verify as the strict sequential verification gate.

## Remaining Phase 01 work

Repair all compiler diagnostics, align ESLint and Next.js versions and lockfile, remove build-error suppression, finish route/domain decomposition and data-ownership audit, review RBAC/RLS and worker security, verify provider connectivity and migration state, and run the full regression suite. Preserve existing data and avoid destructive cloud changes.

Phase 02 readiness: NOT READY for a verified production foundation. Visual work should not be represented as production-ready until the remaining gates pass.
