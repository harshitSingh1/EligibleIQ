import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { User } from 'firebase/auth';
import { AuthSessionCoordinator } from '@/lib/auth/session-lifecycle';
import {
  buildChildEnvironment,
  parseRunWithEnvArgs,
  resolveCommandArgs,
} from '@/scripts/run-with-env.mjs';

const SAVED_FIREBASE_API_KEY = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;

describe('C02.03B.03 — Firebase Auth Null-Safety & Cross-Platform Runner Regression Suite', () => {
  beforeEach(() => {
    delete process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
  });

  afterEach(() => {
    if (SAVED_FIREBASE_API_KEY !== undefined) {
      process.env.NEXT_PUBLIC_FIREBASE_API_KEY = SAVED_FIREBASE_API_KEY;
    } else {
      delete process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
    }
  });

  it('exports auth as null when runtime NEXT_PUBLIC_FIREBASE_API_KEY is absent instead of crashing on module import', async () => {
    const firebaseMod = await import('@/lib/firebase');
    expect(firebaseMod.resolvedFirebaseClientConfig.apiKey).toBe('');
    expect(firebaseMod.auth).toBeNull();
    expect(firebaseMod.db).toBeDefined();
  });

  it('fails closed with auth/provider-not-configured on sign-in, sign-up, and password reset when Firebase auth is null, and completes signOut safely', async () => {
    const { firebaseAuthAdapter } = await import('@/lib/auth/firebase-auth-adapter');

    await expect(firebaseAuthAdapter.signInWithGoogle()).rejects.toMatchObject({
      code: 'auth/provider-not-configured',
    });
    await expect(
      firebaseAuthAdapter.signInWithEmail('student@iitb.ac.in', 'TestPass123!')
    ).rejects.toMatchObject({
      code: 'auth/provider-not-configured',
    });
    await expect(
      firebaseAuthAdapter.signUpWithEmail('student@iitb.ac.in', 'TestPass123!', 'Ananya')
    ).rejects.toMatchObject({
      code: 'auth/provider-not-configured',
    });
    await expect(
      firebaseAuthAdapter.sendPasswordReset('student@iitb.ac.in')
    ).rejects.toMatchObject({
      code: 'auth/provider-not-configured',
    });
    await expect(
      firebaseAuthAdapter.requestPhoneOtp('+919876543210')
    ).rejects.toMatchObject({
      code: 'auth/provider-not-configured',
    });

    // Non-browser SSR environment safely skips window server-session DELETE without throwing on null auth
    await expect(firebaseAuthAdapter.signOut()).resolves.toBeUndefined();
  });

  it('throws Account changed when studentApiRequest attempts a Firebase request while auth is null', async () => {
    const { studentApiRequest } = await import('@/lib/auth/student-api-client');

    await expect(
      studentApiRequest(
        {
          kind: 'firebase',
          authenticated: true,
          emailVerified: true,
          canonicalUid: 'fb-uid-123',
          firebaseUid: 'fb-uid-123',
          supabaseUserId: null,
          email: 'student@iitb.ac.in',
          displayName: 'Ananya',
          verifiedFirebaseAdminRole: 'none',
          capabilities: {
            canAccessStudentApi: true,
            canPerformDirectFirestoreStudentActions: true,
            canPerformAdminFirestoreActions: false,
          },
        },
        '/api/v1/users/me',
        'GET'
      )
    ).rejects.toThrow('Account changed.');
  });

  it('settles AuthSessionCoordinator cleanly without hanging authReady when auth is null and clears state on sign-out or account switch', async () => {
    let activeUser: User | null = null;
    const coordinator = new AuthSessionCoordinator({
      fetchSupabaseSession: async () => ({
        status: 'unauthenticated',
        code: 'AUTH_UNAUTHENTICATED',
      }),
      refreshSupabaseSession: async () => ({
        status: 'unauthenticated',
        code: 'AUTH_UNAUTHENTICATED',
      }),
      getCurrentFirebaseUser: () => activeUser,
      resolveFirebaseAdminRole: async () => 'none',
    });

    // Initial startup when Firebase auth is null must resolve authReady=true in guest state (never stuck loading)
    const initialSnap = await coordinator.handleFirebaseAuthEvent(null);
    expect(initialSnap.authReady).toBe(true);
    expect(initialSnap.isRestoring).toBe(false);
    expect(initialSnap.firebaseUser).toBeNull();
    expect(initialSnap.supabaseSession).toBeNull();

    // Sign in as User A -> switch directly to User B -> then sign out cleanly
    const makeFakeUser = (uid: string, email: string): User =>
      ({
        uid,
        email,
        emailVerified: true,
        displayName: email.split('@')[0],
        phoneNumber: null,
        providerData: [{ providerId: 'google.com' }],
        getIdToken: async () => `token-${uid}`,
        getIdTokenResult: async () => ({ claims: {} }),
      }) as unknown as User;

    activeUser = makeFakeUser('uid-a', 'a@iitb.ac.in');
    const userASnap = await coordinator.handleFirebaseAuthEvent(activeUser);
    expect(userASnap.authReady).toBe(true);
    expect(userASnap.firebaseUser?.uid).toBe('uid-a');

    activeUser = makeFakeUser('uid-b', 'b@iitb.ac.in');
    const userBSnap = await coordinator.handleFirebaseAuthEvent(activeUser);
    expect(userBSnap.authReady).toBe(true);
    expect(userBSnap.firebaseUser?.uid).toBe('uid-b');

    coordinator.beginLogout('uid-b');
    activeUser = null;
    const lockedSnap = await coordinator.handleFirebaseAuthEvent(null);
    expect(lockedSnap.localAccessBlocked).toBe(true);
    expect(lockedSnap.firebaseUser).toBeNull();

    const signedOutSnap = coordinator.markSignedOut();
    expect(signedOutSnap.authReady).toBe(true);
    expect(signedOutSnap.localAccessBlocked).toBe(false);
    expect(signedOutSnap.firebaseUser).toBeNull();
    expect(signedOutSnap.supabaseSession).toBeNull();
    coordinator.dispose();
  });

  it('guards SettingsWorkspace password reset cleanly when auth is null', () => {
    const settingsSource = fs.readFileSync(
      path.join(process.cwd(), 'components', 'SettingsWorkspace.tsx'),
      'utf8'
    );
    expect(settingsSource).toContain("if (!auth) {");
    expect(settingsSource).toContain(
      'Password reset is not configured in this environment.'
    );
  });

  it('keeps package.json scripts cross-platform (no Unix-only VAR=val prefixes) and supports configurable dev heap & os.tmpdir caches', () => {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8')
    ) as { scripts: Record<string, string> };

    for (const [name, script] of Object.entries(pkg.scripts)) {
      if (['dev', 'build', 'start', 'lint', 'typecheck'].includes(name)) {
        expect(script.startsWith('node scripts/run-with-env.mjs ')).toBe(true);
        expect(script).not.toMatch(/^[A-Z0-9_]+=/);
        expect(script).not.toContain('/tmp/');
      }
    }

    const parsedDev = parseRunWithEnvArgs([
      '--default',
      'NEXT_TELEMETRY_DISABLED=1',
      '--default',
      'ELIGIBLEIQ_LOW_MEMORY_DEV=true',
      '--dev-heap-mb',
      '1664',
      '--',
      'next',
      'dev',
      '--port',
      '3000',
    ]);
    const defaultDevEnv = buildChildEnvironment(parsedDev, { PATH: '/usr/bin' }, '/repo');
    expect(defaultDevEnv.NEXT_TELEMETRY_DISABLED).toBe('1');
    expect(defaultDevEnv.ELIGIBLEIQ_LOW_MEMORY_DEV).toBe('true');
    expect(defaultDevEnv.NODE_OPTIONS).toBe('--max-old-space-size=1664');

    const customHeapEnv = buildChildEnvironment(
      parsedDev,
      { PATH: 'C:\\Windows\\System32', ELIGIBLEIQ_DEV_HEAP_MB: '3072' },
      'C:\\repo'
    );
    expect(customHeapEnv.NODE_OPTIONS).toBe('--max-old-space-size=3072');

    const explicitNodeOptionsEnv = buildChildEnvironment(
      parsedDev,
      { PATH: '/usr/bin', NODE_OPTIONS: '--max-old-space-size=4096' },
      '/repo'
    );
    expect(explicitNodeOptionsEnv.NODE_OPTIONS).toBe('--max-old-space-size=4096');

    const resolvedArgs = resolveCommandArgs(
      ['--cache-location', '{TMPDIR:eligibleiq.eslintcache}'],
      os.tmpdir()
    );
    expect(resolvedArgs[1]).toBe(path.join(os.tmpdir(), 'eligibleiq.eslintcache'));
  });
});
