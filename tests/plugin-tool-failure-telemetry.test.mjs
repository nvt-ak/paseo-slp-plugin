import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  TOOL_FAILURE_TELEMETRY_FILE,
  classifyToolFailure,
  createToolFailureTelemetry,
  readToolFailureTelemetry,
  readToolFailureTelemetryView,
  requestFingerprint,
  safeToolName,
} from '../plugin/server/tool-failure-telemetry.ts';
import {
  TOOL_FAILURE_IMPROVEMENTS_FILE,
  createToolFailureImprovement,
} from '../plugin/server/tool-failure-improvement.ts';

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
const mcp = (callId, output, over = {}) => ({
  type: 'tool_call', callId, name: 'mcp__paseo__run', status: 'completed', error: null,
  detail: { type: 'unknown', input: { secret: 'never-store' }, output }, ...over,
});
const digest = value => createHash('sha256').update(value).digest('hex');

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

test('classifies infrastructure, tool rejection, and command non-zero outcomes separately', () => {
  const cases = [
    [shell('a', 'failed', { error: { message: 'Failed to create unified exec process: No such file or directory (os error 2)' } }), 'infrastructure-failure', 'process-spawn-enoent', null],
    [shell('b', 'failed', { error: { content: [{ type: 'text', text: 'Operation timed out after 10000ms' }] } }), 'infrastructure-failure', 'timeout', null],
    [shell('c', 'failed', { error: { message: 'Permission denied by sandbox' } }), 'infrastructure-failure', 'permission', null],
    [shell('d', 'failed', { error: { message: 'getaddrinfo ENOTFOUND registry.example' } }), 'infrastructure-failure', 'network', null],
    [shell('e', 'completed', { detail: { type: 'shell', command: 'private', output: 'private', exitCode: 7 } }), 'command-nonzero', 'nonzero-exit', null],
    [shell('e2', 'completed', { detail: { type: 'shell', command: 'private', output: 'expected timeout result', exitCode: 7 } }), 'command-nonzero', 'nonzero-exit', null],
    [mcp('f', { isError: true, code: 'ROUTE_DRIFT', content: [{ type: 'text', text: 'private' }] }), 'tool-rejection', 'route-drift', 'ROUTE_DRIFT'],
    [mcp('g', { isError: true, message: 'schema validation failed' }), 'tool-rejection', 'schema', null],
    [mcp('h', { isError: true, code: 'REVISION_CONFLICT' }, { status: 'failed' }), 'tool-rejection', 'revision-conflict', 'REVISION_CONFLICT'],
  ];
  for (const [item, outcomeClass, category, code] of cases) {
    assert.deepEqual(classifyToolFailure(item), { outcomeClass, category, code, classified: category !== 'tool-rejection-other' });
  }
  assert.equal(safeToolName(mcp('j', {})), 'mcp');
  assert.equal(safeToolName({ ...mcp('i', {}), name: 'paseo.run' }), 'mcp');
  assert.equal(requestFingerprint(mcp('k', {}, { detail: { type: 'unknown', input: { a: 1, b: 2 }, output: {} } })),
    requestFingerprint(mcp('l', {}, { detail: { type: 'unknown', input: { b: 2, a: 1 }, output: { changed: true } } })),
    'request equality ignores object key order and output');
});

