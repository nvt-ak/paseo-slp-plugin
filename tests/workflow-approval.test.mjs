import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { workflowDecide, workflowDecideSchema } from '../plugin/server/runtime/cli/workflow-approval.ts';
import { verifyReceipt } from '../plugin/server/runtime/cli/jev.ts';
import { fakeAwsKey } from './fake-secrets.mjs';
import { readWorkflowObservations } from '../plugin/server/runtime/workflow-observability.ts';

const now = () => new Date('2026-12-02T03:00:00.000Z');
const request = overrides => ({
  schemaVersion: 1, requestId: 'plan-1', source: 'devkit', decisionType: 'technical',
  proposition: 'Use the existing parser rather than add a new dependency.',
  evidence: 'Both implementations meet the unchanged acceptance criteria. Existing parser tests pass.',
  uncertainties: [],
  authority: { ref: 'Human assignment in this conversation',
    grant: 'Supervisor may approve reversible workflow and technical decisions within this task.',
    scope: 'Parser implementation for this task only; no business, acceptance, tool or external-action grants.',
    expiresAt: '2026-12-02T04:00:00.000Z' },
  ...overrides,
});
function fixture(t, capabilities = { workflowApproval: true }) {
  const home = mkdtempSync(join(tmpdir(), 'slp-workflow-approval-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const state = join(home, 'slp-runtime', 'state');
  mkdirSync(state, { recursive: true });
  const config = { schemaVersion: 1, enabled: true, capabilities,
    provider: { kind: 'custom', baseUrl: 'http://127.0.0.1:1234', model: 'fixture-decision-model' } };
  const save = value => writeFileSync(join(state, 'jev.json'), JSON.stringify(value), { mode: 0o600 });
  save(config);
  return { home, config, save };
}
const positive = { domain: 'technical', risk: 'low', authority: 'covered', evidence: 'sufficient', disposition: 'approve' };
test('workflow approval emits redacted cross-process evidence for approvals and pre-Jev escalations', async t => {
  const { home } = fixture(t), transport = model();
  const approved = await workflowDecide(request(), { home, now, ...transport });
  await workflowDecide(request({ requestId: 'missing-grant', authority: null }), { home, now, ...transport });
  const directory = join(home, 'slp-runtime', 'state', 'workflow-observations');
  const rows = readdirSync(directory).map(file => JSON.parse(readFileSync(join(directory, file), 'utf8')));
  assert.equal(rows.length, 2);
  const approval = rows.find(row => row.requestId === 'plan-1');
  assert.equal(approval.status, 'approved');
  assert.equal(approval.jev, 'consulted');
  assert.equal(approval.receiptSha256, approved.decision.sha256);
  const escalation = rows.find(row => row.requestId === 'missing-grant');
  assert.equal(escalation.status, 'escalated');
  assert.equal(escalation.reason, 'human-grant-required');
  assert.equal(escalation.jev, 'not-consulted');
  assert.equal(transport.calls.length, 1);
  const text = JSON.stringify(rows);
  for (const privateValue of [request().proposition, request().evidence, request().authority.grant,
    request().authority.ref, request().authority.scope, '127.0.0.1', 'fixture-decision-model']) {
    assert.ok(!text.includes(privateValue), privateValue);
  }
});

test('workflow evidence distinguishes unavailable capability from a failed Jev call and a negative assessment', async t => {
  const { home } = fixture(t);
  await workflowDecide(request({ requestId: 'failed-call' }), { home, now,
    fetchImpl: async () => { throw new Error('private transport detail'); } });
  await workflowDecide(request({ requestId: 'negative-assessment' }), { home, now, ...model({ disposition: { choice: 'escalate' } }) });
  const other = fixture(t, { workflowApproval: false });
  await workflowDecide(request({ requestId: 'disabled-capability' }), { home: other.home, now, ...model() });
  const rows = readWorkflowObservations(join(home, 'slp-runtime')).observations;
  assert.equal(rows.find(row => row.requestId === 'failed-call').jev, 'failed');
  assert.equal(rows.find(row => row.requestId === 'negative-assessment').jev, 'consulted');
  assert.equal(rows.find(row => row.requestId === 'negative-assessment').status, 'escalated');
  const disabled = readWorkflowObservations(join(other.home, 'slp-runtime')).observations[0];
  assert.equal(disabled.jev, 'not-consulted');
  assert.equal(disabled.status, 'escalated');
  assert.doesNotMatch(JSON.stringify(rows), /private transport detail/);
});

test('an unavailable observation sink never changes workflow approval or retries Jev', async t => {
  const { home } = fixture(t), transport = model();
  writeFileSync(join(home, 'slp-runtime', 'state', 'workflow-observations'), 'blocked');
  const result = await workflowDecide(request(), { home, now, ...transport });
  assert.equal(result.status, 'approved');
  assert.equal(transport.calls.length, 1);
  assert.equal(readWorkflowObservations(join(home, 'slp-runtime')).status, 'unavailable');
});
const operationRequest = (operation, overrides = {}) => request({
  source: 'external', decisionType: 'tool',
  proposition: 'Perform only the specified operation for the assigned review.',
  evidence: 'Original Human grant verified by Supervisor. Exact target, redacted context, bounded resources and applicable review gates checked.',
  operation,
  authority: { ...request().authority,
    grant: 'Supervisor may route the listed bounded review and MCP operations through Jev for this assignment.',
    scope: 'Assigned review only. No merge, approval, deployment, reassignment, database mutation or host configuration.',
    operations: [operation] },
  ...overrides,
});
function model(overrides = {}, hook = () => {}) {
  const calls = [];
  return { calls, fetchImpl: async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, body });
    await hook();
    const answers = Object.fromEntries(Object.keys(body.questions).map(name => [name,
      { type: 'choice', choice: positive[name], confidence: 0.99, ...overrides[name] }]));
    return new Response(JSON.stringify({ model: 'fixture-decision-model', answers }), { status: 200 });
  } };
}

