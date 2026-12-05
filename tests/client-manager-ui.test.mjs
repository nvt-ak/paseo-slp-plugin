import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import TestRenderer from 'react-test-renderer';
import { FAMILY_IDS } from '../plugin/shared/runtime/families.ts';
import { act, deferredRpc, loadHooks } from './helpers/client-hooks-harness.mjs';

const A = 'a'.repeat(64), B = 'b'.repeat(64);
const emptyToolTelemetry = { schemaVersion: 2, status: 'not-recorded', startedAt: null, updatedAt: null,
  totals: null, windows: null, legacy: null, byCategory: [], byTool: [], byProvider: [], recent: [], gaps: [],
  recurringPatterns: [], omitted: { recent: 0, gaps: 0 }, reason: 'not-recorded' };
const emptyToolImprovement = { schemaVersion: 1,
  eligibility: { eligible: false, reason: 'telemetry-unavailable', detail: 'A valid v2 telemetry snapshot is required before AI analysis.' },
  candidate: null };
const zeroToolCounters = { turnsObserved: 0, totalCalls: 0, infrastructureFailures: 0, toolRejections: 0,
  commandNonzero: 0, exactRecoveries: 0, laterSuccessHints: 0, repeatedUnchanged: 0, evidenceGaps: 0, unclassified: 0 };
export const colors = Object.fromEntries(['foreground', 'foregroundMuted', 'statusDanger', 'statusWarning', 'statusSuccess',
  'surface0', 'surface1', 'surface2', 'border', 'accent', 'accentForeground'].map(key => [key, '#123456']));
const runtime = over => ({ schemaVersion: 1, target: { hostId: 'host-a', daemonHome: '/canonical/a' }, state: 'ACTIVE',
  embeddedCandidateSha256: B, binding: { candidateSha256: A, bindingSha256: A, payloadSha256: A,
    launchSetSha256: A, runtimePath: '/runtime', nodePath: '/node', baseline: 'fresh' },
  families: [], operation: null, conflicts: [], verifiedAt: null, retainedRuntimeCount: 0,
  communicationLanguage: null, liveAcceptance: null, managedProfiles: [], ...over });

async function render(t, Component, props) {
  let renderer;
  await act(async () => { renderer = TestRenderer.create(React.createElement(Component, props)); });
  t.after(async () => { await act(async () => renderer.unmount()); });
  return renderer;
}

test('Jev overview keeps an unavailable read, unknown state and invalid config distinct from a disabled capability', async t => {
  const { jevSummary } = await loadHooks(t);
  const view = { configured: true, enabled: false, error: null };
  assert.equal(jevSummary(view, null), 'Disabled');
  assert.equal(jevSummary({ ...view, enabled: null }, null), 'State unavailable');
  assert.equal(jevSummary({ ...view, configured: false }, null), 'Not configured');
  assert.equal(jevSummary({ ...view, error: 'invalid configuration' }, null), 'Configuration error; open Routing / Jev');
  assert.equal(jevSummary(view, 'read failed'), 'Read unavailable');
  assert.equal(jevSummary(null, null), 'Awaiting settings read');
  const draft = { dirty: true, saved: false }, saved = { dirty: false, saved: true };
  assert.equal(jevSummary(view, null, draft), 'Unsaved settings · Saved state: Disabled');
  assert.equal(jevSummary(view, null, saved), 'Saved settings · Disabled');
  for (const editor of [draft, saved]) {
    const prefix = editor.dirty ? 'Unsaved settings · Saved state: ' : '';
    assert.equal(jevSummary(view, 'read failed', editor), `${prefix}Read unavailable`);
    assert.equal(jevSummary(null, null, editor), `${prefix}Awaiting settings read`);
    assert.equal(jevSummary({ ...view, enabled: null }, null, editor), `${prefix}State unavailable`);
    assert.equal(jevSummary({ ...view, configured: false }, null, editor), `${prefix}Not configured`);
    assert.equal(jevSummary({ ...view, error: 'invalid configuration' }, null, editor), `${prefix}Configuration error; open Routing / Jev`);
  }
});

test('slim option controls retain selection, touch slop and themed focus without forced pill height', async t => {
  const mod = await loadHooks(t), selected = [];
  mod.primitiveState.tree = true;
  for (const variant of ['pill', 'choice']) {
    const renderer = await render(t, mod.ChipSelect, { colors, variant, value: 'high',
      options: [{ label: 'Provider default (low)', value: 'default' }, { label: 'high', value: 'high' }],
      onChange: value => selected.push(value) });
    const buttons = renderer.root.findAll(node => node.props.accessibilityRole === 'button'
      && typeof node.props.style === 'function' && typeof node.props.onPress === 'function');
    const control = buttons[0];
    const style = Object.assign({}, ...control.props.style({ pressed: false, focused: true }).filter(Boolean));
    assert.equal(style.minHeight, undefined, '44px minimum must not inflate the visible option');
    assert.equal(style.paddingVertical, variant === 'pill' ? 5 : 6);
    assert.deepEqual(control.props.hitSlop, { top: 3, bottom: 3, left: 0, right: 0 });
    const gap = variant === 'pill' ? mod.controlStyles.chipRow.gap : mod.controlStyles.choiceRow.gap;
    assert.ok(control.props.hitSlop.top + control.props.hitSlop.bottom <= gap, 'wrapped touch expansions do not overlap');
    assert.equal(style.outlineColor, colors.accent);
    assert.equal(style.outlineWidth, 3);
    assert.equal(buttons.find(node => node.props.accessibilityState.selected).props.accessibilityState.disabled, false);
    await act(async () => control.props.onPress());
  }
  assert.deepEqual(selected, ['default', 'default']);
});

test('model picker preserves selection on disclosure, clears to provider default and accepts a manual ID', async t => {
  const mod = await loadHooks(t), changes = [];
  mod.primitiveState.tree = true;
  let opens = 0;
  function Picker() {
    const [value, setValue] = React.useState('saved-model');
    return React.createElement(mod.OptionPicker, { colors, label: 'Model', value,
      options: [{ id: 'catalog-model', label: 'Catalog model' }],
      onOpen: () => { opens++; },
      onChange: next => { changes.push(next); setValue(next); } });
  }
  const renderer = await render(t, Picker, {});
  const control = (type, label) => renderer.root.find(node => node.type === type
    && node.props.accessibilityLabel === label);
  const press = async label => { await act(async () => control('Pressable', label).props.onPress()); };
  const text = () => JSON.stringify(renderer.toJSON());

  assert.match(text(), /saved-model/);
  await press('Change model');
  assert.equal(opens, 1);
  assert.equal(control('Pressable', 'Close Model').props.accessibilityState.expanded, true);
  assert.match(text(), /saved-model/);
  assert.deepEqual(changes, [], 'opening the picker must not replace the saved model');
  await press('Close Model');
  await press('Change model');
  assert.equal(opens, 2);
  assert.deepEqual(changes, [], 'closing and reopening must not edit the model');

  await press('Select Provider default');
  assert.deepEqual(changes, ['']);
  assert.equal(control('Pressable', 'Change model').props.accessibilityState.expanded, false);
  assert.doesNotMatch(text(), /saved-model/);
  assert.match(text(), /Provider default/);

  await press('Change model');
  await press('Select Catalog model catalog-model');
  assert.deepEqual(changes, ['', 'catalog-model']);
  assert.match(text(), /Catalog model/);
  await press('Change model');
  await press('Enter model ID manually');
  assert.deepEqual(changes, ['', 'catalog-model'], 'manual disclosure must not edit the model');
  assert.equal(control('TextInput', 'Model ID').props.value, 'catalog-model');
  await act(async () => control('TextInput', 'Model ID').props.onChangeText('custom-model'));
  assert.deepEqual(changes, ['', 'catalog-model', 'custom-model']);
  assert.equal(control('TextInput', 'Model ID').props.value, 'custom-model');
  await press('Close Model');
  assert.match(text(), /custom-model/);
  await press('Change model');
  assert.equal(control('TextInput', 'Model ID').props.value, 'custom-model');
  assert.deepEqual(changes, ['', 'catalog-model', 'custom-model']);
});

