import test from 'node:test';
import assert from 'node:assert/strict';
import { createRoutingObservability } from '../plugin/server/routing-observability.ts';
import { GetRoutingObservationsOutput } from '../plugin/shared/contracts.ts';

test('routing observability keeps a bounded redacted per-process projection and structured logs', () => {
  let tick = 0;
  const logs = [];
  const observability = createRoutingObservability({
    now: () => new Date(Date.UTC(2026, 10, 17, 0, 0, tick++)),
    log: line => logs.push(line),
    limit: 2,
  });
  const base = { stableRoot: '/daemon-a/slp-runtime', operationKey: 'a'.repeat(64) };

  observability.record({ ...base, requestId: 'route-a', state: 'issued', mode: 'armed' });
  observability.record({ ...base, requestId: 'route-a', state: 'selected', mode: 'armed', origin: 'jev',
    optionId: 'security-review', thinkingOptionId: 'high', decisionReceiptSha256: 'b'.repeat(64) });
  observability.record({ stableRoot: base.stableRoot, operationKey: 'c'.repeat(64), requestId: 'route-b',
    state: 'failed', mode: 'shadow', code: 'jev-request-failed' });
  observability.record({ stableRoot: base.stableRoot, operationKey: 'd'.repeat(64), requestId: 'route-c',
    state: 'selected', mode: 'off', origin: 'unique', optionId: 'solo' });

  const output = observability.read(base.stableRoot);
  assert.deepEqual(GetRoutingObservationsOutput.parse(output), output);
  assert.equal(output.scope, 'current-plugin-process');
  assert.equal(output.observations.length, 2);
  assert.deepEqual(output.observations.map(row => row.requestId), ['route-c', 'route-b']);
  assert.equal(output.observations[0].jev, 'not-consulted');
  assert.equal(output.observations[1].jev, 'shadow');
  assert.equal(observability.read('/daemon-b/slp-runtime').observations.length, 0);

  const serialized = JSON.stringify({ output, logs });
  assert.doesNotMatch(serialized, /daemon-a|assignment|brief|authorization|provider response/i);
  assert.match(logs[0], /^\[slp-routing\] /);
  assert.equal(logs.length, 4);
});

test('a terminal decline or mismatch is not downgraded by the following caught failure', () => {
  const observability = createRoutingObservability({ now: () => new Date('2026-11-17T00:00:00.000Z'), log: () => {} });
  const base = { stableRoot: '/daemon/slp-runtime', operationKey: 'e'.repeat(64), requestId: 'route' };
  observability.record({ ...base, state: 'declined', mode: 'armed', code: 'jev-declined' });
  observability.record({ ...base, state: 'failed', mode: 'armed', code: 'INVALID_RECORD' });
  assert.equal(observability.read(base.stableRoot).observations[0].state, 'declined');

  observability.record({ ...base, state: 'mismatch', mode: 'armed', code: 'ROUTE_DRIFT' });
  observability.record({ ...base, state: 'failed', mode: 'armed', code: 'ROUTE_DRIFT' });
  assert.equal(observability.read(base.stableRoot).observations[0].state, 'mismatch');
});
