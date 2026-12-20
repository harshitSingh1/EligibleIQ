#!/usr/bin/env node
/**
 * Opt-in hosted catalogue ingestion. The local/default path is a pure preview.
 * Only the two existing lease-protected staging endpoints/actions are allowed.
 * Never sends a publication decision, bypasses backoff or enables AI extraction.
 */
import { pathToFileURL } from 'node:url';

export function createMaintenancePlan(operation = 'preview', env = process.env, now = new Date()) {
  if (!['preview', 'ingestion', 'recovery', 'both'].includes(operation)) {
    throw new Error('Choose preview, ingestion, recovery or both.');
  }
  const runId = String(env.GITHUB_RUN_ID || '');
  if (runId && !/^[0-9]{1,30}$/.test(runId)) throw new Error('Invalid GitHub run ID.');
  // A re-run of the same GitHub Actions run has the same durable window key.
  const windowKey = runId ? 'github-' + runId : now.toISOString().slice(0, 13);
  const requests = [];
  if (operation !== 'recovery') requests.push({
    action: 'run_durable_ingestion_batch', windowKey,
    maxSourcesPerBatch: 2, maxRecordsPerSource: 5,
    ignoreBackoff: false, enableGeminiAssist: false,
  });
  if (operation !== 'ingestion') requests.push({
    action: 'recover_incomplete_ats', windowKey, mode: 'apply',
    maxSourcesPerBatch: 2, maxRecords: 3,
  });
  return { preview: operation === 'preview', requests };
}

function validatedConfig(env) {
  if (env.MAUKALOOP_SCHEDULER_ENABLED !== 'true') {
    throw new Error('Scheduler is disabled; use preview or explicitly enable it after deployment.');
  }
  let url;
  try { url = new URL(env.MAUKALOOP_APP_ORIGIN || ''); }
  catch { throw new Error('Set MAUKALOOP_APP_ORIGIN to the deployed HTTPS origin.'); }
  if (url.protocol !== 'https:' || url.username || url.password ||
      url.pathname !== '/' || url.search || url.hash ||
      url.hostname === 'localhost' || url.hostname.endsWith('.localhost')) {
    throw new Error('MAUKALOOP_APP_ORIGIN must be an HTTPS origin without path, credentials or query.');
  }
  const secret = env.CRON_WORKER_SECRET || '';
  if (secret.length < 32 || secret.length > 4096 || secret.trim() !== secret) {
    throw new Error('Configure the server-matching CRON_WORKER_SECRET (at least 32 characters).');
  }
  return { endpoint: new URL('/api/v1/admin/ingestion', url), secret };
}

export async function executeMaintenance({
  operation = 'preview', env = process.env, now = new Date(), fetchImpl = fetch,
  log = console.log,
} = {}) {
  const plan = createMaintenancePlan(operation, env, now);
  if (plan.preview) {
    log(JSON.stringify({ mode: 'preview', httpRequests: 0, plannedRequests: plan.requests }, null, 2));
    return [];
  }
  const { endpoint, secret } = validatedConfig(env);
  const outcomes = [];
  for (const body of plan.requests) {
    let response;
    try {
      response = await fetchImpl(endpoint, {
        method: 'POST',
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.timeout(120_000),
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + secret },
        body: JSON.stringify(body),
      });
    } catch {
      throw new Error(body.action + ': request failed or timed out. Inspect server worker state before retrying.');
    }
    if (!response.ok) throw new Error(body.action + ': HTTP ' + response.status + '. Inspect the admin worker dashboard.');
    let envelope;
    try { envelope = await response.json(); }
    catch { throw new Error(body.action + ': expected an API JSON success response.'); }
    const data = envelope?.data;
    if (envelope?.success !== true || !data || typeof data !== 'object' ||
        (!data.alreadyCompleted && !data.run && !(body.action === 'recover_incomplete_ats' && data.recovery))) {
      throw new Error(body.action + ': unexpected API response; no successful run is asserted.');
    }
    const run = data.run;
    if (run && run.autoPublishPolicyEnabled !== false) {
      throw new Error(body.action + ': server did not confirm that automatic publication is disabled.');
    }
    const result = {
      action: body.action, alreadyCompleted: data.alreadyCompleted === true,
      sourcesEvaluated: run?.sourcesEvaluated ?? 0, sourcesFailed: run?.sourcesFailed ?? 0,
      stagedNew: run?.totalStagedNew ?? 0, materialChanges: run?.totalStagedMaterialChanges ?? 0,
      deferredEnrichment: run?.totalDeferredEnrichment ?? 0,
    };
    // Do not echo raw response bodies, secret headers, source URLs or candidate data.
    log(JSON.stringify(result));
    outcomes.push(result);
    if (result.sourcesFailed > 0) throw new Error(body.action + ': upstream source failures reported; inspect source outcomes before retrying.');
  }
  return outcomes;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await executeMaintenance({ operation: process.argv[2] || 'preview' });
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Catalogue maintenance failed.');
    process.exitCode = 1;
  }
}