test('binding identity distinguishes mismatch, missing read, unbound and verification without truncating pins', async t => {
  const mod = await loadHooks(t);
  const renderer = await render(t, mod.RuntimeIdentity, { colors, statusView: runtime(), home: '/typed' });
  const text = () => JSON.stringify(renderer.toJSON());
  assert.match(text(), /Runtime differs from this plugin/);
  assert.match(text(), /Choose Update SLP runtime/);
  assert.match(text(), /Reloading the UI does not change the active binding/);
  assert.match(text(), /Not yet verified/);
  assert.ok(text().includes(A) && text().includes(B));
  assert.ok(text().includes('/canonical/a'));
  assert.doesNotMatch(text(), /\/typed/);
  await act(async () => renderer.update(React.createElement(mod.RuntimeIdentity,
    { colors, statusView: runtime({ binding: null, verifiedAt: '2026-10-11T04:00:00Z' }), home: '/typed' })));
  assert.match(text(), /No active binding/);
  assert.match(text(), new RegExp(mod.formatTimestamp('2026-10-11T04:00:00Z').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.doesNotMatch(text(), /2026-10-11T04:00:00Z/);
  assert.doesNotMatch(text(), /Runtime differs from this plugin/);
  assert.doesNotMatch(text(), /Choose Update SLP runtime/);
  await act(async () => renderer.update(React.createElement(mod.RuntimeIdentity, { colors, statusView: null, home: '/typed' })));
  assert.match(text(), /Awaiting inspection/);
  assert.doesNotMatch(text(), /No active binding|Not yet verified/);
});

test('Manager starts at Overview, exposes conflicts, keeps drafts across sections and never writes on navigation', async t => {
  const mod = await loadHooks(t);
  const calls = [];
  mod.paseoState.current = { agents: { list: async () => ({ entries: [] }) }, rpc: async (contract, input) => {
    calls.push({ name: contract.name, input });
    switch (contract.name) {
      case 'local-target': return { daemonHome: '/a' };
      case 'status': return runtime({ conflicts: [{ code: 'CONFIG_DRIFT', message: 'fixture conflict', path: '/config' }] });
      case 'get-role-routing': return { routing: { schemaVersion: 1, supervisor: { family: 'codex', model: 'saved-model' }, lead: { family: 'codex' } } };
      case 'get-peer-pool': return { pool: null, sha256: null, error: null, legacy: null, legacyError: null };
      case 'get-jev': return { jev: { configured: false, enabled: false, capabilities: { routing: false, supervision: false }, provider: null, sha256: null, error: null } };
      case 'get-supervision': return { schemaVersion: 2, config: null, sha256: null, migration: null, observations: [], gates: {}, diagnostics: { droppedEvents: 0, reasons: [] }, unverified: [], error: null };
      case 'get-tool-failure-telemetry': return emptyToolTelemetry;
      case 'get-tool-failure-improvement': return emptyToolImprovement;
      case 'catalog': return { models: [], modes: [], features: [], error: 'fixture catalog unavailable' };
      default: throw new Error(`Unexpected RPC ${contract.name}`);
    }
  } };
  const renderer = await render(t, mod.ManagerSurface, { host: { id: 'host-a', label: 'Fixture host' },
    layout: { compact: true, platform: 'web' }, theme: { colors } });
  const tab = name => renderer.root.findByProps({ accessibilityLabel: `${name} tab` });
  assert.equal(tab('Overview').props.accessibilityState.selected, true);
  assert.match(JSON.stringify(renderer.toJSON()), /fixture conflict/);
  await act(async () => tab('Profiles').props.onPress());
  const card = renderer.root.findByType(mod.ManagerSurface).findAll(node => node.type.name === 'RoutingCard')[0];
  await act(async () => card.props.routing.setField('supervisor', 'model')('unsaved-model'));
  await act(async () => tab('Supervision').props.onPress());
  await act(async () => tab('Profiles').props.onPress());
  assert.equal(card.props.routing.form.supervisor.model, 'unsaved-model');
  assert.match(JSON.stringify(renderer.toJSON()), /Save profiles/);
  assert.equal(calls.filter(call => /^(set-|activate|reconcile|deactivate|test-)/.test(call.name)).length, 0);
});

async function managerRig(t, extra = {}, adapters = {}, tree = false) {
  const mod = await loadHooks(t), reads = deferredRpc(), calls = [];
  mod.primitiveState.tree = tree;
  mod.paseoState.current = { agents: { list: async () => ({ entries: adapters.agents ? await adapters.agents() : [] }) }, rpc: (contract, input) => {
    calls.push({ name: contract.name, input });
    if (adapters[contract.name]) return adapters[contract.name](input);
    if (contract.name === 'local-target') return Promise.resolve({ daemonHome: '/a' });
    if (contract.name === 'status') return reads.rpc(input);
    if (contract.name === 'get-role-routing') return Promise.resolve({ routing: null });
    if (contract.name === 'get-peer-pool') return Promise.resolve({ pool: null, sha256: null, error: null, legacy: null, legacyError: null });
    if (contract.name === 'get-jev') return Promise.resolve({ jev: null });
    if (contract.name === 'get-decision-observations') return Promise.resolve({ schemaVersion: 1,
      processStartedAt: '2026-12-04T00:00:00.000Z', sources: [
        { kind: 'routing', status: 'available' }, { kind: 'workflow', status: 'not-recorded' },
        { kind: 'supervision', status: 'unavailable' },
      ], observations: [] });
    if (contract.name === 'get-supervision') return Promise.resolve({ config: null, observations: [], unverified: [], diagnostics: { droppedEvents: 0, reasons: [] } });
    if (contract.name === 'get-tool-failure-telemetry') return Promise.resolve(emptyToolTelemetry);
    if (contract.name === 'get-tool-failure-improvement') return Promise.resolve(emptyToolImprovement);
    if (contract.name === 'catalog') return Promise.resolve({ models: [], modes: [], features: [], error: null });
    throw new Error(`Unapproved fixture call ${contract.name}`);
  } };
  const base = { host: { id: 'host-a', label: 'Fixture host' }, layout: { compact: true, platform: 'web' }, theme: { colors }, params: {}, ...extra };
  const renderer = await render(t, mod.ManagerSurface, base);
  const update = async over => act(async () => renderer.update(React.createElement(mod.ManagerSurface, { ...base, ...over })));
  const routing = () => renderer.root.findAll(node => node.type.name === 'RoutingCard')[0]?.props.routing;
  return { mod, reads, calls, renderer, update, routing };
}

const control = (rig, label) => rig.renderer.root.findAll(node => node.props.label === label && typeof node.props.onPress === 'function')[0];
const visible = node => {
  for (let current = node; current; current = current.parent) {
    if ([current.props.style].flat().some(style => style?.display === 'none')) return false;
  }
  return true;
};
const modal = rig => rig.renderer.root.findAll(node => node.type === 'Modal')[0];
async function acknowledge(rig) {
  const dialog = modal(rig);
  for (const title of ['Exclusive configuration window', 'Daemon home confirmed']) {
    await act(async () => dialog.findAll(node => node.props.title === title && typeof node.props.onToggle === 'function')[0].props.onToggle(true));
  }
}

test('Overview shows bounded tool reliability classes, windows and evidence gaps', async t => {
  const telemetry = { schemaVersion: 2, status: 'available', startedAt: '2026-11-25T12:00:00.000Z', updatedAt: '2026-11-25T15:16:21.546Z',
    totals: { ...zeroToolCounters, turnsObserved: 12, totalCalls: 20, infrastructureFailures: 3, toolRejections: 2,
      commandNonzero: 4, exactRecoveries: 1, laterSuccessHints: 2, repeatedUnchanged: 1, evidenceGaps: 1 },
    windows: {
      last24Hours: { ...zeroToolCounters, turnsObserved: 12, totalCalls: 20, infrastructureFailures: 3,
        toolRejections: 2, commandNonzero: 4, exactRecoveries: 1, laterSuccessHints: 2, repeatedUnchanged: 1, evidenceGaps: 1,
        from: '2026-11-24T15:16:21.546Z', to: '2026-11-25T15:16:21.546Z' },
      last7Days: { ...zeroToolCounters, turnsObserved: 12, totalCalls: 20, infrastructureFailures: 3,
        toolRejections: 2, commandNonzero: 4, exactRecoveries: 1, laterSuccessHints: 2, repeatedUnchanged: 1, evidenceGaps: 1,
        from: '2026-11-18T15:16:21.546Z', to: '2026-11-25T15:16:21.546Z' },
    },
    legacy: null,
    byCategory: [{ category: 'process-spawn-enoent', count: 3 }],
    byTool: [{ tool: 'shell', totalCalls: 7, infrastructureFailures: 3, toolRejections: 0, commandNonzero: 4,
      exactRecoveries: 1, laterSuccessHints: 2, repeatedUnchanged: 1 }],
    byProvider: [],
    recent: [{ observedAt: '2026-11-25T15:16:20.000Z', provider: 'slp-codex-peer', tool: 'shell',
      outcomeClass: 'infrastructure-failure', category: 'process-spawn-enoent', code: null,
      exactRecovery: true, laterSuccessHint: false, repeatedUnchanged: true,
      remediation: 'verify-path-or-binary', outcome: 'completed' }],
    recurringPatterns: [{ tool: 'shell', category: 'process-spawn-enoent', count: 1,
      remediation: 'verify-path-or-binary' }],
    gaps: [{ observedAt: '2026-11-25T15:16:21.000Z', provider: 'slp-codex-lead', reason: 'unknown-boundary', outcome: 'unknown' }],
    omitted: { recent: 0, gaps: 0 }, reason: null };
  const rig = await managerRig(t, {}, { 'get-tool-failure-telemetry': async () => telemetry }, true);
  await act(async () => rig.reads.calls[0].resolve(runtime()));
  let text = JSON.stringify(rig.renderer.toJSON());
  assert.match(text, /Running\. Infrastructure failures observed\./);
  assert.match(text, /Evidence weight/);
  assert.match(text, /Needs attention/);
  assert.match(text, /Configuration facts/);
  assert.match(text, /Coverage gaps/);
  assert.match(text, /Tool reliability/);
  assert.match(text, /20/);
  assert.match(text, /Infrastructure failures/);
  assert.match(text, /Tool rejections/);
  assert.match(text, /Command non-zero/);
  assert.match(text, /Recurring unchanged requests/);
  assert.match(text, /Verify the working directory/);
  assert.match(text, /Failed requests were repeated unchanged/);
  assert.match(text, /process spawn enoent/);
  assert.doesNotMatch(text, /Turn boundary could not be verified/);
  assert.doesNotMatch(text, /callKey|agentKey|turnKey|signature/);
  let displayed = rig.renderer.root.findAll(node => node.type === 'Text').flatMap(node => node.children);
  assert.ok(displayed.includes(rig.mod.formatTimestamp(telemetry.updatedAt)));
  assert.ok(!displayed.includes(rig.mod.formatTimestamp(telemetry.recent[0].observedAt)));
  assert.ok(!displayed.includes(telemetry.updatedAt));
  assert.ok(!displayed.includes(telemetry.recent[0].observedAt));
  const recentDisclosure = rig.renderer.root.findAll(node => node.type.name === 'Collapse'
    && node.props.title === 'Recent non-success outcomes')[0];
  const gapsDisclosure = rig.renderer.root.findAll(node => node.type.name === 'Collapse'
    && node.props.title === 'Coverage gaps')[0];
  assert.equal(recentDisclosure.props.open, false);
  assert.equal(gapsDisclosure.props.open, false);
  assert.match(recentDisclosure.props.subtitle, /1 recent outcome/);
  assert.match(gapsDisclosure.props.subtitle, /1 recent gap/);
  await act(async () => recentDisclosure.props.onToggle(true));
  await act(async () => gapsDisclosure.props.onToggle(true));
  text = JSON.stringify(rig.renderer.toJSON());
  assert.match(text, /Turn boundary could not be verified/);
  displayed = rig.renderer.root.findAll(node => node.type === 'Text').flatMap(node => node.children);
  assert.ok(displayed.includes(rig.mod.formatTimestamp(telemetry.recent[0].observedAt)));
  const recentOutcomes = rig.renderer.root.findByProps({ accessibilityLabel: 'Recent non-success outcomes' });
  assert.equal(recentOutcomes.type.displayName, 'ScrollView');
  assert.equal(recentOutcomes.props.nestedScrollEnabled, true);
  assert.equal(recentOutcomes.props.showsVerticalScrollIndicator, true);
  const before = rig.calls.filter(call => call.name === 'get-tool-failure-telemetry').length;
  const card = rig.renderer.root.findAll(node => node.type.name === 'ToolFailureTelemetryCard')[0];
  await act(async () => card.props.telemetry.refresh());
  assert.equal(rig.calls.filter(call => call.name === 'get-tool-failure-telemetry').length, before + 1);
});

test('Overview never claims verified evidence while tool telemetry is still loading', async t => {
  const telemetry = deferredRpc();
  const rig = await managerRig(t, {}, { 'get-tool-failure-telemetry': input => telemetry.rpc(input) }, true);
  await act(async () => rig.reads.calls[0].resolve(runtime()));
  let text = JSON.stringify(rig.renderer.toJSON());
  assert.match(text, /Running\. Evidence pending\./);
  assert.match(text, /Evidence weight/);
  assert.match(text, /Loading/);
  assert.doesNotMatch(text, /Running\. Evidence verified\./);

  await act(async () => telemetry.calls[0].resolve({ ...emptyToolTelemetry, status: 'available', updatedAt: '2026-11-25T16:00:00.000Z',
    startedAt: '2026-11-25T15:00:00.000Z', totals: { ...zeroToolCounters, turnsObserved: 1 },
    windows: {
      last24Hours: { ...zeroToolCounters, turnsObserved: 1, from: '2026-11-24T16:00:00.000Z', to: '2026-11-25T16:00:00.000Z' },
      last7Days: { ...zeroToolCounters, turnsObserved: 1, from: '2026-11-18T16:00:00.000Z', to: '2026-11-25T16:00:00.000Z' },
    }, reason: null }));
  text = JSON.stringify(rig.renderer.toJSON());
  assert.match(text, /Running\. Binding needs attention\./);
  assert.doesNotMatch(text, /Running\. Evidence verified\./);
});

test('AI tool analysis exposes a structured candidate and human-gated lifecycle', async t => {
  const telemetry = {
    ...emptyToolTelemetry, status: 'available', reason: null,
    startedAt: '2026-11-27T00:00:00.000Z', updatedAt: '2026-11-27T01:00:00.000Z',
    totals: { ...zeroToolCounters, turnsObserved: 20, totalCalls: 20, infrastructureFailures: 3, repeatedUnchanged: 2 },
    windows: {
      last24Hours: { ...zeroToolCounters, turnsObserved: 20, totalCalls: 20, infrastructureFailures: 3,
        repeatedUnchanged: 2, from: '2026-11-26T01:00:00.000Z', to: '2026-11-27T01:00:00.000Z' },
      last7Days: { ...zeroToolCounters, turnsObserved: 20, totalCalls: 20, infrastructureFailures: 3,
        repeatedUnchanged: 2, from: '2026-11-20T01:00:00.000Z', to: '2026-11-27T01:00:00.000Z' },
    },
  };
  let candidate = null;
  let revision = 0;
  const view = () => ({ schemaVersion: 1,
    eligibility: { eligible: true, reason: 'repeated-unchanged', detail: '2 unchanged failed requests repeated in the last 24 hours.' },
    candidate });
  const makeCandidate = status => ({
    id: '11111111-1111-4111-8111-111111111111',
    createdAt: '2026-11-27T01:00:01.000Z', updatedAt: `2026-11-27T01:00:0${++revision}.000Z`,
    status, stale: false, template: 'verify-execution-prerequisites', confidence: 0.82,
    tool: 'shell', category: 'process-spawn-enoent', occurrences: 3, repeatedUnchanged: 2, evidenceGaps: 0,
  });
  const analyses = deferredRpc();
  let improvementReads = 0;
  const rig = await managerRig(t, {}, {
    'get-tool-failure-telemetry': async () => telemetry,
    'get-tool-failure-improvement': async () => {
      if (++improvementReads > 1) throw new Error('fixture reconciliation read failed');
      return view();
    },
    'analyze-tool-failures': input => analyses.rpc(input),
    'update-tool-improvement': async input => ({ schemaVersion: 1,
      candidate: candidate = makeCandidate(input.action === 'approve' ? 'implemented' : 'dismissed') }),
  }, true);
  await act(async () => rig.reads.calls[0].resolve(runtime({ embeddedCandidateSha256: A,
    managedProfiles: [{ id: 'slp-lead', provider: 'slp-omniroute-lead', model: 'room-lead',
      modeId: 'default', thinkingOptionId: 'high', featureValues: { service_tier: 'priority' } }],
  })));
  let text = JSON.stringify(rig.renderer.toJSON());
  assert.match(text, /Analyze failure patterns/);
  const card = rig.renderer.root.findAll(node => node.type.name === 'ToolFailureTelemetryCard')[0];
  let pendingAnalysis;
  await act(async () => { pendingAnalysis = card.props.improvement.analyze(telemetry.updatedAt); });
  const progress = rig.renderer.root.findAll(node => node.type === 'View' && node.props.accessibilityRole === 'progressbar');
  assert.equal(progress.length, 1);
  assert.equal(progress[0].props.accessibilityLabel, 'Analyzing latest tool reliability evidence');
  assert.match(JSON.stringify(rig.renderer.toJSON()), /Analyzing latest evidence/);
  await act(async () => {
    analyses.calls[0].resolve({ schemaVersion: 1, candidate: candidate = makeCandidate('proposed') });
    await pendingAnalysis;
  });
  assert.equal(rig.renderer.root.findAll(node => node.type === 'View' && node.props.accessibilityRole === 'progressbar').length, 0);
  text = JSON.stringify(rig.renderer.toJSON());
  assert.match(text, /Improvement state unavailable/);
  assert.match(text, /Execution prerequisites are the strongest supported cause/);
  assert.match(text, /Approval preview/);
  assert.match(text, /Before dispatch, verify the working directory/);
  assert.match(text, /Grants no new scope, authority, permission, retry budget or acceptance claim/);
  assert.match(text, /Runtime role guidance/);
  assert.match(text, /Repository files changed/);
  assert.match(text, /None/);
  assert.match(text, /MCP server or schema changed/);
  assert.match(text, /tool-failure-improvements\.json/);
  assert.match(text, /Approve runtime guidance/);
  assert.match(text, /82%/);

  const finished = deferredRpc(), creates = [];
  rig.mod.paseoState.current.workspaces = {
    list: async () => ({ entries: [
      { id: 'workspace-a', projectDisplayName: 'Paseo SLP', name: 'main', title: 'Main repository',
        projectRootPath: '/repo', workspaceDirectory: '/repo', workspaceKind: 'local_checkout',
        internal: false, background: false, archivingAt: null },
      { id: 'workspace-clone', projectDisplayName: 'Paseo SLP', name: 'fix-tool-calls', title: 'Fix tool calls',
        projectRootPath: '/repo', workspaceDirectory: '/repo/.worktrees/fix-tool-calls', workspaceKind: 'worktree',
        internal: false, background: false, archivingAt: null },
      { id: 'workspace-duplicate', projectDisplayName: 'Paseo SLP', name: 'another-main-session', title: 'Another main session',
        projectRootPath: '/repo', workspaceDirectory: '/repo', workspaceKind: 'local_checkout',
        internal: false, background: false, archivingAt: null },
    ], pageInfo: {}, requestId: 'list-a' }),
    ref: id => ({ agents: { create: async options => {
      creates.push({ id, options });
      return { id: 'investigator-a', waitForFinish: () => finished.rpc({}) };
    } } }),
  };
  await act(async () => control(rig, 'Select main repository').props.onPress());
  text = JSON.stringify(rig.renderer.toJSON());
  assert.match(text, /Paseo SLP \/ Main repository/);
  assert.doesNotMatch(text, /Fix tool calls|Another main session/);
  assert.match(text, /Linked worktrees and checkout clones are excluded/);
  await act(async () => control(rig, 'Investigate source-level fix').props.onPress());
  assert.equal(creates.length, 1);
  assert.equal(creates[0].id, 'workspace-a');
  assert.equal(creates[0].options.config.provider, 'slp-omniroute-lead/room-lead');
  assert.equal(creates[0].options.config.modeId, 'default');
  assert.match(creates[0].options.config.systemPrompt, /read-only source investigation agent/);
  assert.match(creates[0].options.prompt, /Do not edit or create files/);
  assert.match(creates[0].options.prompt, /Matching outcomes: 3/);
  assert.equal(creates[0].options.outputSchema.properties.changes.maxItems, 6);
  assert.match(JSON.stringify(rig.renderer.toJSON()), /Inspecting code and preparing a reviewable proposal/);
  await act(async () => finished.calls[0].resolve({ status: 'idle', error: null, final: null,
    lastMessage: JSON.stringify({
      summary: 'Validate paths before shell dispatch.',
      rootCause: 'The wrapper dispatches an unresolved working directory.', confidence: 0.91,
      recommendation: 'ready-for-review',
      changes: [{ file: 'plugin/server/tool-runner.ts', symbols: ['dispatchTool'],
        intent: 'Validate cwd before dispatch.',
        proposedDiff: '--- a/plugin/server/tool-runner.ts\n+++ b/plugin/server/tool-runner.ts\n+assertValidCwd(cwd);' }],
      tests: ['Reject a missing cwd before spawning.'], risks: ['May reject a previously tolerated relative path.'],
      limitations: ['Telemetry does not contain raw arguments.'],
    }),
  }));
  text = JSON.stringify(rig.renderer.toJSON());
  assert.match(text, /Repository change preview/);
  assert.match(text, /plugin\/server\/tool-runner\.ts/);
  assert.match(text, /dispatchTool/);
  assert.match(text, /assertValidCwd/);
  assert.match(text, /Review only\. This preview cannot approve, edit or apply repository files/);
  assert.match(text, /investigator-a/);
  await act(async () => card.props.improvement.update(candidate.id, candidate.updatedAt, 'approve'));
  text = JSON.stringify(rig.renderer.toJSON());
  assert.match(text, /Mark verified/);
  assert.doesNotMatch(text, /Approve runtime guidance/);
});

test('Runtime details keeps secondary evidence collapsed and formats operation times', async t => {
  const operation = { operationId: '11111111-1111-4111-8111-111111111111', kind: 'activate',
    phase: 'terminal', outcome: 'succeeded', startedAt: '2026-11-25T15:26:15.154Z',
    updatedAt: '2026-11-25T15:26:16.154Z', completedAt: '2026-11-25T15:26:17.154Z' };
  const verifiedAt = '2026-11-25T15:26:18.154Z';
  const rig = await managerRig(t, {}, {}, true);
  await act(async () => rig.reads.calls[0].resolve(runtime({ verifiedAt, operation, communicationLanguage: 'Vietnamese',
    families: [{ family: 'codex', availability: 'available', binaryPath: '/usr/bin/codex', observedVersion: '0.17.4' }] })));
  const card = rig.renderer.root.findAll(node => node.type.name === 'Card' && node.props.title === 'Runtime details')[0];
  const copy = () => card.findAll(node => node.type === 'Text').flatMap(node => node.children);
  assert.ok(copy().includes('Last verified'));
  assert.ok(copy().includes(rig.mod.formatTimestamp(verifiedAt)));
  assert.ok(copy().includes('1 of 1 available'));
  assert.ok(copy().includes('activate · succeeded'));
  assert.ok(copy().includes('Show'));
  assert.ok(!copy().includes('Vietnamese'));
  const details = card.findAll(node => node.type.name === 'Collapse')[0];
  assert.equal(details.props.appearance, 'inline');
  await act(async () => details.props.onToggle(true));
  assert.ok(copy().includes('Vietnamese'));
  assert.ok(copy().includes(rig.mod.formatTimestamp(operation.startedAt)));
  assert.ok(!copy().includes(operation.startedAt));
  assert.ok(copy().includes('Hide'));
});

test('Maintenance prefills the exact recovery subject when Restore before is selected', async t => {
  const recoveryId = 'be7ade94-ed29-43d1-aa94-c850cc7ad50a';
  const rig = await managerRig(t, { params: { section: 'maintenance' } }, {}, true);
  await act(async () => rig.reads.calls[0].resolve(runtime({
    state: 'RECOVERY_REQUIRED',
    recoveryOperationId: recoveryId,
    // A later inspect can be the displayed operation; it is not the recovery subject.
    operation: {
      operationId: 'bdab3655-3607-45fa-bff5-355003935de6',
      kind: 'reconcile', phase: 'terminal', outcome: 'succeeded',
      startedAt: '2026-11-24T08:50:00.000Z', updatedAt: '2026-11-24T08:50:01.000Z',
      completedAt: '2026-11-24T08:50:01.000Z',
    },
  })));
  const pressText = async label => {
    let node = rig.renderer.root.findAll(candidate => candidate.type === 'Text'
      && candidate.children.includes(label))[0];
    while (node && typeof node.props.onPress !== 'function') node = node.parent;
    await act(async () => node.props.onPress());
  };
  const pressDisclosure = async label => {
    const node = rig.renderer.root.findAll(candidate => candidate.props.accessibilityRole === 'button'
      && typeof candidate.props.accessibilityState?.expanded === 'boolean'
      && candidate.findAll(child => child.type === 'Text' && child.children.includes(label)).length > 0)[0];
    await act(async () => node.props.onPress());
  };
  await pressText('Exclusive configuration window');
  await pressText('Daemon home confirmed');
  await pressDisclosure('Advanced');
  await pressDisclosure('Maintenance');
  const action = rig.renderer.root.findAll(node => node.props.accessibilityRole === 'button'
    && typeof node.props.onPress === 'function'
    && node.findAll(child => child.type === 'Text' && child.children.includes('Restore before')).length > 0)[0];
  await act(async () => action.props.onPress());
  const field = rig.renderer.root.findAll(node => node.type === 'TextInput'
    && node.props.accessibilityLabel === 'Interrupted operation ID')[0];
  assert.equal(field.props.value, recoveryId);
  assert.match(JSON.stringify(rig.renderer.toJSON()), new RegExp(recoveryId));
});

test('refreshing OmniRoute models republishes every profile catalog immediately', async t => {
  let models = [];
  const rig = await managerRig(t, { params: { section: 'omniroute' } }, {
    'get-role-routing': async () => ({ routing: {
      schemaVersion: 1,
      supervisor: { family: 'omniroute' },
      lead: { family: 'omniroute' },
    } }),
    'get-omniroute': async () => ({ schemaVersion: 1, omniRoute: {
      configured: true, baseUrl: 'http://localhost:20128/v1', models: [],
      hasKey: true, keyPermissionsOk: true, sha256: A, error: null,
    } }),
    'refresh-omniroute-models': async () => {
      models = [{ id: 'route/model', label: 'Route model' }];
      return { schemaVersion: 1, omniRoute: {
        configured: true, baseUrl: 'http://localhost:20128/v1', models,
        hasKey: true, keyPermissionsOk: true, sha256: B, error: null,
      }, latencyMs: 7 };
    },
    catalog: async input => ({ schemaVersion: 1, models: input.family === 'omniroute' ? models : [],
      modes: [], features: [], error: null }),
  }, true);
  await act(async () => rig.reads.calls[0].resolve(runtime()));
  const before = rig.calls.length;
  const omni = () => rig.renderer.root.findAll(node => node.type.name === 'OmniRouteCard')[0].props.omni;
  await act(async () => omni().refresh());
  const refreshedRoles = rig.calls.slice(before)
    .filter(call => call.name === 'catalog' && call.input.family === 'omniroute')
    .map(call => call.input.role).sort();
  assert.deepEqual(refreshedRoles, ['lead', 'peer', 'supervisor']);
  const catalogs = rig.renderer.root.findAll(node => node.type.name === 'RoutingCard')[0].props.catalogs;
  assert.deepEqual(catalogs['omniroute|supervisor'].models, models);
  assert.deepEqual(catalogs['omniroute|lead'].models, models);
  assert.match(omni().result, /Loaded 1 models/);
});

test('stored OmniRoute key stays visibly inactive until the default endpoint is saved', async t => {
  const rig = await managerRig(t, { params: { section: 'omniroute' } }, {
    'get-omniroute': async () => ({ schemaVersion: 1, omniRoute: {
      configured: false, baseUrl: 'http://localhost:20128/v1', models: [],
      hasKey: true, keyPermissionsOk: true, sha256: null, error: null,
    } }),
  }, true);
  await act(async () => rig.reads.calls[0].resolve(runtime()));

  const card = rig.renderer.root.findAll(node => node.type.name === 'OmniRouteCard')[0];
  const copy = card.findAll(node => node.type === 'Text').flatMap(node => node.children).join(' ');
  assert.match(copy, /Stored · not active/);
  assert.match(copy, /sessions will not use it until you save the endpoint below/);
  assert.match(copy, /Waiting for setup/);
  const save = card.findAll(node => node.props.label === 'Save endpoint')[0];
  assert.equal(save.props.disabled, false);
});

test('Custom settings read failure stays explicit and Retry issues a fresh read', async t => {
  const omniReads = deferredRpc();
  const rig = await managerRig(t, { params: { section: 'omniroute' } }, {
    'get-omniroute': input => omniReads.rpc(input),
  }, true);
  await act(async () => rig.reads.calls[0].resolve(runtime()));
  await act(async () => omniReads.calls[0].reject(new Error('custom settings unavailable')));

  const card = rig.renderer.root.findAll(node => node.type.name === 'OmniRouteCard')[0];
  const copy = () => card.findAll(node => node.type === 'Text').flatMap(node => node.children).join(' ');
  assert.match(copy(), /Custom settings unavailable/);
  const retry = card.findAll(node => node.props.label === 'Retry Custom settings')[0];
  await act(async () => retry.props.onPress());
  assert.equal(omniReads.calls.length, 2);

  await act(async () => omniReads.calls[1].resolve({ schemaVersion: 1, omniRoute: {
    configured: false, baseUrl: 'http://localhost:20128/v1', models: [],
    hasKey: false, keyPermissionsOk: null, sha256: null, error: null,
  } }));
  assert.match(copy(), /Complete the connection/);
});

test('every provider family keeps the catalog model picker when discovery returns no models', async t => {
  const rig = await managerRig(t, { params: { section: 'profiles' }, layout: { compact: false, platform: 'web' } }, {
    catalog: async () => ({ schemaVersion: 1, models: [], modes: [], features: [], error: null }),
  }, true);
  await act(async () => rig.reads.calls[0].resolve(runtime()));

  const card = () => rig.renderer.root.findAll(node => node.type.name === 'RoutingCard')[0];
  for (const family of FAMILY_IDS) {
    await act(async () => {
      rig.routing().setFamily('supervisor')(family);
      await new Promise(resolve => setTimeout(resolve, 0));
    });
    const modelPickers = card().findAll(node => node.type.name === 'OptionPicker' && node.props.label === 'Model');
    assert.equal(modelPickers.length, 2, `${family} should use the same model picker for both roles`);
    assert.deepEqual(modelPickers[0].props.options, [], `${family} keeps manual entry inside an empty catalog picker`);
  }
});

test('wide Manager uses a compact navigation rail, host context and a header for every section', async t => {
  const rig = await managerRig(t, { layout: { compact: false, platform: 'web' } }, {}, true);
  await act(async () => rig.reads.calls[0].resolve(runtime()));
  const rail = rig.renderer.root.findByProps({ accessibilityLabel: 'Manager sections' });
  assert.equal(rail.props.style.width, 168);
  assert.equal(rail.findAll(node => node.type === 'Text'
    && ['Workspace', 'Providers', 'Automation', 'Preferences', 'System'].some(group => node.children.includes(group))).length, 0);
  const context = rig.renderer.root.findAll(node => node.type.name === 'ContextBar')[0];
  assert.equal(context.props.host, 'Fixture host');
  assert.equal(context.props.home, '/a');
  const headers = rig.renderer.root.findAll(node => node.type.name === 'PageHeader');
  assert.deepEqual(headers.map(node => node.props.title),
    ['Overview', 'Worktrees', 'Profiles', 'Peer pool', 'Custom', 'Language', 'Routing / Jev', 'Supervision', 'Maintenance']);
  assert.deepEqual(rig.renderer.root.findAll(node => node.type === 'Pressable'
    && typeof node.props.accessibilityLabel === 'string'
    && /^Open (Profiles|Peer pool|Routing \/ Jev):/.test(node.props.accessibilityLabel)).map(node => node.props.accessibilityLabel), [
    'Open Profiles: Inspect saved and applied settings',
    'Open Peer pool: No saved pool',
    'Open Routing / Jev: Awaiting settings read',
  ]);
  assert.equal(rig.renderer.root.findAll(node => node.props.title === 'Inspect selected host').length, 0);
});

for (const family of FAMILY_IDS) {
  test(`fresh install prefills sole available ${family} profiles and catalogs without activation`, async t => {
    const rig = await managerRig(t);
    await act(async () => rig.reads.calls[0].resolve(runtime({
      state: 'INACTIVE', binding: null,
      families: FAMILY_IDS.map(id => ({
        family: id, availability: id === family ? 'available' : 'unavailable',
        binaryPath: id === family ? `/bin/${id}` : null,
        observedVersion: id === family ? '1.0' : null,
      })),
    })));
    assert.equal(rig.routing().form.supervisor.family, family);
    assert.equal(rig.routing().form.lead.family, family);
    for (const role of ['supervisor', 'lead']) {
      assert.ok(rig.calls.some(call => call.name === 'catalog' && call.input.family === family && call.input.role === role));
    }
    assert.ok(!rig.calls.some(call => ['activate', 'set-role-routing'].includes(call.name)));
    assert.match(JSON.stringify(rig.renderer.toJSON()), /no Maintenance step is needed/);
  });
}

test('Profiles family changes clear foreign settings and Save sends only the displayed bundle', async t => {
  const saves = deferredRpc();
  const choice = { family: 'codex', model: 'codex-model', modeId: 'full-access',
    thinkingOptionId: 'high', featureValues: { auto_accept: true } };
  const rig = await managerRig(t, { params: { section: 'profiles' }, layout: { compact: false, platform: 'web' } }, {
    'get-role-routing': async () => ({ routing: { schemaVersion: 1, supervisor: choice, lead: choice } }),
    'set-role-routing': input => saves.rpc(input),
    catalog: async input => ({ schemaVersion: 1,
      models: input.family === 'pi'
        ? [{ id: 'pi-model', label: 'Pi model', thinkingOptions: [] }]
        : [{ id: 'codex-model', label: 'Codex model', thinkingOptions: [{ id: 'high', label: 'High' }] }],
      modes: input.family === 'pi' ? [] : [{ id: 'full-access', label: 'Full access' }],
      features: [], error: null }),
  }, true);
  await act(async () => rig.reads.calls[0].resolve(runtime({ embeddedCandidateSha256: A })));
  assert.equal(control(rig, 'Save profiles').props.disabled, true, 'unchanged saved choices need no write');
  const card = () => rig.renderer.root.findAll(node => node.type.name === 'RoutingCard')[0];
  for (const advanced of card().findAll(node => node.type.name === 'Collapse' && node.props.title === 'Advanced settings')) {
    await act(async () => advanced.props.onToggle(true));
  }
  const family = card().findAll(node => node.type.name === 'ChipSelect'
    && node.props.options.some(option => option.value === 'pi'))[0];
  await act(async () => family.props.onChange('pi'));
  assert.deepEqual(rig.routing().form.supervisor, {
    family: 'pi', model: '', modeId: '', thinkingOptionId: '', features: '', feature: {},
  });
  const model = card().findAll(node => node.type.name === 'OptionPicker' && node.props.label === 'Model')[0];
  await act(async () => model.props.onChange('pi-model'));
  assert.equal(card().findAll(node => node.type.name === 'ChipSelect'
    && node.props.options.some(option => option.value === 'high')).length, 1,
  'only the unchanged Lead retains a thinking picker');
  assert.equal(control(rig, 'Save profiles').props.disabled, false);
  await act(async () => control(rig, 'Save profiles').props.onPress());
  await acknowledge(rig);
  await act(async () => control(rig, 'Save and apply').props.onPress());
  assert.equal(saves.calls.length, 1);
  assert.deepEqual(saves.calls[0].input.routing.supervisor, { family: 'pi', model: 'pi-model' });
  assert.deepEqual(saves.calls[0].input.routing.lead, choice);
});

test('unbound Profiles allow drafts but keep Save disabled and disclose activation', async t => {
  const rig = await managerRig(t, { params: { section: 'profiles' } }, {}, true);
  await act(async () => rig.reads.calls[0].resolve(runtime({ binding: null })));
  await act(async () => rig.routing().setField('supervisor', 'model')('draft-model'));
  assert.equal(rig.routing().form.supervisor.model, 'draft-model');
  assert.equal(control(rig, 'Save profiles').props.disabled, true);
  assert.match(JSON.stringify(rig.renderer.toJSON()), /Activate first/);
  assert.equal(modal(rig), undefined);
  assert.equal(rig.calls.filter(call => /^(set-|activate)/.test(call.name)).length, 0);
});

test('Save profiles confirms on demand, saves then applies once with pinned authority and pending protection', async t => {
  const saves = deferredRpc(), starts = deferredRpc();
  const rig = await managerRig(t, { params: { section: 'profiles' } }, {
    'get-role-routing': async () => ({ routing: { schemaVersion: 1, supervisor: { family: 'codex', model: 'old' }, lead: { family: 'codex' } } }),
    'set-role-routing': input => saves.rpc(input), activate: input => starts.rpc(input),
  }, true);
  await act(async () => rig.reads.calls[0].resolve(runtime({ embeddedCandidateSha256: A })));
  assert.equal(modal(rig), undefined, 'opening Profiles never asks or mutates');
  assert.equal(rig.renderer.root.findAll(node => node.props.title === 'Apply saved configuration').length, 0);
  await act(async () => rig.routing().setField('supervisor', 'model')('new-model'));
  await act(async () => control(rig, 'Save profiles').props.onPress());
  assert.ok(modal(rig));
  assert.equal(saves.calls.length, 0);
  assert.equal(control(rig, 'Save and apply').props.disabled, true);
  await act(async () => control(rig, 'Cancel').props.onPress());
  assert.equal(modal(rig), undefined);
  assert.equal(saves.calls.length, 0);
  await act(async () => control(rig, 'Save profiles').props.onPress());
  await acknowledge(rig);
  await act(async () => control(rig, 'Save and apply').props.onPress());
  assert.equal(modal(rig), undefined);
  assert.equal(saves.calls.length, 1);
  assert.equal(starts.calls.length, 0, 'Apply waits for save success and fresh status');
  assert.ok(control(rig, 'Saving…').props.disabled);
  await act(async () => saves.calls[0].resolve({ routing: saves.calls[0].input.routing }));
  assert.equal(rig.reads.calls.length, 2);
  assert.equal(starts.calls.length, 0);
  await act(async () => rig.reads.calls[1].resolve(runtime({ embeddedCandidateSha256: A })));
  assert.equal(starts.calls.length, 1);
  assert.equal(starts.calls[0].input.candidateSha256, A);
  assert.deepEqual(starts.calls[0].input.target, { hostId: 'host-a', daemonHome: '/a' });
  assert.deepEqual(starts.calls[0].input.authority, { exclusiveAdministrativeWindow: true, verifiedHostHomeMapping: true });
  assert.equal('profiles' in starts.calls[0].input, false);
  const operation = { operationId: starts.calls[0].input.operationId, kind: 'activate', phase: 'verify', outcome: 'pending',
    startedAt: '2026-10-11T06:35:00Z', updatedAt: '2026-10-11T06:35:00Z', completedAt: null };
  await act(async () => starts.calls[0].resolve({ schemaVersion: 1, accepted: true, state: 'ACTIVATING', operation, conflicts: [], pollAfterMs: 5000 }));
  assert.equal(rig.reads.calls.at(-1).input.operationId, operation.operationId);
  assert.ok(control(rig, 'Applying…').props.disabled);
  const card = rig.renderer.root.findAll(node => node.type.name === 'RoutingCard')[0];
  await act(async () => card.props.onSave());
  assert.equal(saves.calls.length, 1, 'pending direct callback cannot save/apply twice');
  assert.equal(starts.calls.length, 1);
  assert.ok(JSON.stringify(rig.renderer.toJSON()).includes(operation.operationId));
});

for (const failure of ['save-error', 'target-switch', 'candidate-change', 'status-error']) {
  test(`Save then Apply stops safely on ${failure}`, async t => {
    const saves = deferredRpc(), starts = deferredRpc();
    const rig = await managerRig(t, { params: { section: 'profiles' } }, {
      'set-role-routing': input => saves.rpc(input), activate: input => starts.rpc(input),
    }, true);
    await act(async () => rig.reads.calls[0].resolve(runtime()));
    await act(async () => rig.routing().setField('supervisor', 'model')('new-model'));
    await act(async () => control(rig, 'Save profiles').props.onPress());
    assert.match(JSON.stringify(rig.renderer.toJSON()), /Applying also updates the bound runtime/);
    await acknowledge(rig);
    await act(async () => control(rig, 'Save and apply').props.onPress());
    if (failure === 'save-error') await act(async () => saves.calls[0].reject(new Error('save refused')));
    else if (failure === 'target-switch') {
      await rig.update({ host: { id: 'host-b', label: 'Other host' } });
      await act(async () => saves.calls[0].resolve({ routing: saves.calls[0].input.routing }));
      assert.equal(modal(rig), undefined);
      await act(async () => rig.reads.calls[1].resolve(runtime({ target: { hostId: 'host-b', daemonHome: '/a' } })));
      assert.equal(rig.routing().saved, false);
    } else {
      await act(async () => saves.calls[0].resolve({ routing: saves.calls[0].input.routing }));
      if (failure === 'candidate-change') await act(async () => rig.reads.calls[1].resolve(runtime({ embeddedCandidateSha256: A })));
      else await act(async () => rig.reads.calls[1].reject(new Error('status failed')));
      assert.equal(rig.routing().saved, true, 'save remains truthful when Apply cannot run');
      assert.match(JSON.stringify(rig.renderer.toJSON()), /Profiles were saved, but applying/);
    }
    assert.equal(starts.calls.length, 0);
  });
}

test('normal sections stay free of runtime setup and never save or bind on navigation', async t => {
  const rig = await managerRig(t, {}, {}, true);
  await act(async () => rig.reads.calls[0].resolve(runtime()));
  const setup = () => rig.renderer.root.findByProps({ accessibilityLabel: 'Runtime setup' });
  for (const section of ['overview', 'profiles', 'pool', 'language', 'jev', 'supervision']) {
    await act(async () => rig.renderer.root.findByType('SettingsSelect').props.onValueChange(section));
    assert.equal(visible(setup()), false);
    assert.equal(modal(rig), undefined);
  }
  await act(async () => rig.renderer.root.findByType('SettingsSelect').props.onValueChange('maintenance'));
  assert.equal(visible(setup()), true);
  assert.equal(rig.calls.filter(call => /^(set-|activate)/.test(call.name)).length, 0);
});

test('a rejected chained Apply preserves saved Profiles and does not retry activation automatically', async t => {
  const starts = deferredRpc();
  const rig = await managerRig(t, { params: { section: 'profiles' } }, {
    'set-role-routing': async input => ({ routing: input.routing }), activate: input => starts.rpc(input),
  }, true);
  await act(async () => rig.reads.calls[0].resolve(runtime({ embeddedCandidateSha256: A })));
  await act(async () => rig.routing().setField('supervisor', 'model')('new-model'));
  await act(async () => control(rig, 'Save profiles').props.onPress());
  await acknowledge(rig);
  await act(async () => control(rig, 'Save and apply').props.onPress());
  await act(async () => rig.reads.calls[1].resolve(runtime({ embeddedCandidateSha256: A })));
  assert.equal(starts.calls.length, 1);
  await act(async () => starts.calls[0].resolve({ schemaVersion: 1, accepted: false, state: 'ACTIVE',
    operation: null, conflicts: [{ code: 'CONFIG_DRIFT', message: 'apply rejected' }], pollAfterMs: 0 }));
  assert.equal(rig.routing().saved, true);
  assert.match(JSON.stringify(rig.renderer.toJSON()), /apply rejected/);
  await act(async () => rig.reads.calls[2].resolve(runtime({ embeddedCandidateSha256: A })));
  assert.equal(starts.calls.length, 1);
  assert.equal(rig.calls.filter(call => call.name === 'set-role-routing').length, 1);
});

test('accepted pending activation keeps its ID through uncertain polls and rejects another submission', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const starts = deferredRpc();
  const rig = await managerRig(t, {}, { activate: input => starts.rpc(input) }, true);
  const button = () => rig.renderer.root.findAll(node => node.props.label === 'Update SLP runtime' && typeof node.props.onPress === 'function')[0];
  await act(async () => rig.reads.calls[0].resolve(runtime()));
  for (const title of ['Exclusive configuration window', 'Daemon home confirmed']) {
    await act(async () => rig.renderer.root.findAll(node => node.props.title === title && typeof node.props.onToggle === 'function')[0].props.onToggle(true));
  }
  await act(async () => button().props.onPress());
  const id = starts.calls[0].input.operationId;
  const operation = { operationId: id, kind: 'activate', phase: 'verify', outcome: 'pending',
    startedAt: '2026-10-11T06:15:00Z', updatedAt: '2026-10-11T06:15:00Z', completedAt: null };
  await act(async () => starts.calls[0].resolve({ schemaVersion: 1, accepted: true, state: 'ACTIVATING', operation, conflicts: [], pollAfterMs: 10 }));
  assert.equal(rig.reads.calls[1].input.operationId, id);
  await act(async () => rig.reads.calls[1].resolve(runtime({ operation })));
  assert.equal(button().props.disabled, true);
  await act(async () => button().props.onPress());
  assert.equal(starts.calls.length, 1, 'handler refuses even a direct repeated callback');
  await act(async () => t.mock.timers.tick(10));
  assert.equal(rig.reads.calls[2].input.operationId, id);
  await act(async () => rig.reads.calls[2].resolve(runtime({ operation: null })));
  assert.equal(button().props.disabled, true, 'missing operation is uncertain, not completion');
  assert.ok(JSON.stringify(rig.renderer.toJSON()).includes(id));
  await act(async () => t.mock.timers.tick(5000));
  const poll = rig.reads.calls.at(-1);
  assert.equal(poll.input.operationId, id);
  await act(async () => poll.resolve(runtime({ operation: { ...operation, outcome: 'succeeded', completedAt: '2026-10-11T06:15:01Z' } })));
  assert.equal(button().props.disabled, false, 'only the tracked terminal result releases the guard');
});

test('Jev Overview distinguishes retained draft from saved state until explicit Apply succeeds', async t => {
  const savedView = { configured: true, enabled: false, capabilities: { routing: false, supervision: false },
    provider: { kind: 'openrouter', model: 'typesafe/jev-1.13', baseUrl: 'https://openrouter.ai' },
    hasKey: false, keyPermissionsOk: null, sha256: A, error: null };
  const writes = deferredRpc();
  const rig = await managerRig(t, {}, {
    'get-jev': async () => ({ jev: savedView }),
    'set-jev': input => writes.rpc(input),
  });
  await act(async () => rig.reads.calls[0].resolve(runtime()));
  const select = section => act(async () => rig.renderer.root.findByType('SettingsSelect').props.onValueChange(section));
  const card = () => rig.renderer.root.findAll(node => node.type.name === 'JevCard')[0];
  const summary = () => rig.renderer.root.findAll(node => typeof node.props.accessibilityLabel === 'string'
    && node.props.accessibilityLabel.startsWith('Open Routing / Jev: '))[0].props.accessibilityLabel
    .replace('Open Routing / Jev: ', '');
  assert.equal(summary(), 'Disabled');
  await select('jev');
  await act(async () => card().findAll(node => node.props.title === 'Enable Jev' && typeof node.props.onToggle === 'function')[0].props.onToggle(true));
  await select('overview');
  assert.equal(summary(), 'Unsaved settings · Saved state: Disabled');
  assert.equal(card().props.jev.enabledOn, true);
  assert.equal(card().props.jev.view.enabled, false);
  assert.equal(rig.calls.filter(call => /^(set-|activate|reconcile|deactivate|test-)/.test(call.name)).length, 0);
  await select('jev');
  assert.equal(card().props.jev.enabledOn, true);
  await act(async () => card().findAll(node => node.props.label === 'Apply Jev settings' && typeof node.props.onPress === 'function')[0].props.onPress());
  assert.equal(writes.calls.length, 1);
  assert.equal(writes.calls[0].input.expectedSha256, A);
  assert.equal(writes.calls[0].input.jev.enabled, true);
  await select('overview');
  assert.equal(summary(), 'Unsaved settings · Saved state: Disabled', 'pending save does not claim success');
  await act(async () => writes.calls[0].resolve({ jev: { ...savedView, enabled: true, sha256: B } }));
  assert.equal(summary(), 'Saved settings · Enabled; inspect capabilities');
  assert.equal(card().props.jev.dirty, false);
  assert.equal(card().props.jev.saved, true);
  assert.equal(rig.calls.filter(call => /^(set-|activate|reconcile|deactivate|test-)/.test(call.name)).length, 1);
});

test('screen params follow direct links, back and reload; compact selector writes only normalized section params and retains draft', async t => {
  const opened = [];
  const rig = await managerRig(t, { params: { section: 'supervision' }, onSectionChange: section => opened.push(section) });
  await act(async () => rig.reads.calls[0].resolve(runtime()));
  const selector = () => rig.renderer.root.findByType('SettingsSelect');
  assert.equal(selector().props.value, 'supervision');
  await act(async () => rig.routing().setField('supervisor', 'model')('local-draft'));
  await act(async () => selector().props.onValueChange('profiles'));
  assert.deepEqual(opened, ['profiles']);
  await rig.update({ params: { section: 'profiles' } });
  assert.equal(selector().props.value, 'profiles');
  await rig.update({ params: { section: 'supervision' } });
  assert.equal(rig.routing().form.supervisor.model, 'local-draft');
  await rig.update({ params: { section: 'unknown', daemonHome: '/never-forwarded', authority: 'never-forwarded' } });
  assert.equal(selector().props.value, 'overview');
  assert.match(JSON.stringify(rig.renderer.toJSON()), /Unknown section/);
  assert.ok(rig.calls.every(call => !JSON.stringify(call.input).includes('never-forwarded')));
  assert.equal(rig.calls.filter(call => call.name === 'status').length, 1, 'section changes do not refetch or auto-save');
});

test('home A→B→A rejects old status/error, clears target drafts and acknowledgments, and newest refresh wins', async t => {
  const rig = await managerRig(t);
  const field = () => rig.renderer.root.findAll(node => node.props.label === 'Daemon home' && typeof node.props.onChangeText === 'function')[0];
  await act(async () => rig.renderer.root.findAll(node => node.props.title === 'Advanced' && node.props.subtitle === 'Executable overrides and recovery options')[0].props.onToggle(true));
  await act(async () => field().props.onChangeText('/b'));
  await act(async () => field().props.onChangeText('/a'));
  assert.equal(rig.reads.calls.length, 3);
  await act(async () => {
    rig.reads.calls[0].resolve(runtime({ communicationLanguage: 'old-a' }));
    rig.reads.calls[1].reject(new Error('old-b-error'));
  });
  assert.doesNotMatch(JSON.stringify(rig.renderer.toJSON()), /old-a|old-b-error/);
  await act(async () => rig.reads.calls[2].resolve(runtime()));
  await act(async () => rig.routing().setField('supervisor', 'model')('draft-for-a'));
  await act(async () => rig.renderer.root.findByProps({ title: 'Daemon home confirmed' }).props.onToggle(true));
  await act(async () => field().props.onChangeText('/b'));
  await act(async () => rig.reads.calls[3].resolve(runtime({ target: { hostId: 'host-a', daemonHome: '/b' } })));
  assert.notEqual(rig.routing().form.supervisor.model, 'draft-for-a');
  assert.equal(rig.renderer.root.findByProps({ title: 'Daemon home confirmed' }).props.checked, false);
  const refresh = () => rig.renderer.root.findAll(node => node.type.name === 'ContextBar')[0].props.onAction();
  await act(async () => { refresh(); refresh(); });
  await act(async () => rig.reads.calls[5].resolve(runtime({ communicationLanguage: 'newest-refresh' })));
  await act(async () => rig.reads.calls[4].resolve(runtime({ communicationLanguage: 'older-refresh' })));
  assert.equal(rig.renderer.root.findAll(node => node.type.name === 'OverviewDashboard')[0].props.status.communicationLanguage, 'newest-refresh');
});

test('host A→B→A mounts fresh Manager lifetimes without carrying a home, draft or late status', async t => {
  const rig = await managerRig(t);
  await rig.update({ host: { id: 'host-b', label: 'Host B' } });
  await rig.update({ host: { id: 'host-a', label: 'Host A returned' } });
  assert.deepEqual(rig.reads.calls.map(call => call.input.target.hostId), ['host-a', 'host-b', 'host-a']);
  await act(async () => rig.reads.calls[0].resolve(runtime({ communicationLanguage: 'obsolete-host-a' })));
  await act(async () => rig.reads.calls[1].reject(new Error('obsolete-host-b')));
  assert.doesNotMatch(JSON.stringify(rig.renderer.toJSON()), /obsolete-host-a|obsolete-host-b/);
  await act(async () => rig.reads.calls[2].resolve(runtime({ communicationLanguage: 'current-host-a' })));
  assert.equal(rig.renderer.root.findAll(node => node.type.name === 'OverviewDashboard')[0].props.status.communicationLanguage, 'current-host-a');
});

test('all manager sections and binding retain completed reads on reopen while fresh RPCs are pending', async t => {
  const mod = await loadHooks(t); mod.primitiveState.tree = true;
  const deferred = deferredRpc(), mutations = []; let pending = false, renderer;
  const metadata = { schemaVersion: 1, models: [{ id: 'fixture-model', label: 'Fixture model', thinkingOptions: [{ id: 'high', label: 'high' }] }],
    modes: [{ id: 'full-access', label: 'Full access' }], features: [{ id: 'flag', label: 'Feature flag', type: 'toggle', value: false }], error: null };
  const reads = {
    'local-target': { daemonHome: '/a' }, status: runtime({ embeddedCandidateSha256: A, communicationLanguage: 'Vietnamese' }),
    'get-role-routing': { routing: { schemaVersion: 1, supervisor: { family: 'codex', model: 'fixture-model', modeId: 'full-access', thinkingOptionId: 'high' }, lead: { family: 'codex', model: 'fixture-model' } } },
    'get-peer-pool': { pool: { version: 1, policy: 'Remember this pool', options: [], quotaFallback: { enabled: false, optionId: null } }, sha256: A, error: null, legacy: null, legacyError: null },
    'get-jev': { jev: { configured: true, enabled: true, capabilities: { routing: false, supervision: false }, provider: { kind: 'openrouter', model: 'saved-model', baseUrl: 'https://example.invalid' }, sha256: A, error: null } },
    'get-omniroute': { schemaVersion: 1, omniRoute: { configured: true, baseUrl: 'https://omniroute.ai/v1', models: [{ id: 'route/model', label: 'Route model' }], hasKey: true, keyPermissionsOk: true, sha256: A, error: null } },
    'get-decision-observations': { schemaVersion: 1, processStartedAt: '2026-09-18T00:00:00Z', sources: [], observations: [] },
    'get-supervision': { schemaVersion: 2, config: null, sha256: A, observations: [], gates: {}, unverified: [], migration: null, diagnostics: { droppedEvents: 0, reasons: [] }, error: null }, catalog: metadata,
    'get-tool-failure-telemetry': emptyToolTelemetry,
    'get-tool-failure-improvement': emptyToolImprovement,
  };
  mod.paseoState.current = { agents: { list: async () => ({ entries: [] }) }, rpc: (contract, input) => {
    if (!(contract.name in reads)) { mutations.push(contract.name); throw Error('Unexpected mutation'); }
    return pending ? deferred.rpc({ name: contract.name, input }) : Promise.resolve(reads[contract.name]);
  } };
  const props = { host: { id: 'host-a', label: 'Fixture' }, layout: { compact: true, platform: 'web' }, theme: { colors }, params: { section: 'profiles' } };
  t.after(async () => { await act(async () => renderer?.unmount()); });
  await act(async () => { renderer = TestRenderer.create(React.createElement(mod.ManagerSurface, props)); });
  const card = name => renderer.root.findAll(node => node.type.name === name)[0];
  assert.equal(card('RoutingCard').props.routing.form.supervisor.model, 'fixture-model');
  await act(async () => renderer.unmount()); pending = true;
  await act(async () => { renderer = TestRenderer.create(React.createElement(mod.ManagerSurface, props)); });
  assert.ok(JSON.stringify(renderer.toJSON()).includes(A), 'binding pin remains visible before status/local-target reads');
  assert.equal(card('RoutingCard').props.routing.form.supervisor.model, 'fixture-model');
  assert.equal(card('RoutingCard').props.routing.fresh, false);
  assert.equal(card('PeerPoolCard').props.pool.poolForm.policy, 'Remember this pool');
  assert.equal(card('PeerPoolCard').props.pool.poolLocked, true);
  assert.equal(card('JevCard').props.jev.model, 'saved-model');
  assert.equal(card('JevCard').props.jev.fresh, false);
  assert.equal(card('SupervisionCard').props.supervision.data.sha256, A);
  assert.equal(card('SupervisionCard').props.supervision.fresh, false);
  assert.ok(renderer.root.findAll(node => node.type.name === 'LanguageCard')[0].props.disabled);
  const fields = card('RoutingCard').findAll(node => node.type.name === 'Field' && ['Mode', 'Feature values (JSON)', 'Thinking option'].includes(node.props.label));
  assert.equal(fields.length, 0, 'cached option controls remain; no transient raw editors');
  assert.ok(JSON.stringify(renderer.toJSON()).includes('Refreshing provider options'));
  const headerReadStatus = () => renderer.root.findAll(node => node.type === 'View' && node.props.accessibilityLiveRegion === 'polite'
    && typeof node.props.accessibilityLabel === 'string' && node.props.accessibilityLabel.includes(' on Fixture'))[0];
  assert.equal(headerReadStatus().props.accessibilityLabel, 'Updating saved view on Fixture');
  assert.equal(headerReadStatus().props.accessibilityHint, 'Writes wait for a fresh read.');
  const rootPrefix = renderer.toJSON().children.slice(0, 2).map(node => node.type);

  await act(async () => card('RoutingCard').props.onSave());
  assert.deepEqual(mutations, []);
  for (const section of ['overview', 'pool', 'jev', 'supervision', 'language', 'maintenance']) {
    await act(async () => renderer.update(React.createElement(mod.ManagerSurface, { ...props, params: { section } })));
    assert.ok(JSON.stringify(renderer.toJSON()).includes(A));
  }
  const local = deferred.calls.find(call => call.input.name === 'local-target');
  await act(async () => local.resolve(reads['local-target']));
  const statusCall = deferred.calls.find(call => call.input.name === 'status');
  await act(async () => statusCall.resolve(reads.status));
  assert.deepEqual(renderer.toJSON().children.slice(0, 2).map(node => node.type), rootPrefix, 'fresh completion must not remove an intervening layout row');
  assert.equal(headerReadStatus().props.accessibilityLabel, 'Runtime and work settings on Fixture');
  assert.equal(headerReadStatus().props.accessibilityHint, undefined);
  assert.equal(renderer.root.findAll(node => node.type.name === 'LanguageCard')[0].props.disabled, false, 'successful fresh status releases its write guard');
  await act(async () => renderer.root.findAll(node => node.type.name === 'ContextBar')[0].props.onAction());
  const failedRefresh = deferred.calls.filter(call => call.input.name === 'status').at(-1);
  await act(async () => failedRefresh.reject(new Error('runtime refresh unavailable')));
  assert.equal(headerReadStatus().props.accessibilityLabel, 'Runtime read unavailable on Fixture');
  assert.equal(renderer.root.findAll(node => node.type.name === 'LanguageCard')[0].props.disabled, true, 'refresh failure never grants writes from retained status');
  assert.ok(JSON.stringify(renderer.toJSON()).includes('runtime refresh unavailable'));
  assert.ok(JSON.stringify(renderer.toJSON()).includes(A), 'failed status refresh does not erase the displayed binding');
  assert.deepEqual(mutations, []);
});


test('cold Profiles keeps catalog-ready controls visible while only feature metadata is pending', async t => {
  const features = deferredRpc();
  const metadata = { schemaVersion: 1, models: [{ id: 'known-model', label: 'Known model', thinkingOptions: [{ id: 'high', label: 'high' }] }],
    modes: [{ id: 'full-access', label: 'Full access' }], features: [], error: null };
  const rig = await managerRig(t, { params: { section: 'profiles' }, layout: { compact: false, platform: 'web' } }, {
    'get-role-routing': async () => ({ routing: { schemaVersion: 1, supervisor: { family: 'codex', model: 'known-model', modeId: 'full-access', thinkingOptionId: 'high' }, lead: { family: 'codex', model: 'known-model' } } }),
    catalog: input => input.model ? features.rpc(input) : Promise.resolve(metadata),
  }, true);
  await act(async () => rig.reads.calls[0].resolve(runtime()));
  assert.equal(features.calls.length, 2);
  const card = rig.renderer.root.findAll(node => node.type.name === 'RoutingCard')[0];
  assert.equal(card.findAll(node => node.type.name === 'OptionPicker' && node.props.label === 'Model').length, 2,
    'Model choices already read must not be hidden behind slower feature metadata');
  assert.equal(card.findAll(node => node.type.name === 'Card').length, 0, 'role workbenches are not nested cards');
  assert.equal(card.findAll(node => node.type === 'View' && node.props.accessibilityLabel === 'Supervisor profile editor').length, 1);
  assert.equal(card.findAll(node => node.type === 'View' && node.props.accessibilityLabel === 'Lead profile editor').length, 1);
  const advanced = card.findAll(node => node.type.name === 'Collapse' && node.props.title === 'Advanced settings');
  assert.equal(advanced.length, 2);
  assert.equal(card.findAll(node => node.type.name === 'SwitchRow').length, 0, 'advanced controls start disclosed only on demand');
  for (const section of advanced) await act(async () => section.props.onToggle(true));
  assert.ok(card.findAll(node => node.type.name === 'ChipSelect').some(node => node.props.options.some(option => option.label === 'Full access')));
  assert.ok(card.findAll(node => node.type.name === 'ChipSelect').some(node => node.props.options.some(option => option.value === 'high')));
  assert.equal(card.findAll(node => node.type.name === 'Field' && node.props.label === 'Feature values (JSON)').length, 0);
  assert.equal(control(rig, 'Save profiles').props.disabled, true);
  const comparison = card.findByProps({ accessibilityLabel: 'Role profile comparison' });
  assert.equal(comparison.findAll(node => node.type === 'Text' && node.children.includes('Supervisor')).length, 1);
  assert.equal(comparison.findAll(node => node.type === 'Text' && node.children.includes('Lead')).length, 1);
  const workbench = card.findAll(node => node.type === 'View' && node.props.accessibilityLabel?.endsWith('profile editor'))[0];
  assert.equal(workbench.props.onLayout, undefined, 'layout does not depend on an async measurement pass');
  assert.ok(!JSON.stringify(rig.renderer.toJSON()).includes('Loading profile options'));
  await act(async () => { for (const call of features.calls) call.resolve({ ...metadata, features: [{ id: 'flag', label: 'Ready feature', type: 'toggle', value: false }] }); });
  assert.equal(card.findAll(node => node.type.name === 'SwitchRow' && node.props.title === 'Ready feature').length, 2);
});

test('compact Profiles switches one borderless role workbench without losing the other draft', async t => {
  const metadata = { schemaVersion: 1, models: [{ id: 'known-model', label: 'Known model', thinkingOptions: [] }], modes: [], features: [], error: null };
  const rig = await managerRig(t, { params: { section: 'profiles' } }, {
    'get-role-routing': async () => ({ routing: { schemaVersion: 1, supervisor: { family: 'codex', model: 'known-model' }, lead: { family: 'codex', model: 'known-model' } } }),
    catalog: async () => metadata,
  }, true);
  await act(async () => rig.reads.calls[0].resolve(runtime()));
  const card = rig.renderer.root.findAll(node => node.type.name === 'RoutingCard')[0];
  assert.equal(card.props.compact, true);
  assert.equal(card.findAll(node => node.type === 'View' && node.props.accessibilityLabel === 'Supervisor profile editor').length, 1);
  assert.equal(card.findAll(node => node.type === 'View' && node.props.accessibilityLabel === 'Lead profile editor').length, 0);
  assert.equal(card.findAll(node => node.type.name === 'OptionPicker' && node.props.label === 'Model').length, 1);
  assert.equal(card.findAll(node => node.type.name === 'Card').length, 0);
  assert.equal(card.findAll(node => node.type.name === 'Field' && node.props.label === 'Feature values (JSON)').length, 0);

  await act(async () => rig.routing().setField('supervisor', 'model')('supervisor-draft'));
  const switcher = card.findAll(node => node.type.name === 'ChipSelect'
    && node.props.options.map(option => option.label).join(',') === 'Supervisor,Lead')[0];
  await act(async () => switcher.props.onChange('lead'));
  assert.equal(card.findAll(node => node.type === 'View' && node.props.accessibilityLabel === 'Supervisor profile editor').length, 0);
  assert.equal(card.findAll(node => node.type === 'View' && node.props.accessibilityLabel === 'Lead profile editor').length, 1);
  assert.equal(rig.routing().form.supervisor.model, 'supervisor-draft');
});

test('Decision evidence combines categories, recent counts, honest Jev states and source gaps with working filters', async t => {
  const at = '2026-12-04T00:00:00.000Z';
  const row = { updatedAt: at, reason: null, receiptSha256: null, mode: null, optionId: null, thinkingOptionId: null, retention: 'daemon' };
  const rig = await managerRig(t, { params: { section: 'jev' } }, {
    'get-decision-observations': async () => ({ schemaVersion: 1, processStartedAt: at,
      sources: [{ kind: 'routing', status: 'available' }, { kind: 'workflow', status: 'available' },
        { kind: 'supervision', status: 'unavailable' }],
      observations: [
        { ...row, kind: 'routing', id: 'route-visible', state: 'selected', jev: 'consulted', retention: 'process' },
        { ...row, kind: 'workflow', id: 'approval-visible', state: 'escalated', jev: 'not-consulted', reason: 'human-grant-required' },
        { ...row, kind: 'supervision', id: 'case-visible', state: 'unknown', jev: 'failed', reason: 'jev-timeout' },
      ],
    }),
  }, true);
  await act(async () => rig.reads.calls[0].resolve(runtime()));
  const card = () => rig.renderer.root.findAll(node => node.type.name === 'RoutingObservabilityCard')[0];
  const copy = () => card().findAll(node => node.type === 'Text').flatMap(node => node.children).join('\n');
  for (const label of ['Decision evidence', 'All (3)', 'Peer routing (1)', 'Workflow approval (1)', 'Supervision assessment (1)',
    'Jev assessed', 'Jev not consulted', 'Jev call failed', 'Human decision required', 'No Human grant was supplied',
    'evidence unavailable or incomplete']) assert.ok(copy().includes(label), label);
  const filters = () => card().findAll(node => node.type.name === 'ChipSelect')[0];
  await act(async () => filters().props.onChange('workflow'));
  assert.ok(copy().includes('approval-visible'));
  assert.ok(!copy().includes('route-visible'));
  assert.ok(!copy().includes('case-visible'));
  await act(async () => filters().props.onChange('all'));
  assert.ok(copy().includes('route-visible'));
  const refresh = card().findAll(node => node.props.label === 'Refresh' && typeof node.props.onPress === 'function')[0];
  const before = rig.calls.filter(call => call.name === 'get-decision-observations').length;
  await act(async () => refresh.props.onPress());
  assert.equal(rig.calls.filter(call => call.name === 'get-decision-observations').length, before + 1);
});

test('Routing / Jev and Supervision use responsive borderless workbenches with formatted evidence times', async t => {
  const processStartedAt = '2026-11-25T15:26:15.154Z';
  const leads = Array.from({ length: 12 }, (_, index) => ({
    agent: {
      id: `lead-${index}`, provider: 'slp-codex-lead', status: 'idle', title: `Lead ${index + 1}`,
      workspaceId: `workspace-${index}`, archivedAt: null,
    },
    project: { projectName: 'paseo-slp', workspaceName: 'main' },
  }));
  const rig = await managerRig(t, {
    params: { section: 'jev' },
    layout: { compact: false, platform: 'web' },
  }, {
    agents: async () => leads,
    'get-jev': async () => ({ jev: {
      configured: true, enabled: true, capabilities: { routing: true, supervision: true },
      provider: { kind: 'openrouter', model: 'typesafe/jev-1.13', baseUrl: 'https://openrouter.ai' },
      hasKey: true, keyPermissionsOk: true, sha256: A, error: null,
    } }),
    'get-decision-observations': async () => ({
      schemaVersion: 1, processStartedAt, sources: [], observations: [],
    }),
    'get-supervision': async () => ({
      schemaVersion: 2, config: null, sha256: A, migration: null, observations: [], gates: {},
      diagnostics: { droppedEvents: 0, reasons: [] }, unverified: [], error: null,
    }),
  }, true);
  await act(async () => rig.reads.calls[0].resolve(runtime()));

  const jev = rig.renderer.root.findAll(node => node.type.name === 'JevCard')[0];
  const evidence = rig.renderer.root.findAll(node => node.type.name === 'RoutingObservabilityCard')[0];
  const supervision = rig.renderer.root.findAll(node => node.type.name === 'SupervisionCard')[0];
  assert.equal(jev.props.compact, false);
  assert.equal(supervision.props.compact, false);
  assert.equal(jev.findAll(node => node.type.name === 'Card').length, 0);
  assert.equal(evidence.findAll(node => node.type.name === 'Card').length, 0);
  assert.equal(supervision.findAll(node => node.type.name === 'Card').length, 0);
  const copy = rig.renderer.root.findAll(node => node.type === 'Text').flatMap(node => node.children);
  for (const label of ['Decision path', 'Configure routing', 'Saved connection', 'Decision evidence', 'Monitoring policy', 'Recent findings']) {
    assert.ok(copy.includes(label), `${label} remains directly scannable`);
  }
  assert.ok(copy.includes(rig.mod.formatTimestamp(processStartedAt)));
  assert.ok(!copy.includes(processStartedAt));
  for (const title of ['Advanced', 'What is sent and what it costs', 'Technical details']) {
    const disclosure = supervision.findAll(node => node.type.name === 'Collapse' && node.props.title === title)[0];
    assert.equal(disclosure.props.appearance, 'inline');
  }
  const leadList = supervision.findByProps({ accessibilityLabel: 'Active SLP Leads' });
  assert.equal(leadList.type.displayName, 'ScrollView');
  assert.ok(copy.includes('Which Leads · 12'));

  await rig.update({ layout: { compact: true, platform: 'web' } });
  assert.equal(rig.renderer.root.findAll(node => node.type.name === 'JevCard')[0].props.compact, true);
  assert.equal(rig.renderer.root.findAll(node => node.type.name === 'SupervisionCard')[0].props.compact, true);
  assert.equal(rig.renderer.root.findAll(node => node.props.accessibilityLabel === 'Active SLP Leads').length, 0,
    'compact layout avoids a nested scroll region');
});

test('Maintenance separates runtime evidence from guarded controls without nested cards', async t => {
  const rig = await managerRig(t, {
    params: { section: 'maintenance' },
    layout: { compact: false, platform: 'web' },
  }, {}, true);
  await act(async () => rig.reads.calls[0].resolve(runtime({ verifiedAt: '2026-11-25T15:26:15.154Z' })));

  const controls = rig.renderer.root.findByProps({ accessibilityLabel: 'Runtime setup' });
  const identity = rig.renderer.root.findAll(node => node.type.name === 'RuntimeIdentity' && node.props.appearance === 'open')[0];
  assert.ok(identity);
  assert.equal(controls.findAll(node => node.type.name === 'Card').length, 0);
  assert.equal(identity.findAll(node => node.type.name === 'Card').length, 0);
  const copy = rig.renderer.root.findAll(node => node.type === 'Text').flatMap(node => node.children);
  for (const label of ['Runtime active', 'Runtime & binding', 'Guarded runtime controls']) assert.ok(copy.includes(label));
  for (const title of ['Advanced', 'Maintenance']) {
    const disclosure = controls.findAll(node => node.type.name === 'Collapse' && node.props.title === title)[0];
    assert.equal(disclosure.props.appearance, 'inline');
  }
  assert.equal(control(rig, 'Update SLP runtime').props.disabled, true, 'authority confirmations still gate mutations');
  for (const title of ['Exclusive configuration window', 'Daemon home confirmed']) {
    await act(async () => controls.findAll(node => node.props.title === title && typeof node.props.onToggle === 'function')[0].props.onToggle(true));
  }
  assert.equal(control(rig, 'Update SLP runtime').props.disabled, false);
});

test('Worktrees filters the host inventory, opens workspaces and guards archive by lifecycle', async t => {
  const mod = await loadHooks(t); mod.primitiveState.tree = true;
  const opened = [], archived = [];
  const ref = id => ({ kind: 'workspace', key: `host-a:${id}`, hostId: 'host-a', id });
  const snapshot = (id, status, over = {}) => ({
    ref: ref(id), hostId: 'host-a', project: { kind: 'project', key: 'host-a:project', hostId: 'host-a', id: 'project' },
    pinnedAt: null, labels: [], background: false, branch: `feature/${id}`, createdAt: '2026-11-25T10:00:00Z',
    lastPromptAt: null, parentAgent: null, indicator: status, indicatorLabel: null, id, projectId: 'project',
    projectDisplayName: 'Paseo SLP', projectRootPath: '/repo', directory: `/repo/.paseo/worktrees/${id}`,
    projectKind: 'git', kind: 'worktree', name: id, title: null, status, statusEnteredAt: null,
    archivingAt: null, diffStat: { additions: 3, deletions: 1 }, ...over,
  });
  const snapshots = [snapshot('active-lane', 'running'), snapshot('settled-lane', 'done')];
  mod.paseoState.current = {
    workspaces: {
      snapshots,
      current: id => snapshots.find(item => item.id === id),
      ref: workspaceRef => ({ archive: async () => { archived.push(workspaceRef.id); return { error: null }; } }),
    },
  };
  const renderer = await render(t, mod.WorktreesCard, { colors, compact: false, hostId: 'host-a',
    navigation: { supportsFocusHost: true, openWorkspace: input => opened.push(input) } });
  const text = () => JSON.stringify(renderer.toJSON());
  const copy = () => renderer.root.findAll(node => node.type === 'Text').flatMap(node => node.children).join('');
  assert.match(copy(), /2 worktrees in active inventory/);
  assert.match(copy(), /Paseo SLP.*feature\/active-lane.*active-lane/);
  assert.equal(renderer.root.findAll(node => node.props.label === 'Archive')[0].props.disabled, true);

  await act(async () => renderer.root.findByProps({ accessibilityLabel: 'Open worktree settled-lane' }).props.onPress());
  assert.deepEqual(opened, [{ workspaceId: 'settled-lane', serverId: 'host-a', focusHost: true }]);
  const archive = renderer.root.findAll(node => node.props.label === 'Archive' && node.props.disabled === false)[0];
  await act(async () => archive.props.onPress());
  assert.ok(renderer.root.findAll(node => node.type === 'Modal').length === 1);
  await act(async () => renderer.root.findAll(node => node.props.label === 'Archive worktree')[0].props.onPress());
  assert.deepEqual(archived, ['settled-lane']);

  const search = renderer.root.findByProps({ accessibilityLabel: 'Search worktrees' });
  await act(async () => search.props.onChangeText('no-match'));
  assert.doesNotMatch(text(), /active-lane|settled-lane/);
  await act(async () => search.props.onChangeText('active-lane'));
  assert.match(text(), /active-lane/);
  assert.doesNotMatch(text(), /settled-lane/);
});


test('binding keeps its badge and verification row mounted before the initial read completes', async t => {
  const mod = await loadHooks(t);
  const renderer = await render(t, mod.RuntimeIdentity, { colors, statusView: null, home: '/a' });
  const badgeCount = () => renderer.root.findAll(node => node.type.name === 'Badge').length;
  const verificationCount = () => renderer.root.findAll(node => node.type.name === 'KV' && node.props.label === 'Last binding verification').length;
  assert.equal(badgeCount(), 1);
  assert.equal(verificationCount(), 1);
  assert.doesNotMatch(JSON.stringify(renderer.toJSON()), /Not bound|Not yet verified/);
  await act(async () => renderer.update(React.createElement(mod.RuntimeIdentity, { colors, statusView: runtime({ embeddedCandidateSha256: A }), home: '/a' })));
  assert.equal(badgeCount(), 1); assert.equal(verificationCount(), 1);
});


test('Profiles frame is already mounted before local target and initial status return', async t => {
  const local = deferredRpc(), routing = deferredRpc(), catalogs = deferredRpc();
  const rig = await managerRig(t, { params: { section: 'profiles' } }, {
    'local-target': input => local.rpc(input), 'get-role-routing': input => routing.rpc(input), catalog: input => catalogs.rpc(input),
  }, true);
  const card = () => rig.renderer.root.findAll(node => node.type.name === 'RoutingCard')[0];
  assert.ok(card());
  assert.equal(control(rig, 'Save profiles').props.disabled, true);
  assert.equal(card().findAll(node => node.type.name === 'Field' && ['Mode', 'Thinking option', 'Feature values (JSON)'].includes(node.props.label)).length, 0);
  await act(async () => local.calls[0].resolve({ daemonHome: '/a' }));
  await act(async () => rig.reads.calls[0].resolve(runtime()));
  await act(async () => routing.calls[0].resolve({ routing: { schemaVersion: 1, supervisor: { family: 'codex', model: 'stored-model', modeId: 'stored-mode', thinkingOptionId: 'stored-thinking' }, lead: { family: 'codex' } } }));
  let values = card().findAll(node => node.type.name === 'PendingProfileValue').map(node => node.props.value);
  assert.ok(values.includes('stored-model'));
  assert.ok(!values.includes('stored-mode') && !values.includes('stored-thinking'), 'advanced pending values stay collapsed');
  const advanced = card().findAll(node => node.type.name === 'Collapse' && node.props.title === 'Advanced settings')[0];
  await act(async () => advanced.props.onToggle(true));
  values = card().findAll(node => node.type.name === 'PendingProfileValue').map(node => node.props.value);
  assert.ok(values.includes('stored-mode') && values.includes('stored-thinking'));
  assert.equal(control(rig, 'Save profiles').props.disabled, true);
  assert.ok(card());
});

test('manual Refresh after a fresh read keeps the header row stable and revokes write readiness until completion', async t => {
  const rig = await managerRig(t, {}, {}, true);
  await act(async () => rig.reads.calls[0].resolve(runtime()));
  const subtitle = () => rig.renderer.root.findAll(node => node.type === 'View' && node.props.accessibilityLiveRegion === 'polite'
    && typeof node.props.accessibilityLabel === 'string' && node.props.accessibilityLabel.endsWith(' on Fixture host'))[0];
  const language = () => rig.renderer.root.findAll(node => node.type.name === 'LanguageCard')[0];
  const before = rig.renderer.toJSON().children.slice(0, 2).map(node => node.type);
  assert.equal(language().props.disabled, false);
  await act(async () => control(rig, 'Refresh').props.onPress());
  assert.equal(subtitle().props.accessibilityLabel, 'Updating saved view on Fixture host');
  assert.equal(subtitle().props.accessibilityHint, 'Writes wait for a fresh read.');
  assert.equal(language().props.disabled, true);
  assert.deepEqual(rig.renderer.toJSON().children.slice(0, 2).map(node => node.type), before);
  await act(async () => rig.reads.calls[1].resolve(runtime()));
  assert.equal(subtitle().props.accessibilityLabel, 'Runtime and work settings on Fixture host');
  assert.equal(language().props.disabled, false);
  assert.deepEqual(rig.renderer.toJSON().children.slice(0, 2).map(node => node.type), before);
});

test('activation transport failure plus failed probe retains its original ID and blocks a replacement submission', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const starts = deferredRpc();
  const rig = await managerRig(t, {}, { activate: input => starts.rpc(input) }, true);
  await act(async () => rig.reads.calls[0].resolve(runtime()));
  for (const title of ['Exclusive configuration window', 'Daemon home confirmed']) {
    await act(async () => rig.renderer.root.findAll(node => node.props.title === title && typeof node.props.onToggle === 'function')[0].props.onToggle(true));
  }
  const action = () => control(rig, 'Update SLP runtime');
  await act(async () => action().props.onPress());
  const id = starts.calls[0].input.operationId;
  await act(async () => starts.calls[0].reject(new Error('start transport lost')));
  assert.equal(rig.reads.calls[1].input.operationId, id);
  await act(async () => rig.reads.calls[1].reject(new Error('probe transport lost')));
  const tracked = rig.renderer.root.findAll(node => node.props.label === 'Tracked operation' && typeof node.props.value === 'string')[0];
  assert.equal(tracked?.props.value, id, 'uncertain acceptance must retain a structured operation guard');
  assert.equal(action().props.disabled, true);
  await act(async () => action().props.onPress());
  assert.equal(starts.calls.length, 1);
  await act(async () => control(rig, 'Refresh').props.onPress());
  assert.equal(rig.reads.calls.at(-1).input.operationId, id, 'manual inspection targets the original ID');
  await act(async () => rig.reads.calls.at(-1).resolve(runtime({ operation: null })));
  assert.equal(action().props.disabled, true, 'an absent/partial operation cannot erase uncertain acceptance');
  await act(async () => t.mock.timers.tick(5000));
  assert.equal(rig.reads.calls.at(-1).input.operationId, id);
  const operation = { operationId: id, kind: 'activate', phase: 'verify', outcome: 'succeeded',
    startedAt: '2026-10-11T08:00:00Z', updatedAt: '2026-10-11T08:00:01Z', completedAt: '2026-10-11T08:00:01Z' };
  await act(async () => rig.reads.calls.at(-1).resolve(runtime({ operation })));
  assert.equal(action().props.disabled, false, 'exact tracked terminal result resolves the uncertainty');
  assert.equal(starts.calls.length, 1, 'read-only recovery never retries a mutation');
});

