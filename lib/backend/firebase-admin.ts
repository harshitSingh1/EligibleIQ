/**
 * MaukaLoop — Server-Only Firebase Admin SDK Integration
 *
 * Strictly server-side module for interacting with the dedicated `maukaloop` Firebase project:
 * - Project ID: maukaloop
 * - Firestore Database ID: ai-studio-a0907ed4-b1cc-472e-9c9b-add3e7731d11
 * - Private Storage Bucket: maukaloop.firebasestorage.app
 *
 * Security Invariants:
 * 1. Never imported by client components.
 * 2. Never reads Admin credentials from NEXT_PUBLIC_* environment variables.
 * 3. Uses Firebase Admin Service Account credentials (FIREBASE_SERVICE_ACCOUNT_KEY or
 *    FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY) rather than S3 access keys.
 */

import type { App, ServiceAccount } from 'firebase-admin/app';
import type { Auth } from 'firebase-admin/auth';
import type { Firestore } from 'firebase-admin/firestore';
import type { Storage } from 'firebase-admin/storage';
import { loadBackendEnvConfig } from '@/lib/backend/config/env';

export interface ParsedServiceAccountCredentials {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}

/**
 * Parses Firebase Admin Service Account credentials from either:
 * 1. `FIREBASE_SERVICE_ACCOUNT_KEY` (raw JSON string or base64-encoded JSON)
 * 2. `FIREBASE_CLIENT_EMAIL` + `FIREBASE_PRIVATE_KEY` + `FIREBASE_PROJECT_ID`
 *
 * Returns `null` if service account credentials are not configured or are placeholders.
 */
