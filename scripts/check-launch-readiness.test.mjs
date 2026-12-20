import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkLaunchConfig, checkPublicLaunch } from './check-launch-readiness.mjs';

test('offline checks reject placeholders, mismatch and malformed credentials without leaking values', () => {
  const env = { APP_URL: 'https://maukaloop.example', FIREBASE_PROJECT_ID: 'a', NEXT_PUBLIC_FIREBASE_PROJECT_ID: 'b',
    FIREBASE_SERVICE_ACCOUNT_KEY: '{"secret":"do-not-print"}', CRON_WORKER_SECRET: 'MY_CRON_WORKER_SECRET' };
  const report = checkLaunchConfig(env);
  assert.equal(report.requests, 0);
  assert.equal(report.passed, false);
  assert.ok(!JSON.stringify(report).includes('do-not-print'));
  assert.ok(!JSON.stringify(report).includes('MY_CRON_WORKER_SECRET'));
});

test('public smoke uses read-only non-redirecting requests and requires meaningful responses', async () => {
  const paths = [];
  const result = await checkPublicLaunch('https://maukaloop.example', async (url, opts) => {
    assert.equal(opts.method, 'GET');
    assert.equal(opts.redirect, 'error');
    paths.push(url.pathname);
    if (url.pathname === '/api/v1/health') return Response.json({ success:true, data:{ liveness:'up', essentialConfigurationValid:true } });
    if (url.pathname === '/api/v1/opportunities') return Response.json({ success:true, data:{ items:[] } });
    if (url.pathname === '/robots.txt') return new Response('User-agent: *\nDisallow: /admin\nSitemap: https://maukaloop.example/sitemap.xml');
    return new Response('<urlset><url><loc>https://maukaloop.example/</loc></url></urlset>');
  });
  assert.equal(paths.length, 4);
  assert.equal(result.passed, true);
  assert.equal((await checkPublicLaunch('https://maukaloop.example', async () => new Response('error', { status:503 }))).passed, false);
  await assert.rejects(checkPublicLaunch('http://localhost:3000', async () => assert.fail('Unexpected HTTP')));
});

test('credential shape check accepts runtime-supported JSON, Base64 and split formats and rejects wrong project', () => {
  const privateKey = '-----BEGIN PRIVATE KEY-----\nfake-test-not-a-credential\n-----END PRIVATE KEY-----';
  const env = { FIREBASE_PROJECT_ID: 'maukaloop', NEXT_PUBLIC_FIREBASE_PROJECT_ID: 'maukaloop' };
  const snake = { project_id: 'maukaloop', client_email:'test@example.com', private_key: privateKey };
  const camel = { projectId: 'maukaloop', clientEmail:'test@example.com', privateKey };
  const keyStatus = (overrides) => checkLaunchConfig({ ...env, ...overrides }).checks
    .find(c => c.name.startsWith('Firebase Admin credential shape')).status;
  for (const account of [snake, camel]) {
    const json = JSON.stringify(account);
    assert.equal(keyStatus({ FIREBASE_SERVICE_ACCOUNT_KEY: json }), 'configured');
    assert.equal(keyStatus({ FIREBASE_SERVICE_ACCOUNT_KEY: Buffer.from(json).toString('base64') }), 'configured');
  }
  const split = { FIREBASE_CLIENT_EMAIL:'test@example.com', FIREBASE_PRIVATE_KEY:privateKey };
  assert.equal(keyStatus(split), 'configured');
  assert.equal(keyStatus({ ...split, FIREBASE_SERVICE_ACCOUNT_KEY:'MY_FIREBASE_SERVICE_ACCOUNT_KEY' }), 'configured');
  assert.equal(keyStatus({ ...split, FIREBASE_SERVICE_ACCOUNT_KEY:JSON.stringify({ ...snake, project_id:'wrong-project' }) }), 'missing_or_invalid');
  assert.equal(keyStatus({ FIREBASE_SERVICE_ACCOUNT_KEY:JSON.stringify({ ...snake, private_key:'bad' }) }), 'missing_or_invalid');
});