for (const observation of ['not-found', 'foreign']) test(`uncertain start with ${observation} probe never automatically mutates or replaces its ID`, async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const starts = deferredRpc();
  const rig = await managerRig(t, {}, { activate: input => starts.rpc(input) }, true);
  await act(async () => rig.reads.calls[0].resolve(runtime()));
  for (const title of ['Exclusive configuration window', 'Daemon home confirmed']) {
    await act(async () => rig.renderer.root.findAll(node => node.props.title === title && typeof node.props.onToggle === 'function')[0].props.onToggle(true));
  }
  await act(async () => control(rig, 'Update SLP runtime').props.onPress());
  const request = starts.calls[0].input, id = request.operationId;
  await act(async () => starts.calls[0].reject(new Error('response dropped')));
  const pending = { operationId: 'foreign-operation', kind: 'activate', phase: 'verify', outcome: 'pending', startedAt: '2026-10-11T08:00:00Z', updatedAt: '2026-10-11T08:00:00Z', completedAt: null };
  await act(async () => rig.reads.calls[1].resolve(runtime(observation === 'not-found'
    ? { operation: null, conflicts: [{ code: 'NOT_FOUND', message: `no operation ${id} in this journal` }] }
    : { operation: pending })));
  assert.equal(starts.calls.length, 1, 'even confirmed absence is not an automatic retry');
  assert.equal(control(rig, 'Update SLP runtime').props.disabled, true);
  const tracked = () => rig.renderer.root.findAll(node => node.props.label === 'Tracked operation' && typeof node.props.value === 'string')[0];
  assert.equal(tracked().props.value, id);
  if (observation === 'foreign') {
    assert.equal(control(rig, 'Retry original operation'), undefined, 'foreign operation cannot authorize retry');
    await act(async () => control(rig, 'Refresh').props.onPress());
    assert.equal(rig.reads.calls.at(-1).input.operationId, id);
    await act(async () => rig.reads.calls.at(-1).resolve(runtime({ operation: { ...pending, operationId: id, outcome: 'failed', completedAt: '2026-10-11T08:00:01Z' } })));
    assert.equal(tracked(), undefined, 'manual exact terminal inspection resolves the original guard');
    assert.equal(starts.calls.length, 1);
    return;
  }
  const retry = () => control(rig, 'Retry original operation');
  assert.equal(retry().props.disabled, false);
  const ack = rig.renderer.root.findAll(node => node.props.title === 'Daemon home confirmed' && typeof node.props.onToggle === 'function')[0];
  await act(async () => ack.props.onToggle(false));
  assert.equal(retry().props.disabled, true);
  await act(async () => retry().props.onPress());
  assert.equal(starts.calls.length, 1);
  await act(async () => ack.props.onToggle(true));
  await act(async () => { retry().props.onPress(); retry().props.onPress(); });
  assert.equal(starts.calls.length, 2, 'an explicit same-ID retry dispatches once');
  assert.deepEqual(starts.calls[1].input, request, 'retry preserves all original target/candidate/authority/payload bytes');
  await act(async () => starts.calls[1].reject(new Error('retry response also lost')));
  assert.equal(rig.reads.calls.at(-1).input.operationId, id);
  await act(async () => rig.reads.calls.at(-1).reject(new Error('second probe failed')));
  assert.equal(tracked().props.value, id);
  assert.equal(starts.calls.length, 2, 'a second transport failure remains read-only until explicit retry');
});

