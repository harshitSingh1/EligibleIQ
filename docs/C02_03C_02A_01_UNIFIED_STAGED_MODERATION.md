# C02.03C.02A.01 — Unified Staged Ingestion & Moderation Integration

## Overview

Phase `C02.03C.02A.01` unifies private durable ingestion staging (`new_discovery`, `material_change_proposal`, `closure_detected_proposal`), canonical 10-point listing moderation, and student issue reports into a single governed moderation workspace in `EligibleIQ` (`maukaloop` / `ai-studio-a0907ed4-b1cc-472e-9c9b-add3e7731d11`).

Automated discovery and ingestion remain strictly non-publishing: only verified administrators and moderators can review or reject staged candidates, and only roles with `publish_opportunity` (`admin` / `super_admin`) can promote staged records into `/opportunities` and `/publicOpportunities`.

## Architecture Changes

### 1. Server-Side Query, Pagination & Targeted Raw Record Lookup (`lib/ingestion/durable-firestore-store.ts`, `firestore.indexes.json`)
- **6 Composite Indexes on `ingestionStagingItems`** added in `firestore.indexes.json`:
  - `(status ASC, updatedAt DESC, id DESC)`
  - `(status ASC, proposalKind ASC, updatedAt DESC, id DESC)`
  - `(status ASC, sourceId ASC, updatedAt DESC, id DESC)`
  - `(status ASC, proposalKind ASC, sourceId ASC, updatedAt DESC, id DESC)`
  - `(proposalKind ASC, updatedAt DESC, id DESC)`
  - `(sourceId ASC, updatedAt DESC, id DESC)`
- **Cursor Pagination & Missing-Index Fallback (`queryStagingItemsFromFirestore`)**:
  - Filters via Firestore `.where()` prior to `.limit(pageSize + 1)` with opaque base64url keyset cursor (`v: 1`, `updatedAt`, `id`). Invalid cursors fail with HTTP `400`.
  - When composite indexes are still deploying (`FAILED_PRECONDITION`), queries gracefully degrade to a bounded post-filtered scan (`BOUNDED_STAGING_SCAN_LIMIT = 500`) and flag `truncated` when hit.
- **Aggregation Counts (`getStagingCountsFromFirestore`)**:
  - Computes `pendingReview`, `newDiscoveryPending`, `materialChangePending`, and `closurePending` using Firestore `.count()`, with scan fallback when needed.
- **Targeted Raw Captures (`getRawRecordsByIdentitiesFromFirestore`)**:
  - Deduplicates `ingestionIdentityId` values from the visible page and runs chunked `in` queries (`<= 10` per batch) instead of scanning `/ingestionRawRecords`.
- **Server-Side Filtering in `listStagingItemsFromFirestore`**:
  - Applies `.where('status' | 'sourceId' | 'proposalKind')` before `.limit()` so pending reviews are never starved by older rejected/superseded items.

### 2. Single-Transaction Atomicity, Optimistic Concurrency & Fail-Closed Public Projection (`lib/catalogue/server.ts`, `lib/ingestion/durable-ingestion-orchestrator.ts`)
- **Explicit Verification Requirement**:
  - `reviewAndPublishStagingItemServer` requires an explicit `decision` (`approve_and_publish` or `reject`).
  - `approve_and_publish` rejects synthetic/default `verificationMethod` strings, requires `verificationStatus` (`officially_verified` or `verified_third_party`), and requires non-trivial `verificationNotes` (`>= 5` chars server, `>= 8` chars in queue drawer).
- **Optimistic Concurrency & Duplicate Canonical Protection**:
  - `assertStagingPreconditions` rejects non-pending items (`status !== 'pending_review'`), stale `expectedUpdatedAt`, and stale `expectedMaterialChangeHash` with HTTP `409 CONFLICT`.
  - New discoveries check inside the transaction if `opp-${ingestionIdentityId}` is already published (`409 CONFLICT`); material-change proposals require `targetOpportunityId` and update the canonical opportunity version in place.
- **Atomic Transaction (`withinTransaction`)**:
  - `upsertAdminOpportunityServer` supports `requirePublicProjectionOnPublish: true`, `extraOppFields`, and `withinTransaction` (`readBeforeWrite` / `writeWithOpportunity`).
  - Writing to `/opportunities`, `/publicOpportunities`, `/adminAuditLogs`, and updating `/ingestionStagingItems` happens inside one Firestore transaction so partial writes cannot occur.

### 3. API Routes & RBAC Hardening (`app/api/v1/admin/overview/route.ts`, `moderation/route.ts`, `ingestion/route.ts`)
- **`GET /api/v1/admin/overview`**: Uses `getStagingCountsFromFirestore` for `durableStagingPendingCount` and loads up to 500 registered durable sources.
- **`GET /api/v1/admin/moderation?include=inbox`**: Accepts `stagingStatus`, `proposalKind`, `sourceId`, `stagingSearch`, `stagingPageSize` (`1..100`), `stagingCursor`; returns complete `inbox.availability` flags and `stagingPagination`.
- **`GET /api/v1/admin/moderation?export=csv|json`**: Queries up to 500 pending staging items and fails closed with HTTP `503` if authoritative catalogue or staging data cannot be read. CSV output preserves RFC-4180 UTF-8 format without BOM.
- **`POST /api/v1/admin/moderation` & `POST /api/v1/admin/ingestion`**: Remove server-side synthetic verification defaults and forward optimistic concurrency fields + `err.statusCode` (`400`/`403`/`409`/`503`).

### 4. Unified 5-Tab Moderation Workspace & UI Safeguards
- **`AdminDashboardWorkspace.tsx`**: Replaces vertically stacked moderation sections with a compact 5-tab workspace (`All pending`, `New discoveries`, `Material changes`, `Canonical review`, `Student reports`), quick navigation notices, clean account-switch resets, and `Sources -> Unified Moderation Queue` navigation.
- **`AdminUnifiedStagingPanel.tsx`**: Server-driven cursor pagination, status/proposal/source/search filters, non-destructive refresh, `AbortController` + monotonic request guard, distinct `401/403/409/503` banners, and raw-evidence availability gating.
- **`AdminSourceStagingQueue.tsx` & `AdminModerationEntityInspectors.tsx`**: Clear diff labels (`Previous` / `Proposed`), empty initial verification fields, drawer state preserved on `false` return / `409`, and disabled publication button when `rawRecordsAvailable === false`.
- **`DurableSourceWorkspace.tsx`**: Enforces strict RBAC (`canModerate` and `canPublish` are never elevated by `manage_sources`).

## Deploying Firestore Composite Indexes

When promoting to production Firebase project `maukaloop` (database `ai-studio-a0907ed4-b1cc-472e-9c9b-add3e7731d11`), review and deploy `firestore.indexes.json` explicitly with Firebase CLI during your scheduled rollout window:

```bash
firebase deploy --only firestore:indexes --project maukaloop
```
