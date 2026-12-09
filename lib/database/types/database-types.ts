/**
 * MaukaLoop — Complete Relational Database Types, Ownership Matrix & Operational Strategy (Prompt 19)
 *
 * Defines strongly-typed TypeScript interfaces for all 38 PostgreSQL tables across 10 SQL migrations,
 * the authoritative Database Ownership Matrix (Firebase Auth vs Supabase PostgreSQL vs Firebase Storage vs Firestore),
 * the Foreign Key Deletion Strategy Registry, and the Backup/Operational Strategy.
 */

export type PostgresRoleName = 'anon' | 'authenticated' | 'service_role';

export type RLSActorRole =
  | 'anonymous'
  | 'authenticated_student'
  | 'other_student'
  | 'org_owner'
  | 'org_admin'
  | 'org_editor'
  | 'org_viewer'
  | 'moderator'
  | 'verification_admin'
  | 'super_admin';

export interface RLSExecutionContext {
  role: PostgresRoleName;
  firebaseUid?: string | null;
  supabaseUserId?: string | null;
  email?: string | null;
  actorLabel?: RLSActorRole;
}

export const ORDERED_SQL_MIGRATION_FILES = [
  '0001_initial_schema.sql',
  '0002_identity_and_profiles.sql',
  '0003_organizations.sql',
  '0004_opportunities.sql',
  '0005_student_applications.sql',
  '0006_campaigns_and_submissions.sql',
  '0007_admin_and_moderation.sql',
  '0008_analytics_and_notifications.sql',
  '0009_rls_policies.sql',
  '0010_indexes_and_constraints.sql',
  '0011_supabase_auth_identity_bridge.sql',
  '0012_source_registry_and_ingestion.sql',
  '0013_extraction_intelligence_and_entity_resolution.sql',
  '0014_verification_and_data_quality_engine.sql',
  '0015_eligibility_matching_and_recommendations.sql',
  '0016_deadline_intelligence_and_notifications.sql',
  '0017_search_filtering_seo_and_public_discovery.sql',
  '0018_notification_delivery_infrastructure.sql',
  '0019_first_party_analytics_and_monitoring.sql',
  '0020_monetization_plans_and_entitlements.sql',
  '0021_durable_auth_persistence.sql',
  '0022_protect_auth_session_ledger.sql',
  '0023_identity_and_admin_security.sql',
  '0024_ownership_and_tenant_security.sql',
  '0025_exposure_and_audit_security.sql',
  '0026_nonmember_exposure_and_concurrency_security.sql',
] as const;

export type SqlMigrationFileName = (typeof ORDERED_SQL_MIGRATION_FILES)[number];

