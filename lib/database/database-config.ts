/**
 * MaukaLoop — Database Configuration & Migration Manifest (Prompt 19)
 */

import { loadBackendEnvConfig } from '@/lib/backend/config/env';
import {
  EXPECTED_REPOSITORY_MIGRATIONS_COUNT,
  EXPECTED_REPOSITORY_TABLE_COUNT,
  ORDERED_SQL_MIGRATION_FILES,
  type SqlMigrationFileName,
} from './types/database-types';

export {
  EXPECTED_REPOSITORY_MIGRATIONS_COUNT,
  EXPECTED_REPOSITORY_TABLE_COUNT,
  ORDERED_SQL_MIGRATION_FILES,
  type SqlMigrationFileName,
};

export interface DatabaseConnectionStatus {
  supabaseRemoteConfigured: boolean;
  supabaseUrl: string | null;
  projectRef: string | null;
  anonKeyConfigured: boolean;
  serviceRoleKeyConfigured: boolean;
  dbUrlConfigured: boolean;
  embeddedPostgresAvailable: boolean;
  migrationsCount: number;
  tableCount: number;
  expectedRepositoryMigrationsCount: number;
  expectedRepositoryTableCount: number;
  remoteSchemaVerified: boolean;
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
    migrationsCount: supabase.migrationsCount,
    tableCount: supabase.tableCount,
    expectedRepositoryMigrationsCount:
      supabase.expectedRepositoryMigrationsCount,
    expectedRepositoryTableCount: supabase.expectedRepositoryTableCount,
    remoteSchemaVerified: supabase.remoteSchemaVerified,
    firestoreDatabaseId: firebase.firestoreDatabaseId,
    firebaseProjectId: firebase.projectId,
    storageBucket: storage.bucketName,
    readinessStatus:
      supabase.readinessStatus === 'Configured but not verified'
        ? 'Configured but not verified'
        : 'Configured but awaiting credentials',
  };
}
