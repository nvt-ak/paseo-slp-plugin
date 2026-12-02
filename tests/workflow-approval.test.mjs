import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { workflowDecide, workflowDecideSchema } from '../plugin/server/runtime/cli/workflow-approval.ts';
import { verifyReceipt } from '../plugin/server/runtime/cli/jev.ts';
import { fakeAwsKey } from './fake-secrets.mjs';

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
});