test('records totals and windows, deduplicates replay, and distinguishes exact retry from later-success hint', t => {
  const { root, telemetry } = fixture(t);
  const failed = shell('call-secret-1', 'failed', {
    error: { message: 'Failed to create unified exec process: No such file or directory (os error 2)' },
  });
  telemetry.recordTurnStart({ agent: agent(), turnId: 'turn-secret-1' });
  telemetry.recordTurnEnd(turn('turn-secret-1', [failed]));
  telemetry.recordTurnEnd(turn('turn-secret-1', [failed]));
  telemetry.recordTurnStart({ agent: agent(), turnId: 'turn-secret-2' });
  telemetry.recordTurnEnd(turn('turn-secret-2', [shell('call-secret-2', 'completed')]));

  const rejected = mcp('call-secret-3', { isError: true, code: 'INVALID_RECORD' });
  telemetry.recordTurnStart({ agent: agent(), turnId: 'turn-secret-3' });
  telemetry.recordTurnEnd(turn('turn-secret-3', [rejected]));
  telemetry.recordTurnStart({ agent: agent(), turnId: 'turn-secret-4' });
  telemetry.recordTurnEnd(turn('turn-secret-4', [mcp('call-secret-4', {}, { metadata: { retryOfCallId: 'call-secret-3' } })]));

  const stored = readToolFailureTelemetry(root);
  assert.deepEqual(stored.totals, {
    turnsObserved: 4, totalCalls: 4, infrastructureFailures: 1, toolRejections: 1, commandNonzero: 0,
    exactRecoveries: 1, laterSuccessHints: 1, repeatedUnchanged: 0, evidenceGaps: 0, unclassified: 0,
  });
  assert.equal(stored.recent.find(row => row.category === 'process-spawn-enoent').laterSuccessHint, true);
  assert.equal(stored.recent.find(row => row.category === 'process-spawn-enoent').exactRecovery, false);
  assert.equal(stored.recent.find(row => row.category === 'invalid-record').exactRecovery, true);
  assert.deepEqual(stored.byTool.shell, {
    totalCalls: 2, infrastructureFailures: 1, toolRejections: 0, commandNonzero: 0,
    exactRecoveries: 0, laterSuccessHints: 1, repeatedUnchanged: 0,
  });
  const view = readToolFailureTelemetryView(root, new Date(1_800_000_100_000));
  assert.equal(view.windows.last24Hours.totalCalls, 4);
  assert.equal(view.windows.last7Days.infrastructureFailures, 1);
  const expired = readToolFailureTelemetryView(root, new Date(1_800_691_200_000));
  assert.equal(expired.windows.last24Hours.totalCalls, 0);
  assert.equal(expired.windows.last7Days.infrastructureFailures, 0);

  const bytes = readFileSync(join(root, TOOL_FAILURE_TELEMETRY_FILE), 'utf8');
  for (const secret of ['TOP_SECRET_TOKEN', '/Users/private', 'agent-secret-id', 'lead-secret-id', 'turn-secret', 'call-secret', 'Private customer']) {
    assert.doesNotMatch(bytes, new RegExp(secret), `telemetry must redact ${secret}`);
  }
  assert.equal(statSync(join(root, TOOL_FAILURE_TELEMETRY_FILE)).mode & 0o777, 0o600);
});