test('chained Save Apply transport uncertainty keeps saved choices and original operation tracking', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const starts = deferredRpc();
  const rig = await managerRig(t, { params: { section: 'profiles' } }, {
    'set-role-routing': async input => ({ routing: input.routing }), activate: input => starts.rpc(input),
  }, true);
  await act(async () => rig.reads.calls[0].resolve(runtime({ embeddedCandidateSha256: A })));
  await act(async () => rig.routing().setField('supervisor', 'model')('saved-model'));
  await act(async () => control(rig, 'Save profiles').props.onPress());
  await acknowledge(rig);
  await act(async () => control(rig, 'Save and apply').props.onPress());
  await act(async () => rig.reads.calls[1].resolve(runtime({ embeddedCandidateSha256: A })));
  const id = starts.calls[0].input.operationId;
  await act(async () => starts.calls[0].reject(new Error('Apply response lost')));
  await act(async () => rig.reads.calls[2].reject(new Error('Apply probe lost')));
  assert.equal(rig.routing().saved, true);
  assert.equal(rig.routing().form.supervisor.model, 'saved-model');
  assert.ok(JSON.stringify(rig.renderer.toJSON()).includes('Saved; Apply outcome unconfirmed'));
  const card = rig.renderer.root.findAll(node => node.type.name === 'RoutingCard')[0];
  await act(async () => card.props.onSave());
  assert.equal(starts.calls.length, 1);
  assert.equal(rig.calls.filter(call => call.name === 'set-role-routing').length, 1);
  assert.equal(rig.renderer.root.findAll(node => node.props.label === 'Tracked operation' && node.props.value === id).length > 0, true);
});

