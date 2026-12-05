import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import TestRenderer from 'react-test-renderer';
import { act, loadHooks } from './helpers/client-hooks-harness.mjs';

const colors = Object.fromEntries(['foreground', 'foregroundMuted', 'statusDanger', 'statusWarning',
  'statusSuccess', 'surface1', 'surface2', 'border', 'accent', 'accentForeground'].map(key => [key, '#123456']));
const status = { state: 'ACTIVE', binding: { candidateSha256: 'same' }, embeddedCandidateSha256: 'same' };
const telemetry = { loaded: true, error: null, data: { status: 'available', totals: {},
  windows: { last24Hours: { infrastructureFailures: 0, evidenceGaps: 0, repeatedUnchanged: 0 } } }, refresh: async () => {} };

async function render(t, overrides = {}) {
  const mod = await loadHooks(t);
  mod.primitiveState.tree = true;
  const opened = [];
  let renderer;
  await act(async () => { renderer = TestRenderer.create(React.createElement(mod.OverviewDashboard, {
    colors, compact: false, status, telemetry, conflicts: [], configuration: [
      { label: 'Profiles', value: 'Saved', section: 'profiles' },
    ], onOpenSection: section => opened.push(section), ...overrides,
  })); });
  t.after(async () => { await act(async () => renderer.unmount()); mod.primitiveState.tree = false; });
  return { renderer, opened, text: () => JSON.stringify(renderer.toJSON()) };
}

test('overview exposes every runtime conflict on desktop and compact layouts', async t => {
  for (const compact of [false, true]) await t.test(String(compact), async t => {
    const conflicts = Array.from({ length: 6 }, (_, index) => ({ code: `CONFLICT_${index}`, message: `Issue ${index}` }));
    const { text } = await render(t, { compact, conflicts });
    for (const conflict of conflicts) assert.ok(text().includes(conflict.code), `${conflict.code} must remain visible`);
  });
});

test('overview metric shortcuts open their responsible section in one action', async t => {
  const { renderer, opened } = await render(t);
  for (const [label, section] of [['Runtime', 'maintenance'], ['Binding', 'maintenance']]) {
    const shortcut = renderer.root.findAll(node => node.type === 'Pressable'
      && node.props.accessibilityLabel?.startsWith(`${label}:`))[0];
    assert.ok(shortcut, `${label} should be a direct shortcut`);
    await act(async () => shortcut.props.onPress());
    assert.equal(opened.at(-1), section);
  }
});

test('missing and unavailable telemetry never look like verified zero failures', async t => {
  for (const data of [null, { status: 'not-recorded' }, { status: 'unavailable' }]) await t.test(String(data?.status), async t => {
    const { text } = await render(t, { telemetry: { ...telemetry, data } });
    assert.ok(text().includes('—'));
    assert.ok(!text().includes('Running. Evidence verified.'));
  });
});

test('configuration and evidence refresh retain their direct actions', async t => {
  let refreshed = 0;
  const { renderer, opened } = await render(t, { telemetry: { ...telemetry,
    data: { status: 'unavailable' }, refresh: async () => { refreshed += 1; } } });
  const press = async label => {
    const target = renderer.root.findAll(node => node.type === 'Pressable' && node.props.accessibilityLabel === label)[0];
    assert.ok(target, label);
    await act(async () => target.props.onPress());
  };
  await press('Open Profiles: Saved');
  assert.deepEqual(opened, ['profiles']);
  const refresh = renderer.root.findAll(node => node.props.label === 'Refresh tool evidence')[0];
  await act(async () => refresh.props.onPress());
  assert.equal(refreshed, 1);
});
