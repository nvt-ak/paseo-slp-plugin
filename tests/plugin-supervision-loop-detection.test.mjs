// tests/plugin-supervision-loop-detection.test.mjs — deterministic
// reciprocal notification-loop detection (plugin/server/supervision/loop-detection.ts).
// Pure function, no observer/Jev/SDK doubles needed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectNotificationLoop } from '../plugin/server/supervision/loop-detection.ts';

const call = (callId, recipient) => ({ callId, recipient });

test('below threshold: fewer than N consecutive sends to the same recipient detects nothing', () => {
  const ordered = [call('c1', 'sup'), call('c2', 'sup'), call('c3', 'sup')];
  assert.equal(detectNotificationLoop(ordered, 4), null);
});

test('at threshold: exactly N consecutive sends to the same recipient is detected', () => {
  const ordered = [call('c1', 'sup'), call('c2', 'sup'), call('c3', 'sup'), call('c4', 'sup')];
  const result = detectNotificationLoop(ordered, 4);
  assert.deepEqual(result, { recipient: 'sup', callId: 'c1', count: 4 });
});

test('over threshold: the run keeps growing and the finding still anchors the run\'s oldest call', () => {
  const ordered = [call('c1', 'sup'), call('c2', 'sup'), call('c3', 'sup'), call('c4', 'sup'), call('c5', 'sup')];
  const result = detectNotificationLoop(ordered, 4);
  assert.deepEqual(result, { recipient: 'sup', callId: 'c1', count: 5 });
});

test('an interrupting recipient resets the run — only the newest contiguous run counts', () => {
  const ordered = [
    call('c1', 'sup'), call('c2', 'sup'), call('c3', 'sup'), call('c4', 'sup'),
    call('c5', 'other-peer'),
    call('c6', 'sup'), call('c7', 'sup'),
  ];
  assert.equal(detectNotificationLoop(ordered, 4), null, 'the trailing run to sup is only 2 long');
});

test('an interrupting recipient followed by a fresh run reaching threshold is detected, anchored after the interruption', () => {
  const ordered = [
    call('c1', 'sup'), call('c2', 'sup'), call('c3', 'sup'), call('c4', 'sup'),
    call('c5', 'other-peer'),
    call('c6', 'sup'), call('c7', 'sup'), call('c8', 'sup'), call('c9', 'sup'),
  ];
  const result = detectNotificationLoop(ordered, 4);
  assert.deepEqual(result, { recipient: 'sup', callId: 'c6', count: 4 });
});

test('alternating recipients below threshold on the trailing run never trips', () => {
  const ordered = [call('c1', 'a'), call('c2', 'b'), call('c3', 'a'), call('c4', 'b'), call('c5', 'a')];
  assert.equal(detectNotificationLoop(ordered, 4), null);
});

test('empty input detects nothing', () => {
  assert.equal(detectNotificationLoop([], 4), null);
});

test('a single call never reaches a threshold of 2 or more', () => {
  assert.equal(detectNotificationLoop([call('c1', 'sup')], 2), null);
});

test('threshold of 2 trips on the smallest meaningful repeat', () => {
  const ordered = [call('c1', 'sup'), call('c2', 'sup')];
  assert.deepEqual(detectNotificationLoop(ordered, 2), { recipient: 'sup', callId: 'c1', count: 2 });
});

test('default threshold is 4 when omitted', () => {
  const three = [call('c1', 'sup'), call('c2', 'sup'), call('c3', 'sup')];
  const four = [call('c1', 'sup'), call('c2', 'sup'), call('c3', 'sup'), call('c4', 'sup')];
  assert.equal(detectNotificationLoop(three), null);
  assert.deepEqual(detectNotificationLoop(four), { recipient: 'sup', callId: 'c1', count: 4 });
});

test('invalid thresholds are rejected — guards against a silently-disabled or negative-count gate', () => {
  assert.throws(() => detectNotificationLoop([], 1), /invalid loop threshold/);
  assert.throws(() => detectNotificationLoop([], 0), /invalid loop threshold/);
  assert.throws(() => detectNotificationLoop([], -1), /invalid loop threshold/);
  assert.throws(() => detectNotificationLoop([], 1.5), /invalid loop threshold/);
});