for (const reject of [false, true]) for (const startNext of [false, true]) test(`terminal poll during identical retry settles busy before delayed retry ${reject ? 'rejection' : 'success'} with ${startNext ? 'a newer' : 'no newer'} operation`, async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const starts = deferredRpc();
  const rig = await managerRig(t, {}, { activate: input => starts.rpc(input) }, true);
  await act(async () => rig.reads.calls[0].resolve(runtime()));
  for (const title of ['Exclusive configuration window', 'Daemon home confirmed']) {
    await act(async () => rig.renderer.root.findAll(node => node.props.title === title && typeof node.props.onToggle === 'function')[0].props.onToggle(true));
  }
  await act(async () => control(rig, 'Update SLP runtime').props.onPress());
  const original = starts.calls[0].input, id = original.operationId;
  await act(async () => starts.calls[0].reject(new Error('initial response lost')));
  await act(async () => rig.reads.calls[1].resolve(runtime({ operation: null, conflicts: [{ code: 'NOT_FOUND', message: `no operation ${id} in journal` }] })));
  assert.equal(starts.calls.length, 1, 'confirmed absence alone does not retry');
  await act(async () => control(rig, 'Retry original operation').props.onPress());
  assert.equal(starts.calls.length, 2);
  assert.deepEqual(starts.calls[1].input, original);
  assert.equal(control(rig, 'Refresh').props.disabled, true, 'retry invocation initially owns busy');
  await act(async () => t.mock.timers.tick(1000));
  const poll = rig.reads.calls.at(-1);
  assert.equal(poll.input.operationId, id);
  const terminal = { operationId: id, kind: 'activate', phase: 'verify', outcome: 'succeeded',
    startedAt: '2026-10-11T09:00:00Z', updatedAt: '2026-10-11T09:00:01Z', completedAt: '2026-10-11T09:00:01Z' };
  await act(async () => poll.resolve(runtime({ operation: terminal })));
  assert.equal(control(rig, 'Refresh').props.disabled, false, 'exact terminal poll settles the retry invocation busy ownership');
  assert.equal(control(rig, 'Update SLP runtime').props.disabled, false);
  assert.equal(rig.renderer.root.findAll(node => node.props.label === 'Tracked operation').length, 0);
  const beforeNext = rig.reads.calls.length;
  if (startNext) await act(async () => control(rig, 'Update SLP runtime').props.onPress());
  assert.equal(starts.calls.length, startNext ? 3 : 2, 'a subsequent operation requires another explicit action');
  const nextId = startNext ? starts.calls[2].input.operationId : null;
  if (startNext) assert.notEqual(nextId, id);
  assert.equal(control(rig, 'Refresh').props.disabled, startNext);
  await act(async () => {
    if (reject) starts.calls[1].reject(new Error('late old retry rejection'));
    else starts.calls[1].resolve({ schemaVersion: 1, accepted: true, state: 'ACTIVATING', operation: { ...terminal, outcome: 'pending', completedAt: null }, conflicts: [], pollAfterMs: 1000 });
  });
  assert.equal(control(rig, 'Refresh').props.disabled, startNext, 'old retry completion cannot alter resolved/newer busy state');
  assert.equal(rig.reads.calls.length, beforeNext, 'retired retry does not issue a stale status refresh/probe');
  assert.doesNotMatch(JSON.stringify(rig.renderer.toJSON()), /late old retry rejection/);
  if (!startNext) {
    assert.ok(JSON.stringify(rig.renderer.toJSON()).includes(`Operation ${id} resolved: succeeded.`));
    assert.equal(control(rig, 'Update SLP runtime').props.disabled, false);
    return;
  }
  assert.ok(JSON.stringify(rig.renderer.toJSON()).includes(`Starting operation ${nextId}`));
  await act(async () => starts.calls[2].resolve({ schemaVersion: 1, accepted: true, state: 'ACTIVE', operation: { ...terminal, operationId: nextId }, conflicts: [], pollAfterMs: 0 }));
  assert.equal(rig.reads.calls.at(-1).input.operationId, nextId);
  await act(async () => rig.reads.calls.at(-1).resolve(runtime({ operation: { ...terminal, operationId: nextId } })));
  assert.equal(control(rig, 'Refresh').props.disabled, false);
  assert.equal(control(rig, 'Update SLP runtime').props.disabled, false);
});