test('explicit low-risk technical delegation yields a bounded decision, not execution authority', async t => {
  const { home } = fixture(t), transport = model();
  const result = await workflowDecide(request(), { home, now, ...transport });
  assert.equal(result.status, 'approved');
  assert.equal(result.executionAuthority, 'none');
  assert.equal(result.authorityVerification, 'caller-declared-not-authenticated');
  assert.equal(result.validUntil, '2026-12-02T03:05:00.000Z');
  assert.match(result.requestSha256, /^[a-f0-9]{64}$/);
  assert.equal(verifyReceipt(result.decision), true);
  assert.equal(result.decision.context.requestSha256, result.requestSha256);
  assert.equal(transport.calls.length, 1);
  assert.equal(transport.calls[0].body.state.proposition, request().proposition);
});

test('workflow decisions outside DevKit use exactly the same gates', async t => {
  const { home } = fixture(t);
  const result = await workflowDecide(request({ source: 'external', decisionType: 'workflow' }),
    { home, now, ...model({ domain: { choice: 'workflow' } }) });
  assert.equal(result.status, 'approved');
  assert.equal(result.source, 'external');
});

test('explicitly delegated review and MCP operations route to Jev without a new Human prompt', async t => {
  const { home } = fixture(t);
  const operations = [
    { server: 'review', tool: 'fetch', target: 'jwcsr-web!173' },
    { server: 'review', tool: 'create_worktree', target: 'jwcsr-web!173' },
    { server: 'review', tool: 'codegraph_init', target: 'jwcsr-web!173' },
    { server: 'review', tool: 'npm_ci', target: 'jwcsr-web!173' },
    { server: 'review', tool: 'focused_check', target: 'jwcsr-web!173' },
    { server: 'gitlab', tool: 'mr_get', target: 'jwcsr-web!173' },
    { server: 'gitlab', tool: 'mr_review_submit', target: 'jwcsr-web!173' },
    { server: 'gitlab', tool: 'mr_thread_reply', target: 'jwcsr-web!173' },
    { server: 'kz-project', tool: 'search_work_packages', target: 'JWCSR02-2475' },
    { server: 'kz-project', tool: 'add_work_package_comment', target: 'JWCSR02-2475' },
    { server: 'kz-project', tool: 'update_work_package', target: 'JWCSR02-2475', fields: ['percentage_done', 'status_id'] },
    { server: 'tablepro', tool: 'browse_table', target: 'assigned-read-snapshot', readOnly: true },
    { server: 'tablepro', tool: 'execute_query', target: 'assigned-read-snapshot', readOnly: true },
  ];
  for (const operation of operations) {
    const transport = model({ domain: { choice: 'delegated-operation' } });
    const result = await workflowDecide(operationRequest(operation), { home, now, ...transport });
    assert.equal(result.status, 'approved', JSON.stringify(operation));
    assert.equal(result.executionAuthority, 'none');
    assert.deepEqual(result.operation, operation);
    assert.equal(transport.calls.length, 1);
    assert.deepEqual(transport.calls[0].body.state.operation, operation);
    assert.equal(verifyReceipt(result.decision), true);
  }
});

