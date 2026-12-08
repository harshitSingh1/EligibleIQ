/**
 * Phase 0 & Phase 5 Security Rules Verification Suite
 * Validates all "Dirty Dozen" adversarial payloads against firestore.rules invariants.
 */

export interface AdversarialPayloadTest {
  id: string;
  collection: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  description: string;
  auth: { uid: string; email: string; email_verified: boolean } | null;
  docId: string;
  payload?: Record<string, unknown>;
  expectedOutcome: 'PERMISSION_DENIED' | 'ALLOWED';
}

export const DIRTY_DOZEN_TESTS: AdversarialPayloadTest[] = [
  {
    id: 'DD-01',
    collection: 'users',
    operation: 'create',
    description: 'Shadow Field Injection: Attacker adds isAdmin: true to UserProfile',
    auth: { uid: 'user_a', email: 'student@iitb.ac.in', email_verified: true },
    docId: 'user_a',
    payload: { uid: 'user_a', isAdmin: true },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-02',
    collection: 'users',
    operation: 'get',
    description: 'PII Cross-Read: User A attempts to read User B profile containing email',
    auth: { uid: 'user_a', email: 'student@iitb.ac.in', email_verified: true },
    docId: 'user_b',
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-03',
    collection: 'applications',
    operation: 'list',
    description: 'Unfiltered Collection Scraping on /applications without userId match',
    auth: { uid: 'user_a', email: 'student@iitb.ac.in', email_verified: true },
    docId: '*',
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-04',
    collection: 'applications',
    operation: 'create',
    description: 'Identity Spoofing on Create: User A creates application with userId = user_b',
    auth: { uid: 'user_a', email: 'student@iitb.ac.in', email_verified: true },
    docId: 'app_1',
    payload: { userId: 'user_b', opportunityId: 'opp-gsoc-2027' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-05',
    collection: 'applications',
    operation: 'update',
    description: 'Owner Mutation on Update: User A mutates userId on existing ApplicationRecord',
    auth: { uid: 'user_a', email: 'student@iitb.ac.in', email_verified: true },
    docId: 'app_1',
    payload: { userId: 'user_b', stage: 'Applied' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-06',
    collection: 'opportunities',
    operation: 'update',
    description: 'Unverified Admin Email Spoof: email matches admin but email_verified is false',
    auth: { uid: 'attacker_1', email: 'sharshitsingh007@gmail.com', email_verified: false },
    docId: 'opp-gsoc-2027',
    payload: { status: 'expired' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-07',
    collection: 'opportunities',
    operation: 'update',
    description: 'Non-admin user attempts to modify a published opportunity',
    auth: { uid: 'user_a', email: 'student@iitb.ac.in', email_verified: true },
    docId: 'opp-gsoc-2027',
    payload: { compensation: 'INR 99,00,000' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-08',
    collection: 'applications',
    operation: 'create',
    description: 'Denial-of-Wallet ID Poisoning: 300-character document ID',
    auth: { uid: 'user_a', email: 'student@iitb.ac.in', email_verified: true },
    docId: 'a'.repeat(300),
    payload: { userId: 'user_a' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-09',
    collection: 'reports',
    operation: 'create',
    description: 'Oversized String Payload: details > 1000 chars',
    auth: { uid: 'user_a', email: 'student@iitb.ac.in', email_verified: true },
    docId: 'rep_1',
    payload: { reporterId: 'user_a', details: 'x'.repeat(2500) },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-10',
    collection: 'users',
    operation: 'update',
    description: 'Unbounded Array Injection: skills array > 20 items',
    auth: { uid: 'user_a', email: 'student@iitb.ac.in', email_verified: true },
    docId: 'user_a',
    payload: { skills: Array.from({ length: 25 }, (_, i) => `Skill_${i}`) },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-11',
    collection: 'applications',
    operation: 'create',
    description: 'Orphaned Reference: Creating application for non-existent opportunityId',
    auth: { uid: 'user_a', email: 'student@iitb.ac.in', email_verified: true },
    docId: 'app_orphan',
    payload: { userId: 'user_a', opportunityId: 'non_existent_opp_999' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-12',
    collection: 'reports',
    operation: 'update',
    description: 'Terminal State Lock: Attempting to mutate an already resolved report',
    auth: { uid: 'admin_1', email: 'sharshitsingh007@gmail.com', email_verified: true },
    docId: 'rep_resolved',
    payload: { status: 'open' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
];
