import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { createServer } from 'node:net';

const listener = createServer();
await new Promise((resolve, reject) => { listener.once('error', reject); listener.listen(0, '127.0.0.1', resolve); });
const port = listener.address().port;
await new Promise(resolve => listener.close(resolve));
const base = 'http://127.0.0.1:' + port;
// Explicit allowlist: never inherit live provider credentials or scheduler secrets.
const env = { PATH: process.env.PATH, HOME: process.env.HOME, NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1', NEXT_PUBLIC_FIREBASE_API_KEY: 'ci-local-test-key-not-a-credential' };
const child = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', String(port)], { env, stdio: 'inherit' });
let exited = false;
child.on('exit', () => { exited = true; });
try {
  for (let n = 0; ; n++) {
    if (exited || n >= 60) throw new Error('Production server did not start');
    try { const res = await fetch(base + '/api/v1/health', { signal: AbortSignal.timeout(2000) }); if (res.ok) break; } catch { /* startup */ }
    await delay(1000);
  }
  const probe = async (path, statuses, options = {}) => {
    const res = await fetch(base + path, { redirect: 'manual', signal: AbortSignal.timeout(15000), ...options });
    assert.ok(statuses.includes(res.status), path + ': unexpected HTTP ' + res.status);
    console.log('PASS', path, res.status);
    return res;
  };
  const home = await probe('/', [200]);
  assert.equal(home.headers.get('x-content-type-options'), 'nosniff');
  for (const path of ['/programs', '/career-pathways', '/careers/freshers', '/eligibility-explorer',
    '/opportunity-calendar', '/opportunity-collections', '/opportunity-comparison', '/organizations', '/institutions']) {
    const response = await probe(path, [200]);
    assert.doesNotMatch(await response.text(), /Internal Server Error|NEXT_HTTP_ERROR_FALLBACK;500/);
  }
  const catalogue = await probe('/api/v1/opportunities?page=1&pageSize=1', [200, 503]);
  assert.match(catalogue.headers.get('content-type') || '', /application\/json/);
  const health = await probe('/api/v1/health', [200]);
  const body = await health.json();
  assert.equal(body.data.liveness, 'up');
  assert.equal(body.data.readiness, 'not_verified');
  assert.match(health.headers.get('cache-control') || '', /no-store/);
  for (const path of ['/api/v1/users/me/export','/api/v1/notifications','/api/v1/admin/roles?self=1','/api/v1/organizations/workspace']) {
    const res = await probe(path, [401]);
    assert.equal((await res.json()).success, false);
  }
  for (const path of ['/api/v1/users/me/delete','/api/v1/admin/workers']) {
    const res = await probe(path, [401,403], { method:'POST', headers:{'Content-Type':'application/json'}, body:'{}' });
    assert.equal((await res.json()).success, false);
  }
  const robots = await probe('/robots.txt', [200]);
  assert.match(await robots.text(), /Disallow:\s*\//);
  await probe('/sitemap.xml', [200]);
  console.log('Production smoke checks passed (isolated, no cloud credentials).');
} finally {
  child.kill('SIGTERM');
}