test('reserved tools, write-capable database requests and task field expansion never reach Jev', async t => {
  const { home } = fixture(t), transport = model({ domain: { choice: 'delegated-operation' } });
  const operations = [
    { server: 'gitlab', tool: 'mr_approve', target: 'jwcsr-web!173' },
    { server: 'gitlab', tool: 'mr_update', target: 'jwcsr-web!173' },
    { server: 'gitlab', tool: 'mr_create', target: 'jwcsr-web!173' },
    { server: 'kz-project', tool: 'delete_work_package', target: 'JWCSR02-2475' },
    { server: 'kz-project', tool: 'assign_work_package', target: 'JWCSR02-2475' },
    { server: 'kz-project', tool: 'update_work_package', target: 'JWCSR02-2475' },
    { server: 'kz-project', tool: 'update_work_package', target: 'JWCSR02-2475', fields: ['status_id', 'assignee_id'] },
    { server: 'kz-project', tool: 'update_work_package', target: 'JWCSR02-2475', fields: ['description'] },
    { server: 'tablepro', tool: 'execute_query', target: 'assigned-read-snapshot' },
    { server: 'tablepro', tool: 'execute_query', target: 'assigned-read-snapshot', readOnly: false },
    { server: 'tablepro', tool: 'export_data', target: 'assigned-read-snapshot', readOnly: true },
    { server: 'shell', tool: 'exec', target: 'jwcsr-web!173' },
  ];
  for (const operation of operations) {
    const result = await workflowDecide(operationRequest(operation), { home, now, ...transport });
    assert.equal(result.status, 'escalated', JSON.stringify(operation));
    assert.equal(result.reason, 'operation-not-delegable');
  }
  assert.equal(transport.calls.length, 0);
});

test('operation grants are exact, target-bound and never inferred from a general workflow grant', async t => {
  const { home } = fixture(t), transport = model({ domain: { choice: 'delegated-operation' } });
  const operation = { server: 'gitlab', tool: 'mr_get', target: 'jwcsr-web!173' };
  for (const authority of [request().authority,
    { ...operationRequest(operation).authority, operations: [{ ...operation, target: 'jwcsr-web!174' }] },
    { ...operationRequest(operation).authority, operations: [{ ...operation, tool: 'mr_note_create' }] }]) {
    const result = await workflowDecide(operationRequest(operation, { authority }), { home, now, ...transport });
    assert.equal(result.reason, 'operation-grant-required');
  }
  assert.equal(transport.calls.length, 0);
});

test('operation scope never overrides reserved domains or an adverse Jev assessment', async t => {
  const { home } = fixture(t);
  const operation = { server: 'gitlab', tool: 'mr_get', target: 'jwcsr-web!173' };
  const transport = model({ domain: { choice: 'delegated-operation' } });
  for (const decisionType of ['business', 'scope', 'acceptance']) {
    const result = await workflowDecide(operationRequest(operation, { decisionType }), { home, now, ...transport });
    assert.equal(result.reason, 'human-reserved-decision');
  }
  assert.equal(transport.calls.length, 0);
  const result = await workflowDecide(operationRequest(operation), { home, now,
    ...model({ domain: { choice: 'tool-or-external' } }) });
  assert.equal(result.reason, 'assessment-not-qualified:domain');
});

test('operation receipts bind changed candidate evidence and grants still expire or require capability', async t => {
  const { home, config, save } = fixture(t);
  const operation = { server: 'review', tool: 'focused_check', target: 'jwcsr-web!173' };
  const transport = model({ domain: { choice: 'delegated-operation' } });
  const input = operationRequest(operation);
  const first = await workflowDecide(input, { home, now, ...transport });
  const next = await workflowDecide({ ...input, evidence: 'Candidate changed from ec6346bf to 6cd6aa7b; repeat scoped checks.' }, { home, now, ...transport });
  assert.equal(next.status, 'approved');
  assert.notEqual(first.requestSha256, next.requestSha256);
  assert.equal((await workflowDecide({ ...input, authority: null }, { home, now, ...transport })).reason, 'human-grant-required');
  assert.equal((await workflowDecide({ ...input, authority: { ...input.authority, expiresAt: now().toISOString() } }, { home, now, ...transport })).reason, 'grant-expired');
  save({ ...config, capabilities: { workflowApproval: false } });
  assert.equal((await workflowDecide(input, { home, now, ...transport })).reason, 'jev-capability-off');
  assert.equal(transport.calls.length, 2);
});

