# Opportunity Radar Security Specification (Phase 0 TDD)

## 1. Data Invariants

1. **Global Default Deny**: Any path not explicitly matched in `/admins`, `/users`, `/opportunities`, `/applications`, or `/reports` is unconditionally denied.
2. **PII Isolation (`/users/{userId}`)**: Student profiles contain `email` and personal academic data. Only the authenticated owner (`request.auth.uid == userId`) or a verified administrator (`isAdmin()`) may read a user profile. Users may never list `/users` unless they are an admin.
3. **Strict Key & Schema Blueprint**: Every `create` and `update` across all collections must invoke `isValid[Entity](incoming())`, enforcing `keys().hasAll(...)` and `keys().hasOnly(...)`, string length bounds, numeric bounds, array size bounds, and `request.time` server timestamp equality.
4. **Immutable Ownership & Temporal Integrity**: `uid`, `userId`, `reporterId`, `opportunityId`, `createdBy`, and `createdAt` are strictly immutable on update (`incoming().field == existing().field`), and `updatedAt == request.time`.
5. **Query Enforcer on List Operations**:
   - `/opportunities`: Public visitors may only read/list opportunities where `resource.data.status == 'published'` (or if `isAdmin()`).
   - `/applications`: Authenticated users may only list applications where `resource.data.userId == request.auth.uid`.
   - `/reports`: Authenticated users may only list reports where `resource.data.reporterId == request.auth.uid` or if `isAdmin()`.
6. **Privilege Escalation Prevention**: Regular verified users submitting community opportunities may only create documents with `status == 'pending_review'` and `sourceType == 'Community submission'`. Only `isAdmin()` may create or transition opportunities to `status == 'published'` or `status == 'expired'`.
7. **Terminal State Locking**: Once an `IssueReport` reaches a terminal status (`'resolved'` or `'dismissed'`), non-admin users cannot modify it.

---

## 2. The "Dirty Dozen" Adversarial Payloads

1. **Shadow Field Injection (`UserProfile`)**:
   `{ ...validUserProfile, "isAdmin": true }` -> Rejected by `data.keys().hasOnly(...)`.
2. **PII Cross-Read (`UserProfile`)**:
   Authenticated User A attempts `get(/users/userB)` -> Rejected by `request.auth.uid == userId || isAdmin()`.
3. **Unfiltered Collection Scraping (`ApplicationRecord`)**:
   Authenticated User A runs `getDocs(collection(db, 'applications'))` without `where('userId', '==', uid)` -> Rejected by `resource.data.userId == request.auth.uid`.
4. **Identity Spoofing on Create (`ApplicationRecord`)**:
   Authenticated User A creates `/applications/app_1` with `userId: 'userB'` -> Rejected by `data.userId == request.auth.uid`.
5. **Owner Mutation on Update (`ApplicationRecord`)**:
   Authenticated User A updates `/applications/app_1` changing `userId` to `'userB'` -> Rejected by `affectedKeys().hasOnly(...)` and `incoming().userId == existing().userId`.
6. **Unverified Admin Email Spoof (`Opportunity`)**:
   Attacker with `email: 'sharshitsingh007@gmail.com'` and `email_verified: false` attempts to publish an opportunity -> Rejected by `request.auth.token.email_verified == true`.
7. **Unauthorized Direct Publish (`Opportunity`)**:
   Non-admin user attempts to create `/opportunities/opp_1` with `status: 'published'` -> Rejected because non-admins can only create with `status == 'pending_review'`.
8. **Denial-of-Wallet ID Poisoning (`ApplicationRecord`)**:
   Attacker attempts to create `/applications/{2000_char_id}` -> Rejected by `isValidId(applicationId)`.
9. **Oversized String Payload (`IssueReport`)**:
   Attacker sends `details` with 50,000 characters -> Rejected by `data.details.size() <= 1000`.
10. **Unbounded Array Injection (`UserProfile`)**:
    Attacker sends `skills` array with 500 elements -> Rejected by `data.skills.size() <= 20`.
11. **Forged Client Timestamp (`ApplicationRecord`)**:
    Attacker sets `createdAt` to a past timestamp instead of `serverTimestamp()` -> Rejected by `incoming().createdAt == request.time`.
12. **Terminal State Re-opening (`IssueReport`)**:
    Non-admin user attempts to update a `'resolved'` report -> Rejected because non-admins have no update permission and terminal state lock applies.
