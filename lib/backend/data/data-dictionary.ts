/**
 * MaukaLoop — Canonical Firestore Data Dictionary, Index Strategy & Idempotent Migration Engine (Prompt 18, Part 11)
 */

export interface CollectionDataDictionaryEntry {
  collectionName: string;
  documentPathPattern: string;
  purpose: string;
  primaryKey: string;
  requiredFields: string[];
  optionalFields: string[];
  ownershipModel: 'userId' | 'organizationId' | 'platform_admin' | 'system_worker';
  readAccessSummary: string;
  writeAccessSummary: string;
  retentionAndDeletionPolicy: string;
  visibility: 'public_verified_subset' | 'authenticated_owner_only' | 'tenant_rbac_scoped' | 'admin_only' | 'server_internal';
}

export interface CompositeIndexDefinition {
  collectionGroup: string;
  fields: Array<{ fieldPath: string; order: 'ASCENDING' | 'DESCENDING' }>;
  queryPurpose: string;
}

export const MAUKALOOP_DATA_DICTIONARY: CollectionDataDictionaryEntry[] = [
  {
    collectionName: 'users',
    documentPathPattern: '/users/{uid}',
    purpose: 'Student account profile, 20-field Opportunity Passport summary, and notification preferences.',
    primaryKey: 'uid',
    requiredFields: ['uid', 'updatedAt'],
    optionalFields: [
      'email',
      'displayName',
      'phoneNumber',
      'emailVerified',
      'academicStage',
      'degreeStream',
      'graduationYear',
      'skills',
      'targetCategories',
      'preferredWorkModes',
      'locationPreference',
      'savedOpportunityIds',
      'passportCompleted',
      'onboardingCompleted',
      'onboardingDismissed',
      'notificationPreferences',
      'createdAt',
      'role',
    ],
    ownershipModel: 'userId',
    readAccessSummary: 'Owner (request.auth.uid == uid) or active MaukaLoop Admin.',
    writeAccessSummary: 'Owner (cannot escalate role field) or Super Admin.',
    retentionAndDeletionPolicy: 'Permanently deleted upon verified personal account deletion request.',
    visibility: 'authenticated_owner_only',
  },
  {
    collectionName: 'user_applications',
    documentPathPattern: '/users/{uid}/applications/{applicationId}',
    purpose: 'User-scoped tracked applications across the 9 canonical MaukaLoop tracker stages.',
    primaryKey: 'applicationId',
    requiredFields: ['userId', 'opportunityId', 'stage', 'updatedAt'],
    optionalFields: ['title', 'organization', 'category', 'deadlineDate', 'notes', 'appliedDate', 'createdAt'],
    ownershipModel: 'userId',
    readAccessSummary: 'Owner (request.auth.uid == uid) or active MaukaLoop Admin.',
    writeAccessSummary: 'Owner only (userId immutable).',
    retentionAndDeletionPolicy: 'Permanently deleted upon personal account deletion.',
    visibility: 'authenticated_owner_only',
  },
  {
    collectionName: 'applications',
    documentPathPattern: '/applications/{applicationId}',
    purpose: 'Top-level application tracker collection synchronized with student tracker workspace.',
    primaryKey: 'applicationId',
    requiredFields: ['userId', 'opportunityId', 'stage', 'updatedAt'],
    optionalFields: ['title', 'organization', 'category', 'deadlineDate', 'notes', 'appliedDate', 'createdAt'],
    ownershipModel: 'userId',
    readAccessSummary: 'Owner (resource.data.userId == request.auth.uid) or active Admin.',
    writeAccessSummary: 'Owner only (userId immutable).',
    retentionAndDeletionPolicy: 'Permanently deleted upon personal account deletion.',
    visibility: 'authenticated_owner_only',
  },
  {
    collectionName: 'opportunities',
    documentPathPattern: '/opportunities/{opportunityId}',
    purpose: 'Canonical opportunity catalog with lifecycle governance and 11-field freshness metadata.',
    primaryKey: 'opportunityId',
    requiredFields: [
      'id',
      'title',
      'organization',
      'category',
      'deadlineDate',
      'deadlineType',
      'verificationStatus',
      'applicationUrl',
      'summary',
    ],
    optionalFields: [
      'lifecycleStatus',
      'freshnessMetadata',
      'organizationId',
      'campaignId',
      'parentProgramSeriesId',
      'cycleYear',
      'updatedAt',
    ],
    ownershipModel: 'platform_admin',
    readAccessSummary: 'Public read for Published & Verified listings; Moderator/Admin read for all states.',
    writeAccessSummary: 'Moderator/Admin/Super Admin only (organizations cannot publish directly).',
    retentionAndDeletionPolicy: 'Expired listings transition to Expired/Archived; historical cycles preserved.',
    visibility: 'public_verified_subset',
  },
  {
    collectionName: 'sources',
    documentPathPattern: '/sources/{sourceId}',
    purpose: 'Registered official opportunity sources and verification policies.',
    primaryKey: 'sourceId',
    requiredFields: ['id', 'name', 'baseUrl', 'category', 'trustLevel'],
    optionalFields: ['lastCheckedAt', 'lastHttpStatus', 'active', 'updatedAt'],
    ownershipModel: 'platform_admin',
    readAccessSummary: 'Active Admin, Moderator, or Viewer.',
    writeAccessSummary: 'Admin or Super Admin.',
    retentionAndDeletionPolicy: 'Retained for source provenance auditing.',
    visibility: 'admin_only',
  },
  {
    collectionName: 'ingestionRuns',
    documentPathPattern: '/ingestionRuns/{runId}',
    purpose: 'Execution logs for source ingestion and verification runs.',
    primaryKey: 'runId',
    requiredFields: ['id', 'sourceId', 'startedAt', 'status'],
    optionalFields: ['completedAt', 'itemsInspectCount', 'flaggedCount', 'errorSummary'],
    ownershipModel: 'system_worker',
    readAccessSummary: 'Active Admin, Moderator, or Viewer.',
    writeAccessSummary: 'Admin, Super Admin, or Server Worker.',
    retentionAndDeletionPolicy: 'Retained for 90 days.',
    visibility: 'admin_only',
  },
  {
    collectionName: 'moderationQueue',
    documentPathPattern: '/moderationQueue/{itemId}',
    purpose: 'Unified human moderation queue for ingested items, organization submissions, and freshness flags.',
    primaryKey: 'itemId',
    requiredFields: ['id', 'targetType', 'targetId', 'status', 'createdAt'],
    optionalFields: ['submittedByUid', 'organizationId', 'reviewedByUid', 'checklist', 'decisionNotes'],
    ownershipModel: 'platform_admin',
    readAccessSummary: 'Active Admin, Moderator, or Viewer.',
    writeAccessSummary: 'Active Moderator, Admin, or Super Admin (self-approval blocked).',
    retentionAndDeletionPolicy: 'Retained permanently as part of editorial provenance.',
    visibility: 'admin_only',
  },
  {
    collectionName: 'adminAuditLogs',
    documentPathPattern: '/adminAuditLogs/{logId}',
    purpose: 'Immutable administrative and moderation audit trail.',
    primaryKey: 'logId',
    requiredFields: ['id', 'timestamp', 'actorUid', 'action', 'targetType', 'targetId'],
    optionalFields: ['actorRole', 'summary', 'metadata'],
    ownershipModel: 'platform_admin',
    readAccessSummary: 'Active Admin, Moderator, or Viewer.',
    writeAccessSummary: 'Append-only creation by active Admin/Moderator; updates and deletes strictly forbidden.',
    retentionAndDeletionPolicy: 'Immutable permanent retention.',
    visibility: 'admin_only',
  },
  {
    collectionName: 'admins',
    documentPathPattern: '/admins/{uid}',
    purpose: 'Canonical server-managed administrative RBAC role records (super_admin, admin, moderator, viewer).',
    primaryKey: 'uid',
    requiredFields: ['uid', 'email', 'role', 'status', 'assignedAt', 'updatedAt'],
    optionalFields: ['displayName', 'provisionedVia', 'assignedByUid', 'revokedAt'],
    ownershipModel: 'platform_admin',
    readAccessSummary: 'Self (request.auth.uid == uid) or active Admin.',
    writeAccessSummary: 'Super Admin only (plus controlled initial Super Admin bootstrap migration).',
    retentionAndDeletionPolicy: 'Retained with status = "revoked" on role removal.',
    visibility: 'admin_only',
  },
  {
    collectionName: 'organizations',
    documentPathPattern: '/organizations/{organizationId}',
    purpose: 'Multi-tenant employer, university, research institute, and partner organization profiles.',
    primaryKey: 'organizationId',
    requiredFields: ['id', 'name', 'slug', 'type', 'status', 'verificationStatus', 'createdAt', 'updatedAt'],
    optionalFields: ['officialWebsite', 'officialEmailDomain', 'description', 'headquartersLocation'],
    ownershipModel: 'organizationId',
    readAccessSummary: 'Public read for Verified organizations; active organization members; MaukaLoop Admins.',
    writeAccessSummary: 'Organization Owner or Organization Admin of that organization; MaukaLoop Admins for verification.',
    retentionAndDeletionPolicy: 'Preserved even when individual team members delete personal accounts.',
    visibility: 'public_verified_subset',
  },
  {
    collectionName: 'organizationMembers',
    documentPathPattern: '/organizationMembers/{membershipId}',
    purpose: 'Multi-tenant RBAC membership mapping users to organizations with 1 of 6 Organization Roles.',
    primaryKey: 'membershipId',
    requiredFields: ['id', 'organizationId', 'userId', 'role', 'status', 'joinedAt'],
    optionalFields: ['email', 'displayName', 'invitedByUid'],
    ownershipModel: 'organizationId',
    readAccessSummary: 'Self (userId == request.auth.uid), active member of same organizationId, or MaukaLoop Admin.',
    writeAccessSummary: 'Organization Owner or Organization Admin of same organizationId (last Owner protected).',
    retentionAndDeletionPolicy: 'Revoked when member leaves or deletes personal account.',
    visibility: 'tenant_rbac_scoped',
  },
  {
    collectionName: 'organizationInvitations',
    documentPathPattern: '/organizationInvitations/{inviteId}',
    purpose: 'Time-limited team invitations scoped to an organization.',
    primaryKey: 'inviteId',
    requiredFields: ['id', 'organizationId', 'email', 'role', 'status', 'expiresAt', 'createdAt'],
    optionalFields: ['invitedByUid', 'acceptedAt', 'revokedAt'],
    ownershipModel: 'organizationId',
    readAccessSummary: 'Active Organization Owner/Admin of same organizationId or invited email recipient.',
    writeAccessSummary: 'Organization Owner/Admin of same organizationId.',
    retentionAndDeletionPolicy: 'Expired invitations automatically cleaned up by scheduled worker.',
    visibility: 'tenant_rbac_scoped',
  },
  {
    collectionName: 'organizationVerificationRequests',
    documentPathPattern: '/organizationVerificationRequests/{requestId}',
    purpose: 'Institutional/employer verification submissions and moderator review history.',
    primaryKey: 'requestId',
    requiredFields: ['id', 'organizationId', 'submittedByUid', 'status', 'submittedAt'],
    optionalFields: ['reviewedByUid', 'reviewedAt', 'reviewerFeedback', 'documentIds'],
    ownershipModel: 'organizationId',
    readAccessSummary: 'Active Organization Owner/Admin of same organizationId or MaukaLoop Moderator/Admin.',
    writeAccessSummary: 'Organization Owner/Admin (submit) or MaukaLoop Moderator/Admin (review decision).',
    retentionAndDeletionPolicy: 'Retained for institutional verification compliance.',
    visibility: 'tenant_rbac_scoped',
  },
  {
    collectionName: 'organizationVerificationDocuments',
    documentPathPattern: '/organizationVerificationDocuments/{documentId}',
    purpose: 'Metadata & randomized private storage paths for verification evidence (PDF/PNG/JPEG).',
    primaryKey: 'documentId',
    requiredFields: [
      'documentId',
      'organizationId',
      'uploadedByUid',
      'originalFileName',
      'mimeType',
      'sizeBytes',
      'storagePath',
      'uploadedAt',
      'verificationRequestId',
      'status',
    ],
    optionalFields: ['contentFingerprint', 'replacedByDocumentId', 'deletedAt'],
    ownershipModel: 'organizationId',
    readAccessSummary: 'Strictly private: Owning Organization Owner/Admin and MaukaLoop Moderator/Admin only.',
    writeAccessSummary: 'Owning Organization Owner/Admin and MaukaLoop Admin only.',
    retentionAndDeletionPolicy: 'Soft-deleted metadata + binary purge on document deletion.',
    visibility: 'tenant_rbac_scoped',
  },
  {
    collectionName: 'organizationOpportunities',
    documentPathPattern: '/organizationOpportunities/{submissionId}',
    purpose: 'Organization-authored opportunity drafts and moderation submissions.',
    primaryKey: 'submissionId',
    requiredFields: ['id', 'organizationId', 'title', 'category', 'lifecycleStatus', 'updatedAt'],
    optionalFields: ['submittedByUid', 'moderationNotes', 'publishedOpportunityId'],
    ownershipModel: 'organizationId',
    readAccessSummary: 'Active members of owning organizationId or MaukaLoop Moderator/Admin.',
    writeAccessSummary: 'Organization Owner, Admin, or Opportunity Manager of owning organizationId.',
    retentionAndDeletionPolicy: 'Retained with organization workspace.',
    visibility: 'tenant_rbac_scoped',
  },
  {
    collectionName: 'organizationCampaigns',
    documentPathPattern: '/organizationCampaigns/{campaignId}',
    purpose: 'Multi-opportunity campus/hiring/fellowship campaigns managed by organizations.',
    primaryKey: 'campaignId',
    requiredFields: ['id', 'organizationId', 'title', 'slug', 'status', 'opportunityIds', 'updatedAt'],
    optionalFields: ['summary', 'bannerTheme', 'startDate', 'endDate'],
    ownershipModel: 'organizationId',
    readAccessSummary: 'Public read when Published; active members of owning organizationId; MaukaLoop Admin.',
    writeAccessSummary: 'Organization Owner, Admin, or Campaign Manager of owning organizationId.',
    retentionAndDeletionPolicy: 'Retained with organization workspace.',
    visibility: 'public_verified_subset',
  },
  {
    collectionName: 'organizationNotifications',
    documentPathPattern: '/organizationNotifications/{notificationId}',
    purpose: 'In-app organization portal notifications for verification and submission updates.',
    primaryKey: 'notificationId',
    requiredFields: ['id', 'organizationId', 'type', 'title', 'createdAt', 'read'],
    optionalFields: ['message', 'targetId'],
    ownershipModel: 'organizationId',
    readAccessSummary: 'Active members of owning organizationId.',
    writeAccessSummary: 'System/Moderator creation; active member read-state toggle.',
    retentionAndDeletionPolicy: 'Retained for 90 days.',
    visibility: 'tenant_rbac_scoped',
  },
  {
    collectionName: 'organizationAuditLogs',
    documentPathPattern: '/organizationAuditLogs/{auditId}',
    purpose: 'Immutable tenant-scoped audit trail of organization actions.',
    primaryKey: 'auditId',
    requiredFields: ['id', 'organizationId', 'actorUid', 'action', 'timestamp'],
    optionalFields: ['actorEmail', 'actorRole', 'summary'],
    ownershipModel: 'organizationId',
    readAccessSummary: 'Organization Owner/Admin of owning organizationId or MaukaLoop Admin.',
    writeAccessSummary: 'Append-only creation; updates and deletes forbidden.',
    retentionAndDeletionPolicy: 'Immutable retention.',
    visibility: 'tenant_rbac_scoped',
  },
  {
    collectionName: 'analyticsEvents',
    documentPathPattern: '/analyticsEvents/{eventId}',
    purpose: 'Raw anonymized engagement events across the 8 controlled event types (zero student PII).',
    primaryKey: 'eventId',
    requiredFields: ['eventId', 'eventType', 'canonicalOrganizationId', 'occurredAtIso', 'occurredAtMs'],
    optionalFields: ['opportunityId', 'campaignId', 'coarseCategory', 'coarseAcademicStage'],
    ownershipModel: 'system_worker',
    readAccessSummary: 'Server aggregation pipeline and MaukaLoop Admin only.',
    writeAccessSummary: 'Server API ingestion endpoint only.',
    retentionAndDeletionPolicy: 'Raw events rolled up into aggregates and purged after 90 days.',
    visibility: 'server_internal',
  },
  {
    collectionName: 'analyticsAggregates',
    documentPathPattern: '/analyticsAggregates/{aggregateId}',
    purpose: 'Pre-aggregated, k-anonymized (k >= 3) organization and opportunity analytics.',
    primaryKey: 'aggregateId',
    requiredFields: ['organizationId', 'dateRange', 'generatedAtIso', 'observedCounts'],
    optionalFields: ['derivedMetrics', 'breakdowns'],
    ownershipModel: 'organizationId',
    readAccessSummary: 'Active members of owning organizationId (with analytics permission) or MaukaLoop Admin.',
    writeAccessSummary: 'Server aggregation worker only.',
    retentionAndDeletionPolicy: 'Retained as aggregate time-series.',
    visibility: 'tenant_rbac_scoped',
  },
  {
    collectionName: 'notificationOutbox',
    documentPathPattern: '/notificationOutbox/{outboxId}',
    purpose: 'Transactional email outbox with idempotency keys, template versions, and retry state.',
    primaryKey: 'outboxId',
    requiredFields: ['outboxId', 'idempotencyKey', 'templateType', 'recipientEmail', 'status', 'createdAtIso'],
    optionalFields: ['recipientUid', 'organizationId', 'attemptCount', 'nextAttemptAtIso', 'deliveryAttempts'],
    ownershipModel: 'system_worker',
    readAccessSummary: 'Server notification worker and MaukaLoop Admin only.',
    writeAccessSummary: 'Server domain services and notification worker only.',
    retentionAndDeletionPolicy: 'Sent items archived/purged after 30 days; dead-letter items retained for inspection.',
    visibility: 'server_internal',
  },
  {
    collectionName: 'workerRuns',
    documentPathPattern: '/workerRuns/{jobExecutionId}',
    purpose: 'Execution logs, checkpoints, and dead-letter records for the 10 scheduled workers.',
    primaryKey: 'jobExecutionId',
    requiredFields: ['jobExecutionId', 'jobName', 'idempotencyWindowKey', 'status', 'startedAtIso'],
    optionalFields: ['completedAtIso', 'processedCount', 'succeededCount', 'failedCount', 'checkpointCursor'],
    ownershipModel: 'system_worker',
    readAccessSummary: 'Active MaukaLoop Admin or Viewer.',
    writeAccessSummary: 'Server worker runner only.',
    retentionAndDeletionPolicy: 'Retained for 60 days.',
    visibility: 'admin_only',
  },
  {
    collectionName: 'accountDeletionJobs',
    documentPathPattern: '/accountDeletionJobs/{deletionJobId}',
    purpose: 'Step-by-step execution and retry records for personal account deletion requests.',
    primaryKey: 'deletionJobId',
    requiredFields: ['deletionJobId', 'targetUid', 'overallStatus', 'startedAtIso', 'steps'],
    optionalFields: ['completedAtIso', 'retryScheduledAtIso', 'preservedOrganizationIds'],
    ownershipModel: 'system_worker',
    readAccessSummary: 'Target user (during session) or MaukaLoop Super Admin.',
    writeAccessSummary: 'Server account lifecycle pipeline only.',
    retentionAndDeletionPolicy: 'Retained for 90 days for compliance verification.',
    visibility: 'server_internal',
  },
];