test('operation input is snapshotted and cannot change the approved target during inference', async t => {
  const { home } = fixture(t);
  const operation = { server: 'gitlab', tool: 'mr_get', target: 'jwcsr-web!173' };
  const input = operationRequest(operation);
  const result = await workflowDecide(input, { home, now,
    ...model({ domain: { choice: 'delegated-operation' } }, () => { operation.target = 'jwcsr-web!174'; }) });
  assert.equal(result.status, 'approved');
  assert.equal(result.operation.target, 'jwcsr-web!173');
});

test('malformed or broad operation descriptors are rejected before network', async t => {
  const { home } = fixture(t), transport = model();
  const operation = { server: 'gitlab', tool: 'mr_get', target: 'jwcsr-web!173' };
  for (const invalid of [null, { ...operation, target: '*' }, { ...operation, target: ' jwcsr-web!173' },
    { ...operation, unknown: true }, { ...operation, readOnly: 'true' }, { ...operation, fields: [] },
    { ...operation, fields: ['status_id', 'status_id'] }]) {
    await assert.rejects(workflowDecide(operationRequest(invalid), { home, now, ...transport }), /strict bounded request/);
  }
  for (const operations of [[], [null], Array.from({ length: 65 }, () => operation)]) {
    const input = operationRequest(operation);
    input.authority.operations = operations;
    await assert.rejects(workflowDecide(input, { home, now, ...transport }), /strict bounded request/);
  }
  assert.equal(transport.calls.length, 0);
});

test('complete probability evidence qualifies and result validity never extends the Human grant', async t => {
  const { home } = fixture(t);
  const input = request({ authority: { ...request().authority, expiresAt: '2026-12-02T03:01:00.000Z' } });
  const result = await workflowDecide(input, { home, now, ...model({
    risk: { probabilities: { low: 0.99, high: 0.005, unknown: 0.005 } },
  }) });
  assert.equal(result.status, 'approved');
  assert.equal(result.validUntil, input.authority.expiresAt);
  const revised = await workflowDecide({ ...input, proposition: 'Choose a different reversible parser implementation.' },
    { home, now, ...model() });
  assert.notEqual(result.requestSha256, revised.requestSha256);
});

test('malformed responses and secret-shaped remote metadata are not returned as approval evidence', async t => {
  const { home } = fixture(t);
  for (const body of ['not JSON', JSON.stringify({ model: 'fixture-decision-model', answers: {} }),
    JSON.stringify({ model: 'fixture-decision-model', id: fakeAwsKey(), answers: Object.fromEntries(
      Object.entries(positive).map(([name, choice]) => [name, { type: 'choice', choice, confidence: 0.99 }])) })]) {
    const result = await workflowDecide(request(), { home, now,
      fetchImpl: async () => new Response(body, { status: 200 }) });
    assert.equal(result.status, 'escalated');
    assert.equal(JSON.stringify(result).includes(fakeAwsKey()), false);
    assert.equal(result.decision, null);
  }
});

test('off, unconfigured, corrupt and disabled configurations never call Jev', async t => {
  const { home, config, save } = fixture(t, { routing: true, supervision: true });
  const transport = model();
  assert.equal((await workflowDecide(request(), { home, now, ...transport })).status, 'escalated');
  save({ ...config, enabled: false });
  assert.equal((await workflowDecide(request(), { home, now, ...transport })).status, 'escalated');
  save({ schemaVersion: 9 });
  assert.equal((await workflowDecide(request(), { home, now, ...transport })).status, 'escalated');
  assert.equal((await workflowDecide(request(), { home: join(home, 'missing'), now, ...transport })).status, 'escalated');
  assert.equal(transport.calls.length, 0);
});

test('business, scope, acceptance, tool and external effects always escalate before network', async t => {
  const { home } = fixture(t), transport = model();
  for (const decisionType of ['business', 'scope', 'acceptance', 'tool', 'external']) {
    const result = await workflowDecide(request({ decisionType }), { home, now, ...transport });
    assert.equal(result.status, 'escalated', decisionType);
    assert.equal(result.reason, 'human-reserved-decision');
  }
  assert.equal(transport.calls.length, 0);
});