test('an obsolete failed status probe cannot repaint a terminal resolution or newer operation', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const starts = deferredRpc();
  const rig = await managerRig(t, {}, { activate: input => starts.rpc(input) }, true);
  await act(async () => rig.reads.calls[0].resolve(runtime()));
  for (const title of ['Exclusive configuration window', 'Daemon home confirmed']) {
    await act(async () => rig.renderer.root.findAll(node => node.props.title === title && typeof node.props.onToggle === 'function')[0].props.onToggle(true));
  }
  await act(async () => control(rig, 'Update SLP runtime').props.onPress());
  const id = starts.calls[0].input.operationId;
  await act(async () => starts.calls[0].reject(new Error('start response lost')));
  const probe = rig.reads.calls[1];
  assert.equal(probe.input.operationId, id);
  await act(async () => t.mock.timers.tick(1000));
  const poll = rig.reads.calls[2];
  assert.equal(poll.input.operationId, id);
  const terminal = { operationId: id, kind: 'activate', phase: 'verify', outcome: 'succeeded',
    startedAt: '2026-10-11T09:00:00Z', updatedAt: '2026-10-11T09:00:01Z', completedAt: '2026-10-11T09:00:01Z' };
  await act(async () => poll.resolve(runtime({ operation: terminal })));
  assert.equal(control(rig, 'Refresh').props.disabled, false);
  await act(async () => control(rig, 'Update SLP runtime').props.onPress());
  const nextId = starts.calls[1].input.operationId;
  await act(async () => probe.reject(new Error('old probe finally failed')));
  assert.equal(control(rig, 'Refresh').props.disabled, true);
  assert.ok(JSON.stringify(rig.renderer.toJSON()).includes(`Starting operation ${nextId}`));
  assert.doesNotMatch(JSON.stringify(rig.renderer.toJSON()), /old probe finally failed|status probe failed as well/);
  assert.equal(starts.calls.length, 2);
});