export const ALL_67_DOMAIN_POSTGRES_TABLES = [
  // 0002_identity_and_profiles.sql (5 tables)
  'profiles',
  'user_preferences',
  'user_notification_preferences',
  'user_data_exports',
  'account_deletion_jobs',
  // 0003_organizations.sql (6 tables)
  'organizations',
  'organization_memberships',
  'organization_invitations',
  'organization_verification_records',
  'organization_verification_documents',
  'organization_activity_events',
  // 0004_opportunities.sql (8 tables)
  'opportunity_categories',
  'opportunity_sources',
  'opportunities',
  'opportunity_eligibility',
  'opportunity_tags',
  'opportunity_cycles',
  'opportunity_freshness',
  'opportunity_change_history',
  // 0005_student_applications.sql (7 tables)
  'applications',
  'application_status_history',
  'application_notes',
  'application_reminders',
  'saved_opportunities',
  'collections',
  'collection_items',
  // 0006_campaigns_and_submissions.sql (4 tables)
  'campaigns',
  'campaign_opportunities',
  'opportunity_submissions',
  'submission_review_history',
  // 0007_admin_and_moderation.sql (5 tables)
  'platform_admins',
  'moderation_queue',
  'moderation_decisions',
  'admin_audit_events',
  'organization_audit_events',
  // 0008_analytics_and_notifications.sql (8 tables)
  'analytics_events',
  'analytics_daily_aggregates',
  'organization_analytics',
  'notification_outbox',
  'notification_delivery_attempts',
  'worker_runs',
  'worker_dead_letters',
  'scheduled_tasks',
  // 0011_supabase_auth_identity_bridge.sql (2 tables)
  'user_identity_links',
  'auth_session_records',
  // 0012_source_registry_and_ingestion.sql (7 tables)
  'source_connector_configs',
  'source_sync_jobs',
  'source_sync_checkpoints',
  'source_raw_records',
  'opportunity_provenance',
  'ingestion_review_items',
  'source_audit_history',
  // 0013_extraction_intelligence_and_entity_resolution.sql (2 tables)
  'source_extraction_cache',
  'opportunity_cross_source_links',
  // 0014_verification_and_data_quality_engine.sql (2 tables)
  'opportunity_link_verifications',
  'opportunity_quality_assessments',
  // 0015_eligibility_matching_and_recommendations.sql (1 table)
  'student_eligibility_evaluations',
  // 0016_deadline_intelligence_and_notifications.sql (1 table)
  'student_notifications',
  // 0018_notification_delivery_infrastructure.sql (3 tables)
  'student_channel_consents',
  'student_push_subscriptions',
  'notification_webhook_logs',
  // 0019_first_party_analytics_and_monitoring.sql (2 tables)
  'ingestion_health_logs',
  'system_health_snapshots',
  // 0020_monetization_plans_and_entitlements.sql (4 tables)
  'student_subscriptions',
  'organization_subscriptions',
  'sponsored_placements',
  'pricing_experiments',
] as const;

export const ALL_68_POSTGRES_TABLES = [
  // 0001_initial_schema.sql (1 table)
  'schema_migrations',
  ...ALL_67_DOMAIN_POSTGRES_TABLES,
] as const;

export const EXPECTED_REPOSITORY_MIGRATIONS_COUNT =
  ORDERED_SQL_MIGRATION_FILES.length;
export const EXPECTED_REPOSITORY_TABLE_COUNT = ALL_68_POSTGRES_TABLES.length;

// Backward-compatible exports for existing suites and modules
export const ALL_38_POSTGRES_TABLES = ALL_67_DOMAIN_POSTGRES_TABLES;
export const ALL_47_POSTGRES_TABLES = ALL_68_POSTGRES_TABLES;
export const ALL_43_POSTGRES_TABLES = ALL_67_DOMAIN_POSTGRES_TABLES;
export const ALL_41_POSTGRES_TABLES = ALL_67_DOMAIN_POSTGRES_TABLES;
export type PostgresTableName = (typeof ALL_68_POSTGRES_TABLES)[number];

