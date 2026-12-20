import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createMaintenancePlan, executeMaintenance } from './run-hosted-catalogue-maintenance.mjs';

const config = {
  MAUKALOOP_SCHEDULER_ENABLED: 'true',
  MAUKALOOP_APP_ORIGIN: 'https://example.com',
  CRON_WORKER_SECRET: 'test-only-not-a-real-secret-12345678',
  GITHUB_RUN_ID: '12345',
};
const quiet = () => {};
const neverFetch = () => { assert.fail('Network must not be called.'); };

test('default preview needs no hosting credentials and sends no HTTP requests', async () => {
  assert.deepEqual(await executeMaintenance({ env: {}, fetchImpl: neverFetch, log: quiet }), []);
  assert.equal(createMaintenancePlan().requests.length, 7);
});

test('disabled scheduling, invalid origin and missing secret fail closed', async () => {
  for (const env of [
    { ...config, MAUKALOOP_SCHEDULER_ENABLED: 'false' },
    { ...config, MAUKALOOP_APP_ORIGIN: 'http://example.com' },
    { ...config, MAUKALOOP_APP_ORIGIN: 'https://example.com/path' },
    { ...config, CRON_WORKER_SECRET: '' },
  ]) {
    await assert.rejects(executeMaintenance({ operation: 'both', env, fetchImpl: neverFetch, log: quiet }));
  }
});

test('only bounded staging operations are sent, sequentially, with stable window keys', async () => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url: url.href, ...options, body: JSON.parse(options.body) });
    return Response.json({ success: true, data: { run: { autoPublishPolicyEnabled: false, sourcesEvaluated: 1, sourcesFailed: 0 } } });
  };
  const results = await executeMaintenance({ operation: 'both', env: config, fetchImpl, log: quiet });
  assert.equal(results.length, 2);
  assert.deepEqual(calls.map((x) => x.body), createMaintenancePlan('both', config).requests);
  assert.equal(calls[0].url, 'https://example.com/api/v1/admin/ingestion');
  assert.equal(calls[0].redirect, 'error');
  assert.equal(calls[0].headers.Authorization, 'Bearer ' + config.CRON_WORKER_SECRET);
  assert.equal(calls[0].body.windowKey, 'github-12345');
  assert.equal(calls[0].body.maxRecordsPerSource, 5);
  assert.equal(calls[1].body.maxRecords, 3);
});

test('non-JSON and unsuccessful HTTP responses do not trigger subsequent operations', async () => {
  for (const response of [
    new Response('Unauthorized', { status: 401 }),
    new Response('<html>login</html>'),
    Response.json({ success: false }),
    Response.json({ success: true, data: { run: { autoPublishPolicyEnabled: true } } }),
  ]) {
    let count = 0;
    await assert.rejects(executeMaintenance({ operation: 'both', env: config, fetchImpl: async () => { count++; return response; }, log: quiet }));
    assert.equal(count, 1);
  }
});

test('completed durable window and an empty recovery plan are valid no-op outcomes', async () => {
  const r = await executeMaintenance({ operation: 'both', env: config, log: quiet,
    fetchImpl: async (_url, options) => Response.json({ success: true, data:
      JSON.parse(options.body).action === 'recover_incomplete_ats'
        ? { recovery: { selectedCount: 0 }, run: null }
        : { alreadyCompleted: true, run: null },
    }),
  });
  assert.equal(r[0].alreadyCompleted, true);
  assert.equal(r[1].stagedNew, 0);
});


test('all plans expiry first and bounded private evidence maintenance without publication', async () => {
  const plan = createMaintenancePlan('all', config);
  assert.equal(plan.requests.length, 7);
  assert.equal(plan.requests[0].maintenancePhase, 'expiry');
  assert.deepEqual(plan.requests.filter(x=>x.action==='maintain_catalogue').map(x=>x.maintenancePhase),
    ['expiry','offline','live','published','published_web']);
  assert.ok(plan.requests.every(x=>!('decision' in x) && !('opportunityIds' in x)));
  const result = await executeMaintenance({ operation: 'all', env: config, log: quiet,
    fetchImpl: async (_url, options) => {
      const body=JSON.parse(options.body);
      return Response.json({ success:true,data: body.action==='maintain_catalogue'
        ? { maintenance:{phase:body.maintenancePhase, autoPublishedCount:0,selected:1,persisted:1,expired:0,flagged:0} }
        : {run:{autoPublishPolicyEnabled:false,sourcesFailed:0}} });
    },
  });
  assert.equal(result.length,7);
});

test('rejects any maintenance response claiming automatic publication', async () => {
  await assert.rejects(executeMaintenance({ operation:'maintenance', env:config, log:quiet,
    fetchImpl: async()=>Response.json({success:true,data:{maintenance:{phase:'expiry',autoPublishedCount:1,selected:0,persisted:0,expired:0,flagged:0}}}) }));
});
