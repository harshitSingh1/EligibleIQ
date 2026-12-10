import { describe, expect, it } from 'bun:test';
import { NextRequest } from 'next/server';
import { GET } from '@/app/api/v1/users/me/export/route';
import { setRequestAuthOverridesForTesting } from '@/lib/backend/auth/request-auth';
import { setFirebaseAdminOverridesForTesting } from '@/lib/backend/firebase-admin';

function encodeSegment(obj: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(obj), 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function makeJwt(sub: string): string {
  return `${encodeSegment({ alg: 'RS256', typ: 'JWT' })}.${encodeSegment({
    iss: 'https://securetoken.google.com/maukaloop',
    sub,
    iat: 1_760_000_000,
    exp: 2_000_000_000,
    email: `${sub}@example.com`,
    email_verified: true,
  })}.signature`;
}

function createMockFirestore() {
  return {
    collection(name: string) {
      return {
        doc(id: string) {
          return {
            async get() {
              return { exists: false, data: () => undefined };
            },
          };
        },
        where(field: string, op: string, value: any) {
          return {
            async get() {
              return { docs: [] };
            },
          };
        },
      };
    },
  };
}

describe('EligibleIQ 01B.08B: Complete Personal Data Export & Account Privacy', () => {
  it('rejects unauthenticated or unverified export requests', async () => {
    setRequestAuthOverridesForTesting({
      firebaseAuth: {
        verifyIdToken: async () => { throw new Error('Unauthorized'); },
      } as any,
    });

    const req = new NextRequest('http://localhost/api/v1/users/me/export', { method: 'GET' });
    const res = await GET(req);
    expect(res.status).toBe(401);

    setRequestAuthOverridesForTesting(null);
  });

  it('includes security headers, no-store caching, and correct filename disposition', async () => {
    const mockDb = createMockFirestore();
    setFirebaseAdminOverridesForTesting({
      firestore: mockDb as any,
    });

    setRequestAuthOverridesForTesting({
      nowSec: 1_760_000_100,
      firebaseAuth: {
        verifyIdToken: async (token: string) => {
          const payloadJson = Buffer.from(token.split('.')[1], 'base64url').toString('utf8');
          const parsed = JSON.parse(payloadJson) as { sub: string };
          return {
            uid: parsed.sub,
            email: `${parsed.sub}@example.com`,
            email_verified: true,
            iat: 1_760_000_000,
            exp: 2_000_000_000,
          } as any;
        },
      } as any,
    });

    const token = makeJwt('student-export-1');
    const req = new NextRequest('http://localhost/api/v1/users/me/export', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
        'x-expected-account-uid': 'student-export-1',
      },
    });

    const res = await GET(req);
    expect(res.status).toBe(200);
    expect(String(res.headers.get('Cache-Control'))).toContain('no-store');
    const disposition = res.headers.get('Content-Disposition');
    expect(String(disposition)).toContain('attachment; filename="eligibleiq-personal-data-export-student-export-1.json"');

    setRequestAuthOverridesForTesting(null);
    setFirebaseAdminOverridesForTesting(null);
  });
});