export interface ProfileRow {
  firebase_uid: string;
  email: string;
  email_verified: boolean;
  display_name: string;
  primary_role: 'student' | 'organizer' | 'admin';
  account_status: 'active' | 'suspended' | 'pending_deletion' | 'deleted';
  education_level:
    | 'Class 9-10'
    | 'Class 11-12'
    | 'Undergraduate'
    | 'Postgraduate'
    | 'PhD / Research'
    | 'Recent Graduate'
    | 'Open to All';
  academic_stream: string;
  graduation_year: number | null;
  institution_name: string | null;
  citizenship: string;
  state_region: string | null;
  city: string | null;
  onboarding_completed: boolean;
  profile_completeness: number;
  firestore_whitelisted_doc: Record<string, unknown>;
  extended_passport_json: Record<string, unknown>;
  last_seen_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface OrganizationRow {
  id: string;
  slug: string;
  name: string;
  legal_name: string | null;
  org_type:
    | 'university'
    | 'company'
    | 'ngo'
    | 'government'
    | 'research_lab'
    | 'student_society'
    | 'foundation';
  website_url: string | null;
  official_email_domain: string | null;
  contact_email: string;
  description: string;
  verification_status:
    | 'unverified'
    | 'pending_review'
    | 'verified'
    | 'rejected'
    | 'suspended';
  verified_at: string | null;
  verified_by_uid: string | null;
  status: 'active' | 'suspended' | 'archived';
  created_by_uid: string;
  created_at: string;
  updated_at: string;
}

export interface OrganizationMembershipRow {
  id: string;
  organization_id: string;
  firebase_uid: string;
  org_role: 'owner' | 'admin' | 'editor' | 'viewer';
  status: 'active' | 'invited' | 'suspended' | 'revoked';
  invited_by_uid: string | null;
  joined_at: string;
  created_at: string;
  updated_at: string;
}

export interface OpportunityRow {
  id: string;
  slug: string;
  title: string;
  provider_name: string;
  organization_id: string | null;
  category_slug: string;
  source_id: string | null;
  summary: string;
  description: string;
  application_url: string;
  source_url: string;
  location_mode: 'Remote' | 'Hybrid' | 'In-Person' | 'Pan-India' | 'International';
  location_label: string;
  funding_type: 'Funded' | 'Stipend' | 'Prize' | 'Free' | 'Fee-Based' | 'Partial Aid';
  compensation_label: string;
  is_fully_funded: boolean;
  effort_level: 'Low' | 'Medium' | 'High' | 'Intensive';
  status:
    | 'draft'
    | 'pending_review'
    | 'changes_requested'
    | 'approved'
    | 'published'
    | 'rejected'
    | 'expired'
    | 'archived';
  verification_state: 'unverified' | 'pending' | 'verified' | 'disputed' | 'expired';
  is_verified: boolean;
  deadline_at: string | null;
  deadline_state:
    | 'open'
    | 'closing_soon'
    | 'urgent_48h'
    | 'rolling'
    | 'expired'
    | 'tba';
  published_at: string | null;
  approved_by_uid: string | null;
  last_verified_at: string | null;
  verified_by_uid: string | null;
  cycle_year: number;
  created_by_uid: string | null;
  created_at: string;
  updated_at: string;
}

export interface ApplicationRow {
  id: string;
  student_uid: string;
  opportunity_id: string;
  stage:
    | 'Discovered'
    | 'Saved'
    | 'Planning'
    | 'Preparing'
    | 'In Progress'
    | 'Applied'
    | 'Shortlisted / Interview'
    | 'Selected / Won'
    | 'Rejected / Archived';
  priority: 'Low' | 'Medium' | 'High' | 'Critical';
  progress_percent: number;
  checklist_state: unknown[];
  readiness_score: number;
  target_deadline_at: string | null;
  submitted_at: string | null;
  outcome_recorded_at: string | null;
  is_archived: boolean;
  created_at: string;
  updated_at: string;
}

export interface StudentEligibilityEvaluationRow {
  id: string;
  student_uid: string;
  opportunity_id: string;
  outcome: 'eligible' | 'potential_mismatch' | 'more_information_needed' | 'not_evaluated';
  relevance_score: number;
  relevance_band: 'Strong Match' | 'Relevant Fit' | 'General Track';
  group_bucket:
    | 'eligible_and_relevant'
    | 'eligible_lower_relevance'
    | 'more_information_needed'
    | 'potential_mismatch';
  requirement_evaluations_json: unknown[];
  matching_reasons_json: string[];
  mismatch_reasons_json: string[];
  missing_information_json: unknown[];
  profile_version_hash: string;
  opportunity_version_hash: string;
  evaluated_at: string;
}

export interface StudentNotificationRow {
  id: string;
  student_uid: string;
  opportunity_id: string | null;
  idempotency_key: string;
  priority: 'critical' | 'high' | 'normal' | 'informational';
  category_tab: 'deadlines' | 'applications' | 'updates';
  title: string;
  message: string;
  why_alerted: string;
  next_action_label: string;
  deep_link_tab: 'discover' | 'tracker' | 'dashboard' | 'passport' | 'settings';
  deep_link_opportunity_id: string | null;
  is_read: boolean;
  read_at: string | null;
  is_dismissed: boolean;
  dismissed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface DatabaseOwnershipMatrixEntry {
  domainEntity: string;
  authoritativeSystem:
    | 'Firebase Authentication'
    | 'Firebase Authentication + Supabase Auth / PostgreSQL session ledger'
    | 'Firestore (ai-studio-a0907ed4-b1cc-472e-9c9b-add3e7731d11)'
    | 'Not durably wired'
    | 'Supabase PostgreSQL'
    | 'Firebase Storage (maukaloop.firebasestorage.app)'
    | 'Firestore (ai-studio-a0907ed4-b1cc-472e-9c9b-add3e7731d11) + Supabase PostgreSQL';
  postgresTables: string[];
  firestoreCollection: string | null;
  storageBucketPrefix: string | null;
  syncAndMigrationDirection: string;
  accountDeletionPolicy: 'CASCADE_DELETE' | 'ANONYMIZE_SET_NULL' | 'RESTRICT_IF_SOLE_OWNER' | 'IMMUTABLE_AUDIT_RETAIN';
}

export const MAUKALOOP_DATABASE_OWNERSHIP_MATRIX: DatabaseOwnershipMatrixEntry[] = [
  {
    domainEntity: 'User Identity, Sessions & JWT Verification',
    authoritativeSystem: 'Firebase Authentication + Supabase Auth / PostgreSQL session ledger',
    postgresTables: ['profiles', 'user_identity_links', 'auth_session_records'],
    firestoreCollection: null,
    storageBucketPrefix: null,
    syncAndMigrationDirection: 'Firebase UID and verified Supabase UUID mappings; migration 0021 required for durable Supabase sessions',
    accountDeletionPolicy: 'CASCADE_DELETE',
  },
  {
    domainEntity: 'Student Profiles & 20-Field Eligibility Passport',
    authoritativeSystem: 'Firestore (ai-studio-a0907ed4-b1cc-472e-9c9b-add3e7731d11)',
    postgresTables: ['profiles', 'user_preferences', 'user_notification_preferences'],
    firestoreCollection: 'users',
    storageBucketPrefix: null,
    syncAndMigrationDirection: 'Firestore users + studentPrivateState; relational schema is a future explicit migration target',
    accountDeletionPolicy: 'CASCADE_DELETE',
  },
  {
    domainEntity: 'Public Opportunity Catalog, Eligibility, Tags, Cycles & Freshness',
    authoritativeSystem: 'Firestore (ai-studio-a0907ed4-b1cc-472e-9c9b-add3e7731d11)',
    postgresTables: [
      'opportunity_categories',
      'opportunity_sources',
      'opportunities',
      'opportunity_eligibility',
      'opportunity_tags',
      'opportunity_cycles',
      'opportunity_freshness',
      'opportunity_change_history',
    ],
    firestoreCollection: 'opportunities',
    storageBucketPrefix: null,
    syncAndMigrationDirection: 'Firestore /opportunities -> PostgreSQL opportunities + normalized child tables (ON DELETE RESTRICT on opportunities)',
    accountDeletionPolicy: 'ANONYMIZE_SET_NULL',
  },
  {
    domainEntity: 'Student Tracked Applications, Notes, Reminders, Saved Items & Collections',
    authoritativeSystem: 'Firestore (ai-studio-a0907ed4-b1cc-472e-9c9b-add3e7731d11)',
    postgresTables: [
      'applications',
      'application_status_history',
      'application_notes',
      'application_reminders',
      'saved_opportunities',
      'collections',
      'collection_items',
    ],
    firestoreCollection: 'applications',
    storageBucketPrefix: null,
    syncAndMigrationDirection: 'Firestore applications + studentApplicationDetails; legacy nested records reconciled on read; reminders/collections remain local pending durable adapters',
    accountDeletionPolicy: 'CASCADE_DELETE',
  },
  {
    domainEntity: 'Organizations, Team Memberships, Invitations & Activity Events',
    authoritativeSystem: 'Firestore (ai-studio-a0907ed4-b1cc-472e-9c9b-add3e7731d11)',
    postgresTables: [
      'organizations',
      'organization_memberships',
      'organization_invitations',
      'organization_activity_events',
    ],
    firestoreCollection: 'organizations',
    storageBucketPrefix: null,
    syncAndMigrationDirection: 'Firestore organizations + organizationMemberships + organizationInvitations; future PostgreSQL cutover only after reconciliation',
    accountDeletionPolicy: 'RESTRICT_IF_SOLE_OWNER',
  },
  {
    domainEntity: 'Organization Verification Records & Private Binary Documents',
    authoritativeSystem: 'Firebase Storage (maukaloop.firebasestorage.app)',
    postgresTables: [
      'organization_verification_records',
      'organization_verification_documents',
    ],
    firestoreCollection: 'organizationVerificationDocs',
    storageBucketPrefix: 'orgs/{organizationId}/verification/',
    syncAndMigrationDirection: 'Storage and durable metadata integration pending; uploads unavailable until verified',
    accountDeletionPolicy: 'ANONYMIZE_SET_NULL',
  },
  {
    domainEntity: 'Organizer Campaigns, Submissions & Moderation Queue',
    authoritativeSystem: 'Firestore (ai-studio-a0907ed4-b1cc-472e-9c9b-add3e7731d11)',
    postgresTables: [
      'campaigns',
      'campaign_opportunities',
      'opportunity_submissions',
      'submission_review_history',
      'moderation_queue',
      'moderation_decisions',
    ],
    firestoreCollection: 'organizationOpportunitySubmissions',
    storageBucketPrefix: null,
    syncAndMigrationDirection: 'Firestore organizationOpportunitySubmissions + campaigns; durable moderator publication integration pending',
    accountDeletionPolicy: 'ANONYMIZE_SET_NULL',
  },
  {
    domainEntity: 'Platform Admins & Immutable Security Audit Trails',
    authoritativeSystem: 'Firestore (ai-studio-a0907ed4-b1cc-472e-9c9b-add3e7731d11)',
    postgresTables: [
      'platform_admins',
      'admin_audit_events',
      'organization_audit_events',
    ],
    firestoreCollection: 'admins',
    storageBucketPrefix: null,
    syncAndMigrationDirection: 'Firestore admins + adminAuditLogs; no implicit authority switch',
    accountDeletionPolicy: 'IMMUTABLE_AUDIT_RETAIN',
  },
  {
    domainEntity: 'Privacy-Safe k-Anonymous Analytics, Notification Outbox & Worker Runs',
    authoritativeSystem: 'Not durably wired',
    postgresTables: [
      'analytics_events',
      'analytics_daily_aggregates',
      'organization_analytics',
      'notification_outbox',
      'notification_delivery_attempts',
      'worker_runs',
      'worker_dead_letters',
      'scheduled_tasks',
    ],
    firestoreCollection: null,
    storageBucketPrefix: null,
    syncAndMigrationDirection: 'PostgreSQL schema exists; durable worker/outbox/analytics adapters and remote verification pending',
    accountDeletionPolicy: 'ANONYMIZE_SET_NULL',
  },
];

export interface ForeignKeyDeletionRule {
  childTable: PostgresTableName;
  foreignKeyColumn: string;
  parentTable: PostgresTableName;
  onDeleteAction: 'CASCADE' | 'RESTRICT' | 'SET NULL';
  rationale: string;
}

export const MAUKALOOP_FOREIGN_KEY_DELETION_RULES: ForeignKeyDeletionRule[] = [
  {
    childTable: 'user_preferences',
    foreignKeyColumn: 'firebase_uid',
    parentTable: 'profiles',
    onDeleteAction: 'CASCADE',
    rationale: 'Personal student preferences must be purged when the user profile is deleted.',
  },
  {
    childTable: 'user_notification_preferences',
    foreignKeyColumn: 'firebase_uid',
    parentTable: 'profiles',
    onDeleteAction: 'CASCADE',
    rationale: 'Notification settings belong exclusively to the student profile.',
  },
  {
    childTable: 'applications',
    foreignKeyColumn: 'student_uid',
    parentTable: 'profiles',
    onDeleteAction: 'CASCADE',
    rationale: 'Student applications are private personal data purged on account deletion.',
  },
  {
    childTable: 'applications',
    foreignKeyColumn: 'opportunity_id',
    parentTable: 'opportunities',
    onDeleteAction: 'RESTRICT',
    rationale: 'Opportunities with active student applications cannot be hard-deleted; they must be archived or expired instead.',
  },
  {
    childTable: 'saved_opportunities',
    foreignKeyColumn: 'opportunity_id',
    parentTable: 'opportunities',
    onDeleteAction: 'RESTRICT',
    rationale: 'Prevents accidental hard-deletion of opportunities saved by students.',
  },
  {
    childTable: 'organizations',
    foreignKeyColumn: 'created_by_uid',
    parentTable: 'profiles',
    onDeleteAction: 'RESTRICT',
    rationale: 'Blocks deleting a profile that is still the creator/sole owner of an active organization until ownership is transferred.',
  },
  {
    childTable: 'organization_verification_documents',
    foreignKeyColumn: 'verification_record_id',
    parentTable: 'organization_verification_records',
    onDeleteAction: 'RESTRICT',
    rationale: 'Prevents deleting verification records while compliance document metadata is attached.',
  },
  {
    childTable: 'moderation_decisions',
    foreignKeyColumn: 'queue_item_id',
    parentTable: 'moderation_queue',
    onDeleteAction: 'RESTRICT',
    rationale: 'Preserves moderation decision history against queue item deletion.',
  },
  {
    childTable: 'admin_audit_events',
    foreignKeyColumn: 'actor_uid',
    parentTable: 'profiles',
    onDeleteAction: 'SET NULL',
    rationale: 'Retains immutable audit trail while anonymizing actor_uid if a user profile is deleted.',
  },
  {
    childTable: 'organization_audit_events',
    foreignKeyColumn: 'actor_uid',
    parentTable: 'profiles',
    onDeleteAction: 'SET NULL',
    rationale: 'Retains organization audit trail while anonymizing actor_uid on user deletion.',
  },
];

export const MAUKALOOP_DB_OPERATIONS_STRATEGY = {
  backupPolicy: {
    pointInTimeRecovery: 'Supabase PITR (WAL archival) with 7-day rolling window in staging and 30-day retention in production.',
    dailySnapshots: 'Automated daily logical pg_dump snapshots of public schema + schema_migrations checksum verification.',
    auditLogRetention: 'Immutable admin_audit_events and organization_audit_events retained for 7 years with BEFORE UPDATE OR DELETE trigger protection.',
  },
  connectionPooling: {
    mode: 'Supavisor transaction-mode pooler (port 6543) for serverless API routes; session/direct connection (port 5432) strictly for DDL migrations.',
    rlsContextIsolation: 'All user-scoped queries execute inside an explicit BEGIN ... COMMIT transaction using SET LOCAL ROLE and set_config(..., true) so pooled connections never leak identity across requests.',
  },
  rollbackProcedure: {
    ddlMigrations: 'Forward-only versioned migrations (0001-0026) with pre-migration snapshot and non-destructive dual-read fallback to Firestore ai-studio-a0907ed4-b1cc-472e-9c9b-add3e7731d11.',
  },
} as const;
