#!/usr/bin/env node
/**
 * Opt-in hosted catalogue ingestion. The local/default path is a pure preview.
 * Only bounded lease-protected staging and maintenance actions are allowed.
 * Never sends a publication decision, bypasses backoff or enables AI extraction.
 */
import { pathToFileURL } from 'node:url';

export function createMaintenancePlan(operation = 'preview', env = process.env, now = new Date()) {
  if (!['preview', 'ingestion', 'recovery', 'both', 'maintenance', 'all'].includes(operation)) {
    throw new Error('Choose preview, ingestion, recovery, both, maintenance or all.');
  }
  const runId = String(env.GITHUB_RUN_ID || '');
  if (runId && !/^[0-9]{1,30}$/.test(runId)) throw new Error('Invalid GitHub run ID.');
  // A re-run of the same GitHub Actions run has the same durable window key.
  const windowKey = runId ? 'github-' + runId : now.toISOString().slice(0, 13);
  const requests = [];
  if (['preview', 'ingestion', 'both', 'all'].includes(operation)) requests.push({
    action: 'run_durable_ingestion_batch', windowKey,
    maxSourcesPerBatch: 2, maxRecordsPerSource: 5,
    ignoreBackoff: false, enableGeminiAssist: false,
  });
  if (['preview', 'recovery', 'both', 'all'].includes(operation)) requests.push({
    action: 'recover_incomplete_ats', windowKey, mode: 'apply',
    maxSourcesPerBatch: 2, maxRecords: 3,
  });
  if (['preview', 'maintenance', 'all'].includes(operation)) {
    // Known-deadline cleanup is independent of upstream ATS availability.
    for (const maintenancePhase of ['expiry', 'offline', 'live', 'published', 'published_web']) {
      requests.push({ action: 'maintain_catalogue', windowKey, maintenancePhase });
    }
  }
  // Maintenance precedes ingestion so a failing employer feed cannot delay date cleanup.
  if (operation === 'all' || operation === 'preview') requests.unshift(...requests.splice(2));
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
    if (body.action === 'maintain_catalogue') {
      const m = data?.maintenance;
      if (envelope?.success !== true || m?.phase !== body.maintenancePhase ||
          m?.autoPublishedCount !== 0 || !Number.isInteger(m?.selected) ||
          !Number.isInteger(m?.persisted) || !Number.isInteger(m?.expired) || !Number.isInteger(m?.flagged)) {
        throw new Error(body.action + ': invalid maintenance response.');
      }
      const result = { action: body.action, phase: m.phase, alreadyCompleted: m.alreadyCompleted === true,
        scanned: m.scanned, selected: m.selected, persisted: m.persisted, expired: m.expired,
        flagged: m.flagged, httpRequests: m.httpRequests, sweepContinues: m.sweepContinues };
      log(JSON.stringify(result)); outcomes.push(result);
      continue;
    }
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