for (const reply of ['accepted', 'transport-error']) for (const timing of ['away', 'returned']) {
  test(`initial start survives home A→B→A with ${reply} reply while ${timing}`, async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const starts = deferredRpc();
    const rig = await managerRig(t, { params: { section: 'maintenance' } }, { activate: input => starts.rpc(input) }, true);
    const atA = over => runtime({ target: { hostId: 'host-a', daemonHome: '/a' }, ...over });
    const action = () => control(rig, 'Update SLP runtime');
    const tracked = () => rig.renderer.root.findAll(node => node.props.label === 'Tracked operation' && typeof node.props.value === 'string')[0]?.props.value;
    const ack = async () => {
      for (const title of ['Exclusive configuration window', 'Daemon home confirmed']) {
        await act(async () => rig.renderer.root.findAll(node => node.props.title === title && typeof node.props.onToggle === 'function')[0].props.onToggle(true));
      }
    };
    await act(async () => rig.reads.calls[0].resolve(atA()));
    await ack();
    await act(async () => action().props.onPress());
    const input = starts.calls[0].input, id = input.operationId;
    const operation = { operationId: id, kind: 'activate', phase: 'verify', outcome: 'pending',
      startedAt: '2026-10-11T17:00:00Z', updatedAt: '2026-10-11T17:00:00Z', completedAt: null };
    const deliver = () => act(async () => {
      if (reply === 'transport-error') starts.calls[0].reject(new Error('original response lost'));
      else starts.calls[0].resolve({ schemaVersion: 1, accepted: true, state: 'ACTIVATING', operation, conflicts: [], pollAfterMs: 1000 });
    });
    await act(async () => rig.renderer.root.findAll(node => node.props.title === 'Advanced' && node.props.subtitle === 'Executable overrides and recovery options')[0].props.onToggle(true));
    const home = value => act(async () => rig.renderer.root.findAll(node => node.props.label === 'Daemon home' && typeof node.props.onChangeText === 'function')[0].props.onChangeText(value));
    await home('/b');
    await act(async () => rig.reads.calls.at(-1).resolve(runtime({ target: { hostId: 'host-a', daemonHome: '/b' } })));
    if (timing === 'away') await deliver();
    assert.equal(tracked(), undefined, 'old-target operation must not paint over B');
    await home('/a');
    assert.equal(rig.reads.calls.at(-1).input.operationId, id, 'return inspection must query the unresolved original ID');
    await act(async () => rig.reads.calls.at(-1).resolve(atA()));
    await ack();
    assert.equal(tracked(), id);
    assert.equal(action().props.disabled, true, 'an empty status read cannot release the original start guard');
    await act(async () => action().props.onPress());
    assert.equal(starts.calls.length, 1, 'returning cannot dispatch a replacement ID');
    if (timing === 'returned') await deliver();
    await act(async () => t.mock.timers.tick(1000));
    const poll = rig.reads.calls.at(-1);
    assert.equal(poll.input.operationId, id);
    if (reply === 'transport-error') {
      await act(async () => poll.resolve(atA({ conflicts: [{ code: 'NOT_FOUND', message: 'no original journal entry yet' }] })));
      assert.equal(action().props.disabled, true);
      const retry = control(rig, 'Retry original operation');
      assert.equal(retry?.props.disabled, false, 'only fresh explicit absence permits a same-ID retry');
      assert.equal(starts.calls.length, 1, 'no automatic mutation retry');
      await act(async () => retry.props.onPress());
      assert.equal(starts.calls.length, 2);
      assert.deepEqual(starts.calls[1].input, input, 'explicit retry retains target/candidate/authority and every payload field');
    } else {
      await act(async () => poll.resolve(atA({ operation })));
      assert.equal(action().props.disabled, true);
    }
    await act(async () => t.mock.timers.tick(1000));
    assert.equal(rig.reads.calls.at(-1).input.operationId, id);
    await act(async () => rig.reads.calls.at(-1).resolve(atA({ operation: { ...operation, outcome: 'succeeded', completedAt: '2026-10-11T17:00:01Z' } })));
    assert.equal(tracked(), undefined);
    assert.equal(action().props.disabled, false, 'an exact terminal read releases both tracking and invocation busy');
    assert.equal(control(rig, 'Refresh').props.disabled, false);
  });
}

