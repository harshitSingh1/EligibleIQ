import { describe, expect, test, beforeEach } from 'bun:test';
import {
  parseBoundedJsonBody,
  sanitizeUntrustedClientClaims,
  checkRateLimit,
  resetRateLimitStore,
  checkOrRecordIdempotency,
  clearIdempotencyStore,
  computePayloadFingerprint,
  createSuccessEnvelope,
  createErrorEnvelope,
  jsonSuccess,
  jsonError,
} from '@/lib/backend/core/api-utils';

describe('EligibleIQ 01B.08D: API Security, Contract Consistency and Reliability', () => {
  beforeEach(() => {
    resetRateLimitStore();
    clearIdempotencyStore();
  });

  test('parseBoundedJsonBody enforces payload byte limits and validates JSON objects', async () => {
    // Oversized request via content-length header
    const reqOversized = new Request('https://maukaloop.in/api/v1/test', {
      method: 'POST',
      headers: {
        'content-length': '500000',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ data: 'test' }),
    });

    const res1 = await parseBoundedJsonBody(reqOversized, 1024);
    expect(res1.ok).toBe(false);
    if (!res1.ok) {
      expect(res1.code).toBe('PAYLOAD_TOO_LARGE');
    }

    // Valid small JSON payload
    const reqValid = new Request('https://maukaloop.in/api/v1/test', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
      },
      body: JSON.stringify({ hello: 'world' }),
    });

    const res2 = await parseBoundedJsonBody(reqValid, 1024);
    expect(res2.ok).toBe(true);
    if (res2.ok) {
      expect(res2.data).toEqual({ hello: 'world' });
    }
  });

  test('sanitizeUntrustedClientClaims strips client-supplied identity/privilege flags', () => {
    const raw = {
      title: 'Opportunity Grant',
      uid: 'attacker_uid_123',
      isAdmin: true,
      permissions: ['publish_opportunity'],
      description: 'Legitimate description',
    };

    const { sanitized, strippedFields } = sanitizeUntrustedClientClaims(raw);
    expect(sanitized).toEqual({
      title: 'Opportunity Grant',
      description: 'Legitimate description',
    });
    expect(strippedFields).toContain('uid');
    expect(strippedFields).toContain('isAdmin');
    expect(strippedFields).toContain('permissions');
  });

  test('sliding window rate limiter enforces request limits and resets correctly', () => {
    const key = 'test_ip_127.0.0.1';
    const now = 1000000;

    // 3 max requests allowed within 1000ms window
    const r1 = checkRateLimit(key, 3, 1000, now);
    expect(r1.allowed).toBe(true);
    expect(r1.remaining).toBe(2);

    const r2 = checkRateLimit(key, 3, 1000, now + 100);
    expect(r2.allowed).toBe(true);
    expect(r2.remaining).toBe(1);

    const r3 = checkRateLimit(key, 3, 1000, now + 200);
    expect(r3.allowed).toBe(true);
    expect(r3.remaining).toBe(0);

    // 4th request within window should be rate limited
    const r4 = checkRateLimit(key, 3, 1000, now + 300);
    expect(r4.allowed).toBe(false);
    expect(r4.remaining).toBe(0);
    expect(r4.resetAfterMs).toBeGreaterThan(0);

    // After window expires, request should be allowed again
    const r5 = checkRateLimit(key, 3, 1000, now + 1200);
    expect(r5.allowed).toBe(true);
  });

  test('idempotency store enforces duplicate execution prevention and payload fingerprinting', () => {
    const actorScope = 'user_abc';
    const key = 'idem_key_999';
    const payloadA = { action: 'submit', amount: 500 };
    const payloadB = { action: 'submit', amount: 1000 };

    let execCount = 0;
    const executeFn = () => {
      execCount++;
      return { status: 'processed', count: execCount };
    };

    // First execution
    const res1 = checkOrRecordIdempotency({
      idempotencyKey: key,
      actorScope,
      payload: payloadA,
      execute: executeFn,
      nowMs: 1000,
    });
    expect(res1.status).toBe('executed');
    if (res1.status === 'executed') {
      expect(res1.data.count).toBe(1);
    }

    // Replay with identical payload should return cached result without re-executing
    const res2 = checkOrRecordIdempotency({
      idempotencyKey: key,
      actorScope,
      payload: payloadA,
      execute: executeFn,
      nowMs: 1100,
    });
    expect(res2.status).toBe('replayed');
    if (res2.status === 'replayed') {
      expect(res2.data.count).toBe(1);
    }
    expect(execCount).toBe(1);

    // Replay with different payload fingerprint should conflict
    const res3 = checkOrRecordIdempotency({
      idempotencyKey: key,
      actorScope,
      payload: payloadB,
      execute: executeFn,
      nowMs: 1200,
    });
    expect(res3.status).toBe('conflict');
  });

  test('response envelopes and JSON helpers enforce no-store caching and structured error formatting', async () => {
    const successEnv = createSuccessEnvelope({ items: [1, 2, 3] }, 'req_test_1');
    expect(successEnv.success).toBe(true);
    expect(successEnv.data.items).toEqual([1, 2, 3]);
    expect(successEnv.meta.requestId).toBe('req_test_1');

    const errorEnv = createErrorEnvelope('VALIDATION_ERROR', 'Invalid parameters provided.', { field: 'email' }, 'req_test_2');
    expect(errorEnv.success).toBe(false);
    expect(errorEnv.error.code).toBe('VALIDATION_ERROR');
    expect(errorEnv.error.details).toEqual({ field: 'email' });

    const jsonRes = jsonError('UNAUTHENTICATED', 'Sign in required.', { requestId: 'req_test_3' });
    expect(jsonRes.status).toBe(401);
    expect(jsonRes.headers.get('Cache-Control')).toBe('private, no-store');
    expect(jsonRes.headers.get('X-Request-Id')).toBe('req_test_3');
  });
});