export function parseServiceAccountCredentials(
  customEnv?: Record<string, string | undefined>
): ParsedServiceAccountCredentials | null {
  const env = customEnv ?? (typeof process !== 'undefined' ? process.env : {});
  const envReport = loadBackendEnvConfig(env);

  if (!envReport.config.firebase.hasAdminServiceAccountCredentials) {
    return null;
  }

  const rawJsonOrB64 = env.FIREBASE_SERVICE_ACCOUNT_KEY?.trim();
  if (rawJsonOrB64) {
    try {
      const jsonText = rawJsonOrB64.startsWith('{')
        ? rawJsonOrB64
        : Buffer.from(rawJsonOrB64, 'base64').toString('utf8');
      const parsed = JSON.parse(jsonText) as Record<string, unknown>;
      const projectId = String(
        parsed.project_id || parsed.projectId || envReport.config.firebase.projectId
      ).trim();
      const clientEmail = String(
        parsed.client_email || parsed.clientEmail || ''
      ).trim();
      const privateKey = String(
        parsed.private_key || parsed.privateKey || ''
      ).replace(/\\n/g, '\n');

      if (projectId && clientEmail && privateKey.includes('PRIVATE KEY')) {
        return { projectId, clientEmail, privateKey };
      }
    } catch {
      // Fall through to individual env vars if JSON parse fails
    }
  }

  const clientEmail = env.FIREBASE_CLIENT_EMAIL?.trim() || '';
  const privateKey = (env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n').trim();
  const projectId = envReport.config.firebase.projectId;

  if (clientEmail && privateKey.includes('PRIVATE KEY')) {
    return { projectId, clientEmail, privateKey };
  }

  return null;
}

/**
 * Returns an initialized Firebase Admin `App` bound to the `maukaloop` project and
 * `maukaloop.firebasestorage.app` bucket when Service Account credentials are provided.
 * Returns `null` when service account credentials are not configured.
 */
export function getFirebaseAdminApp(
  customEnv?: Record<string, string | undefined>
): App | null {
  const creds = parseServiceAccountCredentials(customEnv);
  if (!creds) {
    return null;
  }

  const envReport = loadBackendEnvConfig(customEnv);
  // Keep optional SDK failures inside the calling route's recovery boundary.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { cert, getApps, initializeApp } = require('firebase-admin/app') as typeof import('firebase-admin/app');
  const appName = `maukaloop-admin-${creds.projectId}`;
  const existing = getApps().find((a) => a.name === appName);
  if (existing) {
    return existing;
  }

  const serviceAccount: ServiceAccount = {
    projectId: creds.projectId,
    clientEmail: creds.clientEmail,
    privateKey: creds.privateKey,
  };

  return initializeApp(
    {
      credential: cert(serviceAccount),
      projectId: creds.projectId,
      storageBucket: envReport.config.storage.bucketName || 'maukaloop.firebasestorage.app',
    },
    appName
  );
}

export interface FirebaseAdminTestOverrides {
  auth?: Auth | null;
  firestore?: Firestore | null;
}

let testFirebaseAdminOverrides: FirebaseAdminTestOverrides | null = null;

export function setFirebaseAdminOverridesForTesting(
  overrides: FirebaseAdminTestOverrides | null
): void {
  if (process.env.NODE_ENV !== 'test') {
    throw new Error(
      'setFirebaseAdminOverridesForTesting cannot be called outside NODE_ENV=test.'
    );
  }
  testFirebaseAdminOverrides = overrides;
}

export function getFirebaseAdminAuth(
  customEnv?: Record<string, string | undefined>
): Auth | null {
  if (
    process.env.NODE_ENV === 'test' &&
    testFirebaseAdminOverrides?.auth !== undefined
  ) {
    return testFirebaseAdminOverrides.auth;
  }
  const app = getFirebaseAdminApp(customEnv);
  if (!app) return null;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { getAuth } = require('firebase-admin/auth') as typeof import('firebase-admin/auth');
  return getAuth(app);
}

export function getFirebaseAdminFirestore(
  customEnv?: Record<string, string | undefined>
): Firestore | null {
  if (
    process.env.NODE_ENV === 'test' &&
    testFirebaseAdminOverrides?.firestore !== undefined
  ) {
    return testFirebaseAdminOverrides.firestore;
  }
  const app = getFirebaseAdminApp(customEnv);
  if (!app) return null;
  const envReport = loadBackendEnvConfig(customEnv);
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { getFirestore } = require('firebase-admin/firestore') as typeof import('firebase-admin/firestore');
  return getFirestore(app, envReport.config.firebase.firestoreDatabaseId);
}

export function getFirebaseAdminStorage(
  customEnv?: Record<string, string | undefined>
): Storage | null {
  const app = getFirebaseAdminApp(customEnv);
  if (!app) return null;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { getStorage } = require('firebase-admin/storage') as typeof import('firebase-admin/storage');
  return getStorage(app);
}

/**
 * Uploads a binary verification document object to the configured Firebase Storage bucket
 * (`maukaloop.firebasestorage.app`) using Firebase Admin SDK credentials, and verifies
 * that the binary object can be downloaded back with matching byte length.
 */
export async function uploadAndVerifyFirebaseStorageObject(params: {
  storagePath: string;
  contentBytes: Uint8Array;
  mimeType: string;
  metadata?: Record<string, string>;
  customEnv?: Record<string, string | undefined>;
}): Promise<
  | {
      ok: true;
      bucketName: string;
      storagePath: string;
      persistedByteLength: number;
    }
  | {
      ok: false;
      reason: 'awaiting_service_account_credentials' | 'bucket_not_provisioned_or_unreachable';
      message: string;
    }
> {
  const envReport = loadBackendEnvConfig(params.customEnv);
  const bucketName =
    envReport.config.storage.bucketName || 'maukaloop.firebasestorage.app';
  const adminStorage = getFirebaseAdminStorage(params.customEnv);

  if (!adminStorage) {
    return {
      ok: false,
      reason: 'awaiting_service_account_credentials',
      message:
        'Firebase Admin Service Account credentials (FIREBASE_SERVICE_ACCOUNT_KEY or FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY) are not configured in the server environment.',
    };
  }

  try {
    const bucket = adminStorage.bucket(bucketName);
    const file = bucket.file(params.storagePath);
    const buffer = Buffer.from(params.contentBytes);

    await file.save(buffer, {
      resumable: false,
      contentType: params.mimeType,
      metadata: {
        cacheControl: 'private, no-store, max-age=0',
        metadata: params.metadata || {},
      },
    });

    const [downloaded] = await file.download();
    if (downloaded.byteLength !== buffer.byteLength) {
      return {
        ok: false,
        reason: 'bucket_not_provisioned_or_unreachable',
        message: `Downloaded byte length (${downloaded.byteLength}) did not match uploaded byte length (${buffer.byteLength}).`,
      };
    }

    return {
      ok: true,
      bucketName,
      storagePath: params.storagePath,
      persistedByteLength: downloaded.byteLength,
    };
  } catch (error) {
    return {
      ok: false,
      reason: 'bucket_not_provisioned_or_unreachable',
      message:
        error instanceof Error
          ? error.message
          : 'Failed to access Firebase Storage bucket.',
    };
  }
}

/**
 * Downloads a binary verification document object from Firebase Storage bucket
 * (`maukaloop.firebasestorage.app`) using Firebase Admin SDK credentials.
 */
export async function downloadFirebaseStorageObject(params: {
  storagePath: string;
  customEnv?: Record<string, string | undefined>;
}): Promise<
  | { ok: true; contentBytes: Uint8Array; bucketName: string }
  | { ok: false; message: string }
> {
  const envReport = loadBackendEnvConfig(params.customEnv);
  const bucketName =
    envReport.config.storage.bucketName || 'maukaloop.firebasestorage.app';
  const adminStorage = getFirebaseAdminStorage(params.customEnv);

  if (!adminStorage) {
    return {
      ok: false,
      message: 'Firebase Admin Service Account credentials are not configured.',
    };
  }

  try {
    const bucket = adminStorage.bucket(bucketName);
    const file = bucket.file(params.storagePath);
    const [downloaded] = await file.download();
    return {
      ok: true,
      contentBytes: new Uint8Array(downloaded),
      bucketName,
    };
  } catch (error) {
    return {
      ok: false,
      message:
        error instanceof Error
          ? error.message
          : 'Failed to download binary object from Firebase Storage.',
    };
  }
}
