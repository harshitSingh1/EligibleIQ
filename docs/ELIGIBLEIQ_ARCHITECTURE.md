# Architecture boundaries (01B.09)

## Dependency direction

UI and client providers -> browser-safe domain modules and typed API clients -> HTTP routes -> verified server authentication / authorization -> domain services -> authoritative repositories / provider adapters.

Shared domain types and deterministic calculations must remain independent of server SDKs. Server routes should import focused services rather than the mixed backend or database barrels. Type-only imports are permitted where they do not create runtime dependencies. Do not move server code into a client module to resolve an import error.

## Existing structure and refactoring priorities

- components/FirebaseProvider.tsx: separate session coordination, catalogue synchronization and student workspace synchronization behind hooks, preserving cancellation and account epochs.
- components/OpportunityRadarApp.tsx: separate navigation/workspace orchestration from presentation.
- components/SettingsWorkspace.tsx: separate profile/preferences UI from account lifecycle and export API clients.
- lib/backend/index.ts and lib/database/index.ts: migrate consumers incrementally to focused imports; retain compatibility exports until all consumers are audited.
- lib/tracker/deadline-notification-engine.ts: preserve browser-safe calculations; server delivery belongs in lib/backend/notifications.
- lib/catalogue/records.ts: shared validation and public projection; lib/catalogue/server.ts owns server persistence.
- lib/ingestion: separate pure parsing/validation from privileged network transport and durable storage.

These are refactoring targets, not claims that extraction has already occurred.

## Static guard

Run bun run check:boundaries. The TypeScript AST scanner follows literal static and dynamic imports, re-exports and require calls from use-client roots through local aliases and relative modules. It rejects Node builtins, Firebase Admin, PGlite, next/server, server-only, API routes and mixed server barrels. Explicit type-only imports are excluded. Server action modules are a separate boundary requiring review. Computed imports, package internals and runtime bundler behavior are not exhaustively covered; strict Next.js build remains mandatory.

## Cleanup procedure

Inventory tracked files and dependencies, including route conventions, dynamic imports, CSS assets, scripts, CI references, tests and generated inputs. Delete only confirmed unused files. Preserve migrations, lockfile, security rules, test fixtures used by tests, runbooks and regression coverage. Do not rename package metadata without updating the lockfile consistently. Never treat an ignored file as proof that it is safe to delete. Do not remove credentials from history by merely adding ignore patterns.

## Verification

Run boundary check, focused behavioral tests, lint and typecheck after each small refactor. Final strict build and full suite belong to 01B.10. No runtime data migration, UI redesign, production deployment or live provider operation is part of this refactor.

### 01B.09A Verification Results
- **Boundary Scan (`bun run check:boundaries`)**: **Passed successfully** (27 roots, 80 reachable modules, 0 forbidden static client imports found).
- **Client/Server Isolation**: Client components (`'use client'`) maintain strict separation from privileged server modules (`firebase-admin`, Node.js builtins, PGlite, `next/server`, server barrels `lib/backend/index.ts` and `lib/database/index.ts`).