export const MAUKALOOP_COMPOSITE_INDEXES: CompositeIndexDefinition[] = [
  {
    collectionGroup: 'opportunities',
    fields: [
      { fieldPath: 'verificationStatus', order: 'ASCENDING' },
      { fieldPath: 'category', order: 'ASCENDING' },
      { fieldPath: 'deadlineDate', order: 'ASCENDING' },
    ],
    queryPurpose: 'Public discovery filtered by Verified status + category sorted by upcoming deadline.',
  },
  {
    collectionGroup: 'opportunities',
    fields: [
      { fieldPath: 'organizationId', order: 'ASCENDING' },
      { fieldPath: 'lifecycleStatus', order: 'ASCENDING' },
      { fieldPath: 'updatedAt', order: 'DESCENDING' },
    ],
    queryPurpose: 'Organization portal listing lookup by tenant organizationId and lifecycle state.',
  },
  {
    collectionGroup: 'moderationQueue',
    fields: [
      { fieldPath: 'status', order: 'ASCENDING' },
      { fieldPath: 'createdAt', order: 'ASCENDING' },
    ],
    queryPurpose: 'Moderator queue FIFO review ordering and SLA escalation checks.',
  },
  {
    collectionGroup: 'adminAuditLogs',
    fields: [
      { fieldPath: 'targetType', order: 'ASCENDING' },
      { fieldPath: 'timestamp', order: 'DESCENDING' },
    ],
    queryPurpose: 'Audit log filtering by resource type in reverse chronological order.',
  },
  {
    collectionGroup: 'analyticsEvents',
    fields: [
      { fieldPath: 'canonicalOrganizationId', order: 'ASCENDING' },
      { fieldPath: 'occurredAtMs', order: 'DESCENDING' },
    ],
    queryPurpose: 'Time-windowed organization analytics rollup.',
  },
  {
    collectionGroup: 'notificationOutbox',
    fields: [
      { fieldPath: 'status', order: 'ASCENDING' },
      { fieldPath: 'nextAttemptAtIso', order: 'ASCENDING' },
    ],
    queryPurpose: 'Scheduled worker polling for pending and retrying notification outbox records.',
  },
];

