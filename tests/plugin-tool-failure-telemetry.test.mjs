import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  TOOL_FAILURE_TELEMETRY_FILE,
  classifyToolFailure,
  createToolFailureTelemetry,
  readToolFailureTelemetry,
  readToolFailureTelemetryView,
} from '../plugin/server/tool-failure-telemetry.ts';

const agent = (over = {}) => ({
  id: 'agent-secret-id', provider: 'slp-codex-peer', parentAgentId: 'lead-secret-id',
  workspaceId: null, cwd: '/Users/private/customer-repository', title: 'Private customer title', ...over,
});
const turn = (turnId, timeline, outcome = { kind: 'completed' }) => ({ agent: agent(), turnId, outcome, timeline });
const shell = (callId, status, over = {}) => ({
  type: 'tool_call', callId, name: 'shell', status, error: null,
  detail: { type: 'shell', command: 'echo TOP_SECRET_TOKEN', cwd: '/Users/private/customer-repository', output: 'TOP_SECRET_TOKEN', exitCode: status === 'completed' ? 0 : null },
  ...over,
});

const fixture = t => {
  const root = mkdtempSync(join(tmpdir(), 'slp-tool-telemetry-'));
  mkdirSync(join(root, 'state'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  let tick = 0;
  return {
    root,
    telemetry: createToolFailureTelemetry({ stableRoot: root, now: () => new Date(1_800_000_000_000 + tick++ * 1000), uuid: () => `uuid-${tick}` }),
  };
};

test('classifies provider-varying failures without retaining raw error text', () => {
  const cases = [
    [shell('a', 'failed', { error: { message: 'Failed to create unified exec process: No such file or directory (os error 2)' } }), 'process-spawn-enoent'],
    [shell('b', 'failed', { error: { content: [{ type: 'text', text: 'Operation timed out after 10000ms' }] } }), 'timeout'],
    [shell('c', 'failed', { error: { message: 'Permission denied by sandbox' } }), 'permission'],
    [shell('d', 'failed', { error: { message: 'getaddrinfo ENOTFOUND registry.example' } }), 'network'],
    [shell('e', 'failed', { detail: { type: 'shell', command: 'private', output: 'private', exitCode: 7 } }), 'nonzero-exit'],
    [{ type: 'tool_call', callId: 'f', name: 'custom.tool', status: 'completed', error: null,
      detail: { type: 'unknown', input: { secret: 'never-store' }, output: { isError: true, content: [{ type: 'text', text: 'private' }] } } }, 'unknown'],
  ];
  for (const [item, category] of cases) assert.equal(classifyToolFailure(item)?.category, category);
});

test('persists redacted aggregates, deduplicates replay, and marks a later same-tool success as recovered', t => {
  const { root, telemetry } = fixture(t);
  const failed = shell('call-secret-1', 'failed', {
    name: 'TOP_SECRET_TOKEN',
    error: { message: 'Failed to create unified exec process: No such file or directory (os error 2)' },
  });
  telemetry.recordTurnStart({ agent: agent(), turnId: 'turn-secret-1' });
  telemetry.recordTurnEnd(turn('turn-secret-1', [failed]));
  telemetry.recordTurnEnd(turn('turn-secret-1', [failed]));
  telemetry.recordTurnStart({ agent: agent(), turnId: 'turn-secret-2' });
  telemetry.recordTurnEnd(turn('turn-secret-2', [shell('call-secret-2', 'completed')]));

  const stored = readToolFailureTelemetry(root);
  assert.deepEqual(stored.totals, { turnsObserved: 2, failedCalls: 1, recoveredCalls: 1, evidenceGaps: 0 });
  assert.equal(stored.byCategory['process-spawn-enoent'], 1);
  assert.deepEqual(stored.byTool.shell, { failedCalls: 1, recoveredCalls: 1 });
  assert.equal(stored.recent.length, 1);
  assert.equal(stored.recent[0].recovered, true);
  assert.equal(stored.recent[0].recovery, 'same-agent-tool-later-success');

  const bytes = readFileSync(join(root, TOOL_FAILURE_TELEMETRY_FILE), 'utf8');
  for (const secret of ['TOP_SECRET_TOKEN', '/Users/private', 'agent-secret-id', 'lead-secret-id', 'turn-secret', 'call-secret', 'Private customer']) {
    assert.doesNotMatch(bytes, new RegExp(secret), `telemetry must redact ${secret}`);
  }
  assert.equal(statSync(join(root, TOOL_FAILURE_TELEMETRY_FILE)).mode & 0o777, 0o600);
});

test('records bounded evidence gaps for missing history, close-before-end, and observer restart', t => {
  const { root, telemetry } = fixture(t);
  telemetry.recordHistoryGap(turn('gap-turn', []), 'page-gap');
  telemetry.recordTurnStart({ agent: agent(), turnId: 'closed-turn' });
  telemetry.recordAgentClose({ agent: agent() });
  telemetry.recordTurnStart({ agent: agent(), turnId: 'orphan-turn' });

  createToolFailureTelemetry({ stableRoot: root, now: () => new Date(1_800_000_100_000), uuid: () => 'restart' });
  const stored = readToolFailureTelemetry(root);
  assert.equal(stored.totals.evidenceGaps, 3);
  assert.deepEqual(stored.gaps.map(gap => gap.reason).sort(), [
    'agent-closed-before-turn-end', 'observer-restarted-before-turn-end', 'page-gap',
  ]);
  assert.deepEqual(stored.active, {});
});

test('distinct turns without host turn IDs remain distinct evidence gaps', t => {
  const { root, telemetry } = fixture(t);
  for (let index = 0; index < 2; index++) {
    telemetry.recordTurnStart({ agent: agent(), turnId: null });
    telemetry.recordHistoryGap(turn(null, []), 'missing-turn-id');
  }
  const stored = readToolFailureTelemetry(root);
  assert.equal(stored.totals.evidenceGaps, 2);
  assert.equal(new Set(stored.gaps.map(gap => gap.turnKey)).size, 2);
});

test('corrupt telemetry fails closed instead of overwriting evidence', t => {
  const { root } = fixture(t);
  const file = join(root, TOOL_FAILURE_TELEMETRY_FILE);
  const before = '{not-json\n';
  // The direct write is test setup; production writes are atomic and private.
  writeFileSync(file, before, { mode: 0o600 });
  assert.throws(() => createToolFailureTelemetry({ stableRoot: root }), /invalid tool failure telemetry/);
  assert.equal(readFileSync(file, 'utf8'), before);
  assert.deepEqual(readToolFailureTelemetryView(root), {
    schemaVersion: 1, status: 'unavailable', updatedAt: null, totals: null,
    byCategory: [], byTool: [], recent: [], gaps: [], omitted: { recent: 0, gaps: 0 }, reason: 'invalid-state',
  });
});

test('projects a bounded UI view without internal correlation hashes or signatures', t => {
  const { root, telemetry } = fixture(t);
  telemetry.recordTurnStart({ agent: agent(), turnId: 'turn-secret-view' });
  telemetry.recordTurnEnd(turn('turn-secret-view', [shell('call-secret-view', 'failed', {
    error: { message: 'Failed to create unified exec process: No such file or directory (os error 2)' },
  })]));
  const view = readToolFailureTelemetryView(root);
  assert.equal(view.status, 'available');
  assert.deepEqual(view.totals, { turnsObserved: 1, failedCalls: 1, recoveredCalls: 0, evidenceGaps: 0 });
  assert.deepEqual(view.byCategory, [{ category: 'process-spawn-enoent', count: 1 }]);
  assert.equal(view.recent[0].tool, 'shell');
  const bytes = JSON.stringify(view);
  for (const secret of ['callKey', 'agentKey', 'turnKey', 'signature', 'turn-secret-view', 'call-secret-view']) {
    assert.doesNotMatch(bytes, new RegExp(secret));
  }
});

test('reports telemetry not recorded without treating it as corrupt', t => {
  const root = mkdtempSync(join(tmpdir(), 'slp-tool-telemetry-empty-'));
  mkdirSync(join(root, 'state'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  assert.equal(readToolFailureTelemetryView(root).status, 'not-recorded');
});
