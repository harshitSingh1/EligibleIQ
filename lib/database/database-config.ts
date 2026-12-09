/**
 * MaukaLoop — Database Configuration & Migration Manifest (Prompt 19)
 */

import { loadBackendEnvConfig } from '@/lib/backend/config/env';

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
] as const;

export type SqlMigrationFileName = (typeof ORDERED_SQL_MIGRATION_FILES)[number];

export interface DatabaseConnectionStatus {
  supabaseRemoteConfigured: boolean;
  supabaseUrl: string | null;
  projectRef: string | null;
  anonKeyConfigured: boolean;
  serviceRoleKeyConfigured: boolean;
  dbUrlConfigured: boolean;
  embeddedPostgresAvailable: boolean;
  firestoreDatabaseId: string;
  firebaseProjectId: string;
  storageBucket: string;
  readinessStatus:
    | 'Implemented and locally tested'
    | 'Implemented and deployed'
    | 'Configured but awaiting credentials'
    | 'Configured but not verified';
}

export function getDatabaseConnectionStatus(
  customEnv?: Record<string, string | undefined>
): DatabaseConnectionStatus {
  const report = loadBackendEnvConfig(customEnv);
  const { supabase, firebase, storage } = report.config;

  return {
    supabaseRemoteConfigured:
      Boolean(supabase.url) &&
      (supabase.serviceRoleKeyConfigured || supabase.dbUrlConfigured),
    supabaseUrl: supabase.url,
    projectRef: supabase.projectRef,
    anonKeyConfigured: supabase.anonKeyConfigured,
    serviceRoleKeyConfigured: supabase.serviceRoleKeyConfigured,
    dbUrlConfigured: supabase.dbUrlConfigured,
    embeddedPostgresAvailable: true,
    firestoreDatabaseId: firebase.firestoreDatabaseId,
    firebaseProjectId: firebase.projectId,
    storageBucket: storage.bucketName,
    readinessStatus: supabase.readinessStatus === 'Configured but not verified' ? 'Configured but not verified' : 'Configured but awaiting credentials',
  };
}