for (const reject of [false, true]) test(`returned home terminal poll retires the initial start before its late ${reject ? 'error' : 'success'}`, async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const starts = deferredRpc();
  const rig = await managerRig(t, { params: { section: 'maintenance' } }, { activate: input => starts.rpc(input) }, true);
  await act(async () => rig.reads.calls[0].resolve(runtime()));
  const ack = async () => {
    for (const title of ['Exclusive configuration window', 'Daemon home confirmed']) {
      await act(async () => rig.renderer.root.findAll(node => node.props.title === title && typeof node.props.onToggle === 'function')[0].props.onToggle(true));
    }
  };
  await ack();
  await act(async () => control(rig, 'Update SLP runtime').props.onPress());
  const id = starts.calls[0].input.operationId;
  await act(async () => rig.renderer.root.findAll(node => node.props.title === 'Advanced' && node.props.subtitle === 'Executable overrides and recovery options')[0].props.onToggle(true));
  const home = value => act(async () => rig.renderer.root.findAll(node => node.props.label === 'Daemon home' && typeof node.props.onChangeText === 'function')[0].props.onChangeText(value));
  await home('/b');
  await home('/a');
  const terminal = { operationId: id, kind: 'activate', phase: 'verify', outcome: 'succeeded',
    startedAt: '2026-10-11T17:00:00Z', updatedAt: '2026-10-11T17:00:01Z', completedAt: '2026-10-11T17:00:01Z' };
  assert.equal(rig.reads.calls.at(-1).input.operationId, id);
  await act(async () => rig.reads.calls.at(-1).resolve(runtime({ operation: terminal })));
  await ack();
  assert.equal(control(rig, 'Refresh').props.disabled, false);
  assert.equal(control(rig, 'Update SLP runtime').props.disabled, false);
  await act(async () => control(rig, 'Update SLP runtime').props.onPress());
  const nextId = starts.calls[1].input.operationId;
  assert.notEqual(nextId, id);
  const readCount = rig.reads.calls.length;
  await act(async () => {
    if (reject) starts.calls[0].reject(new Error('retired original error'));
    else starts.calls[0].resolve({ schemaVersion: 1, accepted: true, state: 'ACTIVATING', operation: { ...terminal, outcome: 'pending', completedAt: null }, conflicts: [], pollAfterMs: 1000 });
  });
  assert.equal(rig.reads.calls.length, readCount, 'retired callback cannot probe or refresh');
  assert.equal(control(rig, 'Refresh').props.disabled, true, 'new invocation retains busy ownership');
  const text = JSON.stringify(rig.renderer.toJSON());
  assert.ok(text.includes(`Starting operation ${nextId}`));
  assert.doesNotMatch(text, /retired original error/);
});
