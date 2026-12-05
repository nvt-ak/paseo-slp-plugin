import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readdirSync, writeFileSync, readFileSync, statSync, symlinkSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { recordWorkflowObservation, readWorkflowObservations } from '../plugin/server/runtime/workflow-observability.ts';
import { readDecisionObservations } from '../plugin/server/decision-observability.ts';
import { createRoutingObservability } from '../plugin/server/routing-observability.ts';
import { SupervisionObservation } from '../plugin/shared/supervision.ts';

const at = '2026-12-04T01:00:00.000Z';
const workflow = overrides => ({ schemaVersion: 1, requestId: 'approval-1', assessedAt: at, source: 'external',
  decisionType: 'technical', status: 'escalated', reason: 'human-grant-required', jev: 'not-consulted', receiptSha256: null, ...overrides });
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'slp-decision-evidence-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return { root, directory: join(root, 'state', 'workflow-observations') };
}
const routingView = () => createRoutingObservability({ now: () => new Date(at), log: () => {} });
const supervisionRow = overrides => SupervisionObservation.parse({
  fingerprint: 'c'.repeat(64), leadAgentId: '11111111-1111-4111-8111-111111111111', peerId: '22222222-2222-4222-8222-222222222222', peerTurnId: null,
  observedAt: at, updatedAt: '2026-12-04T02:00:00.000Z', state: 'unknown', reason: 'jev-timeout', visibility: [],
  assessmentsUsed: 1, ...overrides,
});

test('combined decision evidence merges all sources chronologically without copying supervision bodies or identity', t => {
  const { root } = fixture(t), routing = routingView();
  routing.record({ stableRoot: root, operationKey: 'a'.repeat(64), requestId: 'route-1', state: 'selected',
    mode: 'armed', origin: 'jev', optionId: 'review', thinkingOptionId: 'high', decisionReceiptSha256: 'b'.repeat(64) });
  assert.equal(recordWorkflowObservation(root, workflow()), true);
  const view = readDecisionObservations(root, routing.read(root), [supervisionRow()]);
  assert.deepEqual(view.observations.map(row => row.kind), ['supervision', 'routing', 'workflow']);
  assert.deepEqual(view.sources.map(source => source.status), ['available', 'available', 'available']);
  assert.equal(view.observations[0].jev, 'failed');
  assert.equal(view.observations[1].jev, 'consulted');
  assert.equal(view.observations[1].thinkingOptionId, 'high');
  assert.equal(view.observations[2].jev, 'not-consulted');
  assert.doesNotMatch(JSON.stringify(view), /leadAgentId|peerId|brief|authority|proposition|model|127\.0\.0\.1/);
  const restarted = readDecisionObservations(root, routingView().read(root), null);
  assert.deepEqual(restarted.observations.map(row => row.kind), ['workflow']);
  assert.equal(restarted.sources[2].status, 'unavailable');
});

test('missing evidence and an unassessed case do not fabricate a Jev decision', t => {
  const { root } = fixture(t);
  const view = readDecisionObservations(root, routingView().read(root), [supervisionRow({
    state: 'observed', reason: null, assessmentsUsed: 0,
  })]);
  assert.equal(view.sources[1].status, 'not-recorded');
  assert.equal(view.observations[0].jev, 'not-consulted');
  assert.equal(view.observations[0].state, 'observed');
});

test('routing receipts, preflight failures and unknown transport outcomes stay distinct', t => {
  const { root } = fixture(t), routing = routingView();
  const cases = [
    { state: 'declined', mode: 'armed', code: 'jev-declined', expected: 'consulted' },
    { state: 'mismatch', mode: 'armed', code: 'ROUTE_DRIFT', expected: 'consulted' },
    { state: 'failed', mode: 'armed', code: 'jev-key-missing', expected: 'not-consulted' },
    { state: 'failed', mode: 'shadow', code: 'jev-request-failed', expected: 'failed' },
    { state: 'failed', mode: 'armed', code: 'INVALID_RECORD', expected: 'unknown' },
    { state: 'issued', mode: 'armed', expected: 'unknown' },
  ];
  cases.forEach(({ expected, ...row }, index) => routing.record({ stableRoot: root,
    operationKey: String(index).repeat(64), requestId: `route-${index}`, ...row }));
  const view = readDecisionObservations(root, routing.read(root), []);
  cases.forEach((row, index) => assert.equal(view.observations.find(entry => entry.id === `route-${index}`).jev, row.expected));
});

test('bounded supervision evidence reports omitted cases and never copies free-text reasons', t => {
  const { root } = fixture(t);
  const cases = Array.from({ length: 70 }, (_, index) => supervisionRow({ fingerprint: index.toString(16).padStart(64, '0'),
    reason: 'private message / not a diagnostic code' }));
  const view = readDecisionObservations(root, routingView().read(root), cases);
  assert.equal(view.observations.length, 64);
  assert.equal(view.sources[2].omitted, 6);
  assert.ok(view.observations.every(row => row.reason === null));
});

test('workflow metadata survives a separate process, remains private and bounds retained records', t => {
  const { root, directory } = fixture(t);
  for (let index = 0; index < 70; index++) assert.equal(recordWorkflowObservation(root, workflow({ requestId: `request-${index}` })), true);
  assert.equal(readdirSync(directory).length, 64);
  assert.equal(statSync(directory).mode & 0o077, 0);
  for (const file of readdirSync(directory)) assert.equal(statSync(join(directory, file)).mode & 0o077, 0);
  const moduleUrl = new URL('../plugin/server/runtime/workflow-observability.ts', import.meta.url).href;
  const output = execFileSync(process.execPath, ['--input-type=module', '-e',
    `import { readWorkflowObservations } from ${JSON.stringify(moduleUrl)}; console.log(JSON.stringify(readWorkflowObservations(process.argv[1])));`, root], { encoding: 'utf8' });
  assert.equal(JSON.parse(output).observations.length, 64);
});

test('corrupt, oversized, public or linked workflow files report unavailable rather than zero', t => {
  for (const kind of ['corrupt', 'oversized', 'public', 'linked']) {
    const { root, directory } = fixture(t);
    assert.equal(recordWorkflowObservation(root, workflow()), true);
    const file = join(directory, readdirSync(directory)[0]);
    if (kind === 'corrupt') writeFileSync(file, '{');
    if (kind === 'oversized') writeFileSync(file, 'x'.repeat(5000));
    if (kind === 'public') {
      rmSync(file);
      writeFileSync(file, JSON.stringify(workflow()), { mode: 0o644 });
    }
    if (kind === 'linked') {
      const target = join(root, 'private-receipt.json');
      writeFileSync(target, readFileSync(file));
      rmSync(file);
      symlinkSync(target, file);
    }
    const view = readWorkflowObservations(root);
    assert.equal(view.status, 'unavailable', kind);
    assert.deepEqual(view.observations, [], kind);
  }
});

test('linked directories are refused and arbitrary identifiers are hashed instead of exposed', t => {
  const { root } = fixture(t), outside = join(root, 'outside');
  mkdirSync(outside);
  symlinkSync(outside, join(root, 'state'));
  assert.equal(recordWorkflowObservation(root, workflow()), false);
  assert.equal(readWorkflowObservations(root).status, 'unavailable');
  assert.deepEqual(readdirSync(outside), []);
  const other = fixture(t);
  assert.equal(recordWorkflowObservation(other.root, workflow({ requestId: 'raw private prose / prompt' })), true);
  assert.match(readWorkflowObservations(other.root).observations[0].requestId, /^sha256:[a-f0-9]{64}$/);
});
