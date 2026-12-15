# EligibleIQ Firestore Indexes Reference (C02.02B)

This document records the Firestore query patterns used by the scalable catalogue retrieval layer and the composite indexes to review before deploying indexes to production (`maukaloop` / `ai-studio-a0907ed4-b1cc-472e-9c9b-add3e7731d11`). **Indexes are documented here only and are NOT deployed automatically.**

## 1. Current Zero-Composite-Index Queries (Active in C02.02B)

These queries rely strictly on Firestore's automatic single-field indexes and `__name__` (`FieldPath.documentId()`) ordering, so they work immediately without requiring manual composite index deployment:

| Collection | Query Shape | Usage |
| --- | --- | --- |
| `opportunities` | `where('status', '==', 'published').orderBy(FieldPath.documentId(), 'asc').startAfter(lastDocId).limit(250)` | Bounded cursor-paginated public catalogue loader (`loadPublishedOpportunityCatalogue`) |
| `opportunities` | `orderBy(FieldPath.documentId(), 'asc').startAfter(lastDocId).limit(250)` | Bounded cursor-paginated admin catalogue loader (`loadAdminOpportunityCatalogue`) |
| `publicOpportunities` | `orderBy(FieldPath.documentId(), 'asc').startAfter(lastDocId).limit(250)` | Bounded projection consistency check (`loadAdminOpportunityCatalogue`) |
| `publicOpportunities` | `doc(id)` / `where('slug', '==', idOrSlug).limit(2)` | O(1) / single-field indexed detail page lookup (`lookupPublicOpportunityByIdOrSlugServer`) |
| `opportunities` | `doc(id)` / `where('slug', '==', idOrSlug).limit(2)` | Fallback detail & expired-state resolution (`lookupPublicOpportunityByIdOrSlugServer`, `checkPublicOpportunityStatus`) |
| `opportunities` | `where('status', '==', 'published').limit(30)` | Bounded related opportunities query (`loadRelatedPublicOpportunitiesServer`) |

## 2. Recommended Composite Indexes for Future Scale (> 5,000 Active Listings)

When the verified catalogue approaches or exceeds the 5,000-record bounded batch ceiling, add and deploy the following composite indexes in `firestore.indexes.json` so category/verification/deadline filtering can be pushed directly into Firestore server queries:

```json
{
  "indexes": [
    {
      "collectionGroup": "publicOpportunities",
      "queryScope": "COLLECTION",
      "fields": [
        { "fieldPath": "category", "order": "ASCENDING" },
        { "fieldPath": "deadline", "order": "ASCENDING" },
        { "fieldPath": "__name__", "order": "ASCENDING" }
      ]
    },
    {
      "collectionGroup": "publicOpportunities",
      "queryScope": "COLLECTION",
      "fields": [
        { "fieldPath": "workMode", "order": "ASCENDING" },
        { "fieldPath": "deadline", "order": "ASCENDING" },
        { "fieldPath": "__name__", "order": "ASCENDING" }
      ]
    },
    {
      "collectionGroup": "opportunities",
      "queryScope": "COLLECTION",
      "fields": [
        { "fieldPath": "status", "order": "ASCENDING" },
        { "fieldPath": "verificationStatus", "order": "ASCENDING" },
        { "fieldPath": "deadline", "order": "ASCENDING" },
        { "fieldPath": "__name__", "order": "ASCENDING" }
      ]
    },
    {
      "collectionGroup": "opportunities",
      "queryScope": "COLLECTION",
      "fields": [
        { "fieldPath": "status", "order": "ASCENDING" },
        { "fieldPath": "category", "order": "ASCENDING" },
        { "fieldPath": "__name__", "order": "ASCENDING" }
      ]
    }
  ],
  "fieldOverrides": []
}
```

## 3. Manual Deployment Command (Owner Only)

When ready to deploy composite indexes for scale beyond 5,000 active listings:

```bash
firebase deploy --only firestore:indexes --project maukaloop
```
