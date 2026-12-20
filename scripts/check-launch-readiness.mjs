#!/usr/bin/env node
/**
 * Owner launch check. Configuration mode is entirely offline and never prints
 * variable values. Public smoke mode uses only GET, with no auth or mutations.
 */
import { pathToFileURL } from 'node:url';

function present(value) {
  return typeof value === 'string' && Boolean(value.trim()) && !/^MY_|^\[|^<|^REPLACE_/i.test(value.trim());
}

export function httpsOrigin(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' ||
      url.search || url.hash || !url.hostname.includes('.') || /^(?:\d+\.){3}\d+$/.test(url.hostname) ||
      /(?:^|\.)(?:localhost|local|internal)$/.test(url.hostname)) return null;
    return url.origin;
  } catch { return null; }
}

export function checkLaunchConfig(env = process.env) {
  const checks = [];
  const add = (name, ok, required = true) => checks.push({ name, status: ok ? 'configured' : required ? 'missing_or_invalid' : 'optional_not_configured', required });
  add('APP_URL (canonical HTTPS origin)', Boolean(httpsOrigin(env.APP_URL)));
  add('MAUKALOOP_ENV production', env.MAUKALOOP_ENV === 'production');
  for (const key of ['NEXT_PUBLIC_FIREBASE_API_KEY', 'NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN', 'NEXT_PUBLIC_FIREBASE_PROJECT_ID', 'NEXT_PUBLIC_FIREBASE_APP_ID', 'FIREBASE_PROJECT_ID', 'FIRESTORE_DATABASE_ID', 'NEXT_PUBLIC_FIRESTORE_DATABASE_ID']) {
    add(key, present(env[key]));
  }
  add('Firebase server and browser project match', present(env.FIREBASE_PROJECT_ID) && env.FIREBASE_PROJECT_ID === env.NEXT_PUBLIC_FIREBASE_PROJECT_ID);
  add('Firestore server and browser database match', present(env.FIRESTORE_DATABASE_ID) && env.FIRESTORE_DATABASE_ID === env.NEXT_PUBLIC_FIRESTORE_DATABASE_ID);
  let account = null;
  try { if (present(env.FIREBASE_SERVICE_ACCOUNT_KEY)) account = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT_KEY); } catch { /* never print credentials */ }
  const jsonOk = account?.project_id === env.FIREBASE_PROJECT_ID && present(account?.client_email) &&
    typeof account?.private_key === 'string' && account.private_key.includes('BEGIN PRIVATE KEY');
  const splitOk = present(env.FIREBASE_CLIENT_EMAIL) && present(env.FIREBASE_PRIVATE_KEY) && env.FIREBASE_PRIVATE_KEY.includes('BEGIN PRIVATE KEY');
  add('Firebase Admin credential shape (not live verification)', Boolean(jsonOk || (!present(env.FIREBASE_SERVICE_ACCOUNT_KEY) && splitOk)));
  add('CRON_WORKER_SECRET (32+ characters)', present(env.CRON_WORKER_SECRET) && env.CRON_WORKER_SECRET.length >= 32 && env.CRON_WORKER_SECRET.trim() === env.CRON_WORKER_SECRET);
  add('Private storage signing secret', present(env.PRIVATE_STORAGE_SIGNING_SECRET), false);
  add('Supabase relational integration', present(env.SUPABASE_URL) && present(env.SUPABASE_SERVICE_ROLE_KEY) && present(env.SUPABASE_DB_URL), false);
  add('Transactional email', present(env.RESEND_API_KEY) || present(env.SENDGRID_API_KEY), false);
  add('Browser web push', present(env.NEXT_PUBLIC_VAPID_PUBLIC_KEY) && present(env.VAPID_PRIVATE_KEY), false);
  return { mode: 'configuration_only', requests: 0, passed: checks.every(c => !c.required || c.status === 'configured'), checks };
}

export async function checkPublicLaunch(originInput, fetchImpl = fetch) {
  const origin = httpsOrigin(originInput);
  if (!origin) throw new Error('Supply the deployed HTTPS origin without a path.');
  const checks = [];
  for (const path of ['/api/v1/health', '/api/v1/opportunities?page=1&pageSize=1', '/robots.txt', '/sitemap.xml']) {
    try {
      const response = await fetchImpl(new URL(path, origin), { method: 'GET', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(15000) });
      if (!response.ok) { checks.push({ path, passed: false, status: response.status }); continue; }
      if (path.startsWith('/api/')) {
        const data = await response.json();
        const passed = data?.success === true && Boolean(data.data) &&
          (path.includes('/health') ? data.data.liveness === 'up' && data.data.essentialConfigurationValid === true : Array.isArray(data.data.items) || Array.isArray(data.data.opportunities));
        checks.push({ path, passed, status: response.status });
      } else {
        const body = await response.text();
        const passed = path === '/robots.txt'
          ? body.includes(origin + '/sitemap.xml') && !/^Disallow:\s*\/\s*$/im.test(body)
          : body.includes('<urlset') && body.includes(origin + '/');
        checks.push({ path, passed, status: response.status });
      }
    } catch { checks.push({ path, passed: false, status: null }); }
  }
  return { mode: 'public_smoke_only', passed: checks.every(c => c.passed), checks,
    note: 'Public responses do not prove signed-in workflows, database permissions, source availability, or scheduler execution.' };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const args = process.argv.slice(2);
    if (args.length && (args.length !== 2 || args[0] !== '--origin')) throw new Error('Use no arguments for offline config, or --origin https://your-domain for public smoke.');
    const report = args.length ? await checkPublicLaunch(args[1]) : checkLaunchConfig();
    console.log(JSON.stringify(report, null, 2));
    if (!report.passed) process.exitCode = 1;
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Launch check failed.');
    process.exitCode = 1;
  }
}