// ============================================================================
// IDEMPOTENT SCHEMA & ROLE MIGRATION RUNNER (PART 11.3)
// ============================================================================

export interface SchemaMigrationPlanResult {
  migrationId: string;
  mode: 'dry_run' | 'apply';
  executedAtIso: string;
  idempotentNoOp: boolean;
  actionsPlannedOrApplied: string[];
  recordsUpgradedCount: number;
}

const appliedMigrations = new Set<string>();

export function runIdempotentSchemaMigration(params: {
  migrationId: string;
  mode: 'dry_run' | 'apply';
  opportunitiesToBackfillFreshness?: Array<{ id: string; lastVerified?: string; freshnessMetadata?: unknown }>;
  nowIso?: string;
}): SchemaMigrationPlanResult {
  const nowIso = params.nowIso || new Date().toISOString();

  if (params.mode === 'apply' && appliedMigrations.has(params.migrationId)) {
    return {
      migrationId: params.migrationId,
      mode: params.mode,
      executedAtIso: nowIso,
      idempotentNoOp: true,
      actionsPlannedOrApplied: [
        `Migration "${params.migrationId}" was already applied; skipped idempotently.`,
      ],
      recordsUpgradedCount: 0,
    };
  }

  const actions: string[] = [];
  let count = 0;

  const opps = params.opportunitiesToBackfillFreshness || [];
  for (const opp of opps) {
    if (!opp.freshnessMetadata) {
      count++;
      actions.push(
        `Backfill 11-field freshnessMetadata on opportunity "${opp.id}" (defaulting freshnessStatus="Fresh").`
      );
    }
  }

  actions.push(
    'Ensure canonical /admins/{uid} role record exists for initial Super Admin so runtime RBAC does not rely on scattered email checks.'
  );

  if (params.mode === 'apply') {
    appliedMigrations.add(params.migrationId);
  }

  return {
    migrationId: params.migrationId,
    mode: params.mode,
    executedAtIso: nowIso,
    idempotentNoOp: false,
    actionsPlannedOrApplied: actions,
    recordsUpgradedCount: count,
  };
}

export function resetMigrationsForTests(): void {
  appliedMigrations.clear();
}