test('no grant, expired grant and unresolved questions do not call Jev', async t => {
  const { home } = fixture(t), transport = model();
  for (const input of [request({ authority: null }), request({ uncertainties: ['Who owns the business rule?'] }),
    request({ authority: { ...request().authority, expiresAt: '2026-12-02T02:59:00.000Z' } })]) {
    assert.equal((await workflowDecide(input, { home, now, ...transport })).status, 'escalated');
  }
  assert.equal(transport.calls.length, 0);
});

test('every Jev axis must agree with high confidence; missing or inconsistent probabilities fail closed', async t => {
  const { home } = fixture(t);
  for (const overrides of [
    { domain: { choice: 'business-or-scope-or-acceptance' } }, { domain: { choice: 'workflow' } },
    { risk: { choice: 'high' } }, { risk: { choice: 'unknown' } },
    { authority: { choice: 'not-covered' } }, { evidence: { choice: 'insufficient' } },
    { disposition: { choice: 'escalate' } }, { risk: { confidence: 0.8 } },
    { risk: { confidence: undefined } }, { risk: { confidence: 1.5 } },
    { risk: { probabilities: { low: 0.1, high: 0.9 } } },
    { risk: { probabilities: { low: 0.99, high: -0.01, unknown: 0.02 } } },
    { risk: { probabilities: { low: 0.99 } } },
  ]) {
    const result = await workflowDecide(request(), { home, now, ...model(overrides) });
    assert.equal(result.status, 'escalated', JSON.stringify(overrides));
  }
});

test('network and malformed-answer failures escalate without retry or raw remote error leakage', async t => {
  const { home } = fixture(t);
  let calls = 0;
  const result = await workflowDecide(request(), { home, now, fetchImpl: async () => {
    calls++;
    throw new Error(`do not echo ${fakeAwsKey()}`);
  } });
  assert.equal(result.status, 'escalated');
  assert.equal(calls, 1);
  assert.equal(JSON.stringify(result).includes(fakeAwsKey()), false);
  assert.equal((await workflowDecide(request(), { home, now, ...model({ risk: { choice: 'forged' } }) })).status, 'escalated');
});

test('configuration changes and grant expiry during inference void a positive answer', async t => {
  const { home, config, save } = fixture(t);
  const changed = await workflowDecide(request(), { home, now,
    ...model({}, () => save({ ...config, enabled: false })) });
  assert.equal(changed.status, 'escalated');
  assert.equal(changed.reason, 'configuration-changed');
  save(config);
  let current = now();
  const expired = await workflowDecide(request(), { home, now: () => current,
    ...model({}, () => { current = new Date('2026-12-02T04:00:01.000Z'); }) });
  assert.equal(expired.status, 'escalated');
  assert.equal(expired.reason, 'grant-expired');
});

test('strict bounded requests reject unknown fields and credential-shaped evidence before network', async t => {
  const { home } = fixture(t), transport = model();
  for (const input of [request({ extra: true }), request({ evidence: '' }), request({ evidence: 'x'.repeat(33000) }),
    request({ authority: { ...request().authority, extra: true } }),
    request({ authority: { ...request().authority, expiresAt: 'tomorrow' } }),
    request({ uncertainties: [false] })]) {
    await assert.rejects(() => workflowDecide(input, { home, now, ...transport }), /workflow-decide/);
  }
  await assert.rejects(() => workflowDecide(request({ evidence: fakeAwsKey() }), { home, now, ...transport }), /credential-shaped/i);
  assert.equal(transport.calls.length, 0);
});

test('CLI advertises the strict schema and returns a nonzero escalation result without Jev', t => {
  const { home } = fixture(t);
  const cli = new URL('../bin/slp.mjs', import.meta.url);
  const schema = JSON.parse(execFileSync(process.execPath, [cli.pathname, 'workflow-decide', '--schema'], { encoding: 'utf8' }));
  assert.deepEqual(schema, workflowDecideSchema());
  const path = join(home, 'request.json');
  writeFileSync(path, JSON.stringify(request({ authority: null })));
  let failure;
  try { execFileSync(process.execPath, [cli.pathname, 'workflow-decide', path, '--paseo-home', home], { encoding: 'utf8', stdio: 'pipe' }); }
  catch (error) { failure = error; }
  assert.equal(failure?.status, 1);
  assert.equal(JSON.parse(failure.stdout).reason, 'human-grant-required');
  const observations = readWorkflowObservations(join(home, 'slp-runtime'));
  assert.equal(observations.status, 'available');
  assert.equal(observations.observations[0].requestId, 'plan-1');
  assert.equal(observations.observations[0].jev, 'not-consulted');
});
