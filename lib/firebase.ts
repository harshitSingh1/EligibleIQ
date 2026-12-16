'use client';

import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, type Auth } from 'firebase/auth';
import { getFirestore, doc, getDocFromServer } from 'firebase/firestore';
import firebaseConfig from '@/firebase-applet-config.json';

function cleanClientEnv(val: string | undefined, fallback: string): string {
  if (!val) return fallback;
  const trimmed = val.trim();
  if (
    !trimmed ||
    trimmed.startsWith('MY_') ||
    trimmed.startsWith('YOUR_') ||
    trimmed.startsWith('REPLACE_')
  ) {
    return fallback;
  }
  return trimmed;
}

export const resolvedFirebaseClientConfig = {
  // This is a browser-visible Firebase Web key, not an Admin credential.
  // Never use a committed credential as a fallback.
  apiKey: cleanClientEnv(process.env.NEXT_PUBLIC_FIREBASE_API_KEY, ''),
  authDomain: cleanClientEnv(
    process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
    firebaseConfig.authDomain || 'maukaloop.firebaseapp.com'
  ),
  projectId: cleanClientEnv(
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    firebaseConfig.projectId || 'maukaloop'
  ),
  storageBucket: cleanClientEnv(
    process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
    firebaseConfig.storageBucket || 'maukaloop.firebasestorage.app'
  ),
  messagingSenderId: cleanClientEnv(
    process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
    firebaseConfig.messagingSenderId || '1049868295882'
  ),
  appId: cleanClientEnv(
    process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
    firebaseConfig.appId || '1:1049868295882:web:4211dba5d3a869184a9e33'
  ),
  firestoreDatabaseId: cleanClientEnv(
    process.env.NEXT_PUBLIC_FIRESTORE_DATABASE_ID,
    firebaseConfig.firestoreDatabaseId ||
      'ai-studio-a0907ed4-b1cc-472e-9c9b-add3e7731d11'
  ),
};

const app =
  getApps().length > 0
    ? getApp()
    : initializeApp(resolvedFirebaseClientConfig);

export const db = getFirestore(
  app,
  resolvedFirebaseClientConfig.firestoreDatabaseId
);

let resolvedAuth: Auth | null = null;
if (resolvedFirebaseClientConfig.apiKey) {
  try {
    resolvedAuth = getAuth(app);
  } catch {
    resolvedAuth = null;
  }
}

export const auth: Auth | null = resolvedAuth;
export const googleProvider = new GoogleAuthProvider();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  void error;
  void path;
  // Do not emit account emails, provider identities, or document paths into logs.
  console.error('Firestore operation failed:', operationType);
  throw new Error(`Firestore ${operationType} operation failed.`);
}

let connectionTested = false;

export async function testFirestoreConnection(): Promise<void> {
  if (connectionTested) return;
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

/**
 * Defensive payload sanitization helpers matching firebase-blueprint.json bounds
 */
export function sanitizeString(val: string | undefined | null, maxLength: number, fallback = ''): string {
  const cleaned = (val ?? fallback).trim();
  if (!cleaned && fallback) return fallback.slice(0, maxLength);
  return cleaned.slice(0, maxLength);
}

export function sanitizeId(val: string): string {
  return val.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);
}

export function sanitizeStringArray(arr: string[] | undefined | null, maxItems: number, maxItemLength = 50): string[] {
  if (!Array.isArray(arr)) return [];
  return arr
    .map((item) => String(item).trim().slice(0, maxItemLength))
    .filter((item) => item.length > 0)
    .slice(0, maxItems);
}