test('detects unchanged failed requests, closes the chain on success, and exposes deterministic remediation', t => {
  const { root, telemetry } = fixture(t);
  const failure = callId => shell(callId, 'failed', {
    error: { message: 'Failed to create unified exec process: No such file or directory (os error 2)' },
  });
  telemetry.recordTurnEnd(turn('repeat-1', [failure('repeat-call-1')]));
  telemetry.recordTurnEnd(turn('repeat-2', [failure('repeat-call-2')]));
  telemetry.recordTurnEnd(turn('repeat-success', [shell('repeat-call-3', 'completed')]));
  telemetry.recordTurnEnd(turn('new-cycle', [failure('repeat-call-4')]));

  const state = readToolFailureTelemetry(root);
  assert.equal(state.totals.repeatedUnchanged, 1);
  assert.equal(state.recent.filter(row => row.repeatedUnchanged).length, 1);
  assert.ok(state.recent.every(row => row.requestCycleClosed || row.turnKey === state.recent.at(-1).turnKey));
  const view = readToolFailureTelemetryView(root, new Date(1_800_000_100_000));
  assert.deepEqual(view.recurringPatterns, [{
    tool: 'shell', category: 'process-spawn-enoent', count: 1, remediation: 'verify-path-or-binary',
  }]);
  assert.equal(view.recent.filter(row => row.repeatedUnchanged).length, 1);
  assert.equal(view.recent.find(row => row.repeatedUnchanged).remediation, 'verify-path-or-binary');
  assert.doesNotMatch(JSON.stringify(view), /requestKey|requestCycleClosed|TOP_SECRET_TOKEN|\/Users\/private/);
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

test('migrates legacy counters into a separate summary instead of mixing meanings', t => {
  const root = mkdtempSync(join(tmpdir(), 'slp-tool-telemetry-v1-'));
  mkdirSync(join(root, 'state'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, TOOL_FAILURE_TELEMETRY_FILE), JSON.stringify({
    schemaVersion: 1, updatedAt: '2026-11-25T15:16:21.546Z',
    totals: { turnsObserved: 400, failedCalls: 324, recoveredCalls: 313, evidenceGaps: 79 },
    byCategory: {}, byTool: {}, recent: [], gaps: [], processedTurns: [digest('turn')], processedCalls: [digest('call')], active: {},
  }), { mode: 0o600 });
  const migrated = readToolFailureTelemetry(root, new Date('2026-11-27T00:00:00.000Z'));
  assert.equal(migrated.schemaVersion, 2);
  assert.deepEqual(migrated.legacy, {
    migratedAt: '2026-11-27T00:00:00.000Z', turnsObserved: 400, failedCalls: 324, recoveredCalls: 313, evidenceGaps: 79,
  });
  assert.equal(migrated.totals.totalCalls, 0);
  assert.equal(migrated.totals.infrastructureFailures, 0);
});

test('upgrades pre-retry-hygiene v2 state without discarding existing evidence', t => {
  const { root, telemetry } = fixture(t);
  telemetry.recordTurnEnd(turn('old-v2-turn', [shell('old-v2-call', 'failed', {
    error: { message: 'Failed to create unified exec process: No such file or directory (os error 2)' },
  })]));
  const file = join(root, TOOL_FAILURE_TELEMETRY_FILE);
  const oldV2 = JSON.parse(readFileSync(file, 'utf8'));
  delete oldV2.totals.repeatedUnchanged;
  for (const row of Object.values(oldV2.byTool)) delete row.repeatedUnchanged;
  for (const row of Object.values(oldV2.byProvider)) delete row.repeatedUnchanged;
  for (const row of oldV2.hourBuckets) delete row.repeatedUnchanged;
  for (const row of oldV2.recent) {
    delete row.requestKey;
    delete row.requestCycleClosed;
    delete row.repeatedUnchanged;
    delete row.remediation;
  }
  writeFileSync(file, JSON.stringify(oldV2), { mode: 0o600 });

  const upgraded = readToolFailureTelemetry(root);
  assert.equal(upgraded.totals.infrastructureFailures, 1);
  assert.equal(upgraded.totals.repeatedUnchanged, 0);
  assert.equal(upgraded.byTool.shell.repeatedUnchanged, 0);
  assert.equal(upgraded.byProvider['slp-codex-peer'].repeatedUnchanged, 0);
  assert.equal(upgraded.hourBuckets[0].repeatedUnchanged, 0);
  assert.deepEqual(upgraded.recent.map(row => ({
    requestKey: row.requestKey,
    requestCycleClosed: row.requestCycleClosed,
    repeatedUnchanged: row.repeatedUnchanged,
    remediation: row.remediation,
  })), [{
    requestKey: null,
    requestCycleClosed: false,
    repeatedUnchanged: false,
    remediation: 'verify-path-or-binary',
  }]);
  assert.equal(readToolFailureTelemetryView(root).status, 'available');
});

test('does not mask invalid retry-hygiene fields as a legacy v2 upgrade', t => {
  const { root, telemetry } = fixture(t);
  telemetry.recordTurnEnd(turn('invalid-v2-turn', [shell('invalid-v2-call', 'failed', {
    error: { message: 'Permission denied by sandbox' },
  })]));
  const file = join(root, TOOL_FAILURE_TELEMETRY_FILE);
  const invalid = JSON.parse(readFileSync(file, 'utf8'));
  invalid.totals.repeatedUnchanged = 'not-a-count';
  delete invalid.recent[0].requestKey;
  writeFileSync(file, JSON.stringify(invalid), { mode: 0o600 });

  assert.throws(() => readToolFailureTelemetry(root), /invalid tool failure telemetry/);
  assert.equal(readToolFailureTelemetryView(root).status, 'unavailable');
});

test('corrupt telemetry fails closed instead of overwriting evidence', t => {
  const { root } = fixture(t);
  const file = join(root, TOOL_FAILURE_TELEMETRY_FILE);
  const before = '{not-json\n';
  writeFileSync(file, before, { mode: 0o600 });
  assert.throws(() => createToolFailureTelemetry({ stableRoot: root }), /invalid tool failure telemetry/);
  assert.equal(readFileSync(file, 'utf8'), before);
  assert.deepEqual(readToolFailureTelemetryView(root), {
    schemaVersion: 2, status: 'unavailable', startedAt: null, updatedAt: null, totals: null, windows: null, legacy: null,
    byCategory: [], byTool: [], byProvider: [], recent: [], recurringPatterns: [], gaps: [],
    omitted: { recent: 0, gaps: 0 }, reason: 'invalid-state',
  });
});

test('projects a bounded UI view without internal correlation hashes or signatures', t => {
  const { root, telemetry } = fixture(t);
  telemetry.recordTurnStart({ agent: agent(), turnId: 'turn-secret-view' });
  telemetry.recordTurnEnd(turn('turn-secret-view', [shell('call-secret-view', 'failed', {
    error: { message: 'Failed to create unified exec process: No such file or directory (os error 2)' },
  })]));
  const view = readToolFailureTelemetryView(root, new Date(1_800_000_100_000));
  assert.equal(view.status, 'available');
  assert.equal(view.totals.infrastructureFailures, 1);
  assert.deepEqual(view.byCategory, [{ category: 'process-spawn-enoent', count: 1 }]);
  assert.equal(view.recent[0].tool, 'shell');
  const bytes = JSON.stringify(view);
  for (const secret of ['callKey', 'agentKey', 'turnKey', 'retryKey', 'requestKey', 'signature', 'turn-secret-view', 'call-secret-view']) {
    assert.doesNotMatch(bytes, new RegExp(secret));
  }
});

test('reports telemetry not recorded without treating it as corrupt', t => {
  const root = mkdtempSync(join(tmpdir(), 'slp-tool-telemetry-empty-'));
  mkdirSync(join(root, 'state'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  assert.equal(readToolFailureTelemetryView(root).status, 'not-recorded');
});

test('AI analysis receives bounded evidence and persists a human-gated improvement lifecycle', async t => {
  const { root, telemetry } = fixture(t);
  const failure = callId => shell(callId, 'failed', {
    error: { message: 'Failed to create unified exec process: No such file or directory (os error 2)' },
  });
  telemetry.recordTurnEnd(turn('analysis-1', [failure('analysis-call-1')]));
  telemetry.recordTurnEnd(turn('analysis-2', [failure('analysis-call-2')]));
  telemetry.recordTurnEnd(turn('analysis-3', [failure('analysis-call-3')]));

  writeFileSync(join(root, 'state', 'jev.json'), JSON.stringify({
    schemaVersion: 1, enabled: true, capabilities: {},
    provider: { kind: 'custom', baseUrl: 'http://localhost:1234', model: 'local-jev' },
  }), { mode: 0o600 });
  const choices = [
    'verify-execution-prerequisites', 'correct-request-contract', 'refresh-durable-state',
    'restore-capability-or-authority', 'stabilize-network-or-infrastructure',
    'handle-command-outcome', 'insufficient-evidence',
  ];
  let outbound;
  let nowTick = 0;
  const improvement = createToolFailureImprovement({
    now: () => new Date(1_800_000_100_000 + nowTick++ * 1000),
    uuid: () => '11111111-1111-4111-8111-111111111111',
    fetchImpl: async (_url, init) => {
      outbound = JSON.parse(init.body);
      return { ok: true, json: async () => ({
        model: 'local-jev', answers: { improvement: {
          type: 'choice', choice: 'verify-execution-prerequisites', confidence: 0.82,
          probabilities: Object.fromEntries(choices.map((choice, index) => [choice, index === 0 ? 0.82 : 0.03])),
        } },
      }) };
    },
  });

  const before = improvement.get(root);
  assert.equal(before.eligibility.eligible, true);
  assert.equal(before.eligibility.reason, 'repeated-unchanged');
  const analyzed = await improvement.analyze(root, {
    schemaVersion: 1, target: { hostId: 'host-a', daemonHome: '/private/home' },
    expectedEvidenceUpdatedAt: readToolFailureTelemetryView(root).updatedAt,
  });
  assert.equal(analyzed.candidate.status, 'proposed');
  assert.equal(analyzed.candidate.template, 'verify-execution-prerequisites');
  assert.equal(analyzed.candidate.confidence, 0.82);
  assert.equal(analyzed.candidate.repeatedUnchanged, 2);
  assert.equal(improvement.get(root).candidate.stale, false,
    'wall-clock movement alone must not stale an unchanged evidence window');
  assert.doesNotMatch(JSON.stringify(outbound), /TOP_SECRET_TOKEN|\/Users\/private|requestKey|callKey|agentKey|turnKey/);
  assert.deepEqual(Object.keys(outbound.state).sort(), ['byCategory', 'byTool', 'gaps', 'recurringPatterns', 'updatedAt', 'windows']);

  let candidate = analyzed.candidate;
  for (const [action, status] of [['approve', 'approved'], ['mark-implemented', 'implemented'], ['mark-verified', 'verified']]) {
    candidate = improvement.update(root, {
      schemaVersion: 1, target: { hostId: 'host-a', daemonHome: '/private/home' },
      candidateId: candidate.id, expectedUpdatedAt: candidate.updatedAt, action,
    }).candidate;
    assert.equal(candidate.status, status);
    assert.equal(candidate.stale, false);
  }
  telemetry.recordTurnEnd(turn('analysis-new-evidence', [failure('analysis-call-4')]));
  assert.equal(improvement.get(root).candidate.stale, true);

  const bytes = readFileSync(join(root, TOOL_FAILURE_IMPROVEMENTS_FILE), 'utf8');
  assert.doesNotMatch(bytes, /TOP_SECRET_TOKEN|\/Users\/private|agent-secret-id|turn-secret|call-secret/);
  assert.equal(statSync(join(root, TOOL_FAILURE_IMPROVEMENTS_FILE)).mode & 0o777, 0o600);

  const invalidAnalysis = createToolFailureImprovement({
    now: () => new Date(1_800_000_200_000),
    uuid: () => '22222222-2222-4222-8222-222222222222',
    fetchImpl: async () => ({ ok: true, json: async () => ({
      model: 'local-jev', answers: { improvement: { type: 'choice', choice: 'invent-policy', confidence: 1, probabilities: {} } },
    }) }),
  });
  await assert.rejects(() => invalidAnalysis.analyze(root, {
    schemaVersion: 1, target: { hostId: 'host-a', daemonHome: '/private/home' },
    expectedEvidenceUpdatedAt: readToolFailureTelemetryView(root, new Date(1_800_000_200_000)).updatedAt,
  }), /invalid structured answer/);
  assert.equal(JSON.parse(readFileSync(join(root, TOOL_FAILURE_IMPROVEMENTS_FILE), 'utf8')).candidates.length, 1,
    'invalid AI output never creates a candidate');
});
