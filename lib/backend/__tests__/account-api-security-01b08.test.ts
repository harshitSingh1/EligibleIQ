import { describe, expect, it } from 'bun:test';
import { parseBoundedJsonBody } from '../core/api-utils';
import { readFileSync } from 'node:fs';

describe('01B.08 account and API security boundaries', () => {
  it('rejects oversized streamed JSON without a content length', async () => {
    const encoder = new TextEncoder();
    const req = new Request('http://localhost/api', { method: 'POST', body: encoder.encode(JSON.stringify({ value: 'x'.repeat(100) })) });
    expect(await parseBoundedJsonBody(req, 32)).toMatchObject({ ok: false, code: 'PAYLOAD_TOO_LARGE' });
  });
  it('accepts valid UTF-8 JSON within the byte limit', async () => {
    const req = new Request('http://localhost/api', { method: 'POST', body: JSON.stringify({ name: 'नमस्ते' }) });
    expect(await parseBoundedJsonBody(req, 128)).toMatchObject({ ok: true, data: { name: 'नमस्ते' } });
  });
  it('rejects invalid UTF-8 and non-object JSON', async () => {
    const invalid = new Request('http://localhost/api', { method: 'POST', body: new Uint8Array([255]) });
    expect(await parseBoundedJsonBody(invalid)).toMatchObject({ ok: false, code: 'VALIDATION_ERROR' });
    const array = new Request('http://localhost/api', { method: 'POST', body: '[]' });
    expect(await parseBoundedJsonBody(array)).toMatchObject({ ok: false, code: 'VALIDATION_ERROR' });
  });
  it('keeps unsafe legacy account deletion and client notification enqueue disabled', () => {
    const deletion = readFileSync('app/api/v1/users/me/delete/route.ts', 'utf8');
    const notifications = readFileSync('app/api/v1/notifications/route.ts', 'utf8');
    const personalExport = readFileSync('app/api/v1/users/me/export/route.ts', 'utf8');
    expect(deletion).not.toContain('INITIAL_ORGANIZATION_MEMBERSHIPS');
    expect(deletion).not.toContain('purgeStudentFirestoreRecordsOnDeletion');
    expect(notifications).not.toContain('enqueueTransactionalNotification');
    expect(notifications).toContain(".where('recipientUid', '==', auth.identity.uid)");
    expect(personalExport).not.toContain('DEFAULT_STUDENT_PROFILE');
    expect(personalExport).toContain('completeAccountExport: false');
  });
});
