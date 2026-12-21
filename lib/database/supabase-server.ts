/**
 * MaukaLoop — Server-Side Supabase & Transaction-Scoped PostgreSQL Executor (Prompt 19)
 *
 * Provides:
 * 1. Remote Supabase client factory (`@supabase/supabase-js`) when `SUPABASE_URL` and keys are configured.
 * 2. Embedded real PostgreSQL 16 engine (`@electric-sql/pglite`) for local execution, schema verification,
 *    and genuine database-enforced Row-Level Security (RLS) policy evaluation.
 * 3. Transaction-scoped RLS execution (`executeWithRLSContext`) using:
 *      BEGIN;
 *      SET LOCAL ROLE <anon|authenticated|service_role>;
 *      SELECT set_config('app.current_firebase_uid', $1, true);
 *      SELECT set_config('app.current_user_email', $2, true);
 *      SELECT set_config('request.jwt.claims', $3, true);
 *      ...
 *      COMMIT;
 *    so connection-pooled transactions NEVER leak user identity context across requests.
 */

import { createClient, SupabaseClient } from '@supabase/supabase-js';
import type { PGlite } from '@electric-sql/pglite';
import { loadBackendEnvConfig, isNonPlaceholderSecret } from '@/lib/backend/config/env';
import { RLSExecutionContext } from './types/database-types';

let sharedPGliteInstance: PGlite | null = null;
let sharedPGliteInitialized = false;
const activePGliteInstances = new Set<PGlite>();

/**
 * Creates a server-side Supabase client if remote credentials are configured.
 * Never exposes service_role keys to client components.
 */
export function createServerSupabaseClient(options?: {
  useServiceRole?: boolean;
  accessToken?: string;
  customEnv?: Record<string, string | undefined>;
}): SupabaseClient | null {
  const env = options?.customEnv ?? process.env;
  const report = loadBackendEnvConfig(env);
  const url = report.config.supabase.url;
  if (!url) {
    return null;
  }

  const key = options?.useServiceRole
    ? env.SUPABASE_SERVICE_ROLE_KEY
    : env.SUPABASE_ANON_KEY || env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!isNonPlaceholderSecret(key)) {
    return null;
  }

  return createClient(url, key!, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: options?.accessToken
      ? {
          headers: {
            Authorization: `Bearer ${options.accessToken}`,
          },
        }
      : undefined,
  });
}

/**
 * Returns a singleton in-memory PostgreSQL instance powered by `@electric-sql/pglite`.
 */
export async function getOrCreateEmbeddedPostgres(): Promise<PGlite> {
  if (process.env.NODE_ENV !== 'test') throw new Error('Embedded PostgreSQL is reserved for isolated tests; configure a durable repository.');
  const { PGlite } = await import('@electric-sql/pglite');
  if (!sharedPGliteInstance || sharedPGliteInstance.closed) {
    sharedPGliteInstance = new PGlite();
    sharedPGliteInitialized = false;
    activePGliteInstances.add(sharedPGliteInstance);
  }
  return sharedPGliteInstance;
}

/**
 * Creates an isolated fresh PostgreSQL instance (useful for isolated test suites).
 */
export async function createIsolatedPostgresInstance(): Promise<PGlite> {
  const { PGlite } = await import('@electric-sql/pglite');
  const instance = new PGlite();
  activePGliteInstances.add(instance);
  return instance;
}

/**
 * Closes a specific isolated PGlite instance if open.
 */
export async function closeIsolatedPostgresInstance(
  db?: PGlite | null
): Promise<void> {
  if (!db) return;
  activePGliteInstances.delete(db);
  if (db === sharedPGliteInstance) {
    sharedPGliteInstance = null;
    sharedPGliteInitialized = false;
  }
  if (!db.closed) {
    try {
      await db.close();
    } catch {
      // Ignore already-closed or teardown errors
    }
  }
}

/**
 * Closes all tracked embedded/isolated PGlite instances and resets singleton state.
 */
export async function closeAllEmbeddedPostgresInstances(): Promise<void> {
  const instances = Array.from(activePGliteInstances);
  activePGliteInstances.clear();
  sharedPGliteInstance = null;
  sharedPGliteInitialized = false;
  for (const instance of instances) {
    if (!instance.closed) {
      try {
        await instance.close();
      } catch {
        // Ignore teardown errors
      }
    }
  }
}

export function isEmbeddedPostgresMigrated(): boolean {
  return sharedPGliteInitialized && Boolean(sharedPGliteInstance && !sharedPGliteInstance.closed);
}

export function markEmbeddedPostgresMigrated(migrated: boolean): void {
  sharedPGliteInitialized = migrated;
}

/**
 * Executes a callback inside an explicit PostgreSQL transaction (`BEGIN ... COMMIT / ROLLBACK`)
 * with transaction-local role switching (`SET LOCAL ROLE`) and transaction-local identity claims
 * (`set_config(..., true)`).
 *
 * This guarantees:
 * 1. Genuine PostgreSQL Row-Level Security (RLS) evaluation (not service_role bypass).
 * 2. Zero session leakage across pooled connections because `SET LOCAL` and `set_config(..., true)`
 *    automatically reset when the transaction ends.
 */
export async function executeWithRLSContext<T>(
  db: PGlite,
  context: RLSExecutionContext,
  fn: (txQuery: <R = Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<{ rows: R[] }>) => Promise<T>
): Promise<T> {
  const role = context.role;
  if (role !== 'anon' && role !== 'authenticated' && role !== 'service_role') {
    throw new Error(`Invalid PostgreSQL role: ${String(role)}`);
  }

  const firebaseUid = context.firebaseUid ?? '';
  const supabaseUserId = context.supabaseUserId ?? '';
  const email = context.email ?? '';
  const effectiveSub = supabaseUserId || firebaseUid || undefined;
  const jwtClaimsJson = JSON.stringify({
    sub: effectiveSub,
    user_id: firebaseUid || effectiveSub,
    email: email || undefined,
    role,
  });

  await db.query('BEGIN');
  try {
    // Set transaction-local claims before switching to restricted role
    await db.query(`SELECT set_config('app.current_firebase_uid', $1, true)`, [
      firebaseUid,
    ]);
    await db.query(`SELECT set_config('app.current_supabase_user_id', $1, true)`, [
      supabaseUserId,
    ]);
    await db.query(`SELECT set_config('app.current_user_email', $1, true)`, [
      email,
    ]);
    await db.query(`SELECT set_config('request.jwt.claims', $1, true)`, [
      jwtClaimsJson,
    ]);

    // Switch active transaction role so PostgreSQL enforces RLS policies for anon/authenticated
    await db.exec(`SET LOCAL ROLE ${role}`);

    const txQuery = async <R = Record<string, unknown>>(
      sql: string,
      params?: unknown[]
    ): Promise<{ rows: R[] }> => {
      const res = await db.query<R>(sql, params);
      return { rows: res.rows };
    };

    const result = await fn(txQuery);
    await db.query('COMMIT');
    return result;
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  }
}
