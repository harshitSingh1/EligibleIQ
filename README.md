# EligibleIQ

EligibleIQ helps students and early-career applicants discover opportunities, evaluate eligibility with an Eligibility Passport, and track applications and deadlines. Organization and administrative workspaces support submissions, verification and moderation.

## Development

The repository uses Next.js, React, TypeScript and Bun. Install the locked dependencies with `bun install --frozen-lockfile`, then run `bun run dev`. See the existing environment configuration and `.env.example` (if present); never commit actual secrets.

Useful checks:

```sh
bun run check:boundaries
bun run typecheck
bun run lint
bun test
bun run build
```

Run checks sequentially in memory-constrained workspaces. Firestore rules tests require the isolated demo emulator and JDK 21 or newer (`bun run test:rules`). PostgreSQL security verification uses the disposable database in the dedicated GitHub Actions workflow.

## Architecture

- `app/`: Next.js routes, pages and server API handlers.
- `components/`: UI workspaces, providers and shared presentation.
- `lib/auth/`, `lib/passport/`, `lib/tracker/`, `lib/settings/`: domain logic; client-reachable modules must not import server-only dependencies.
- `lib/catalogue/`: opportunity validation, public projection and server publication.
- `lib/ingestion/`: source verification, ingestion and extraction.
- `lib/backend/`: server authentication, authorization, persistence, notifications and workers. Import narrow modules rather than broad barrels.
- `lib/database/`, `supabase/migrations/`: relational schema, adapters and migration tooling; do not initiate a database ownership cutover.
- `firestore.rules`, `firestore.indexes.json`, `firebase.json`: security and named database configuration.
- `docs/`: operational runbooks and implementation evidence.

Firestore remains authoritative for application data. Supabase identity/session integration and relational schema readiness are separate concerns. Production data and credentials must never be used by ordinary tests. Demo fixtures must not silently substitute for unavailable live storage.

## Release status

See [Phase 01 report](docs/ELIGIBLEIQ_PHASE_01_REPORT.md), [database migration runbook](docs/ELIGIBLEIQ_DATABASE_MIGRATION_RUNBOOK.md), [Firestore migration runbook](docs/ELIGIBLEIQ_FIRESTORE_MIGRATION_RUNBOOK.md), [ingestion and worker runbook](docs/ELIGIBLEIQ_INGESTION_AND_WORKER_RUNBOOK.md), and [API contracts](docs/ELIGIBLEIQ_API_CONTRACTS.md).

Code implementation and deployment readiness are distinct. A green local check does not establish hosted database, scheduler, email or rules readiness. Do not deploy rules or indexes, apply hosted migrations, enable workers or execute account deletion without the documented verification and owner approval gates.
