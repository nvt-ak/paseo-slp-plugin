import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createOmniRoute, mergeOmniRouteCatalog } from '../plugin/server/omniroute.ts';
import { makeHome } from './helpers/plugin-doubles.mjs';

const target = daemonHome => ({ hostId: 'local', daemonHome });
const getInput = daemonHome => ({ schemaVersion: 1, target: target(daemonHome) });
const config = (baseUrl = 'https://omniroute.ai/v1') => ({ schemaVersion: 1, baseUrl, models: [] });

test('OmniRoute settings and write-only key are private and never echo the credential', async t => {
  const home = makeHome(t);
  const service = createOmniRoute({ uuid: () => '00000000-0000-4000-8000-000000000001' });
  const initial = await service.getOmniRoute(getInput(home));
  assert.deepEqual(initial.omniRoute, {
    configured: false, baseUrl: null, models: [], hasKey: false,
    keyPermissionsOk: null, sha256: null, error: null,
  });
  const saved = await service.setOmniRoute({
    schemaVersion: 1, target: target(home), omniRoute: config(), expectedSha256: null,
  });
  assert.equal(saved.omniRoute.configured, true);
  assert.match(saved.omniRoute.sha256, /^[0-9a-f]{64}$/);
  const key = 'omni-secret-value';
  assert.deepEqual(await service.setOmniRouteKey({ schemaVersion: 1, target: target(home), key }), {
    schemaVersion: 1, hasKey: true,
  });
  const keyPath = join(home, 'slp-runtime/state/omniroute.key');
  assert.equal(lstatSync(keyPath).mode & 0o777, 0o600);
  assert.equal(readFileSync(keyPath, 'utf8'), `${key}\n`);
  const view = await service.getOmniRoute(getInput(home));
  assert.equal(view.omniRoute.hasKey, true);
  assert.equal(view.omniRoute.keyPermissionsOk, true);
  assert.equal(JSON.stringify(view).includes(key), false);
  assert.deepEqual(await service.setOmniRouteKey({ schemaVersion: 1, target: target(home), key: null }), {
    schemaVersion: 1, hasKey: false,
  });
  assert.equal((await service.getOmniRoute(getInput(home))).omniRoute.hasKey, false);
});

test('OmniRoute model refresh authenticates, deduplicates and caches without exposing the key', async t => {
  const home = makeHome(t);
  const calls = [];
  const secret = 'route-key-do-not-echo';
  const service = createOmniRoute({
    uuid: () => '00000000-0000-4000-8000-000000000002',
    now: (() => { let value = 100; return () => value += 7; })(),
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ data: [
        { id: 'z/model', display_name: 'Z Model', effort_tiers: ['medium'] },
        { id: 'a/model', name: 'Legacy name', display_name: 'A Model',
          description: 'General implementation and debugging capability',
          capabilities: { thinking: true, effort_tiers: ['low', 'high'] } },
        { id: 'a/model', name: 'Legacy name', display_name: 'A Model',
          description: 'General implementation and debugging capability',
          capabilities: { thinking: true, effort_tiers: ['low', 'high'] } },
      ] }), { status: 200, headers: { 'content-type': 'application/json' } });
    },
  });
  const saved = await service.setOmniRoute({
    schemaVersion: 1, target: target(home), omniRoute: config(), expectedSha256: null,
  });
  await service.setOmniRouteKey({ schemaVersion: 1, target: target(home), key: secret });
  const refreshed = await service.refreshModels({
    schemaVersion: 1, target: target(home), expectedSha256: saved.omniRoute.sha256,
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://omniroute.ai/v1/models');
  assert.equal(calls[0].init.headers.Authorization, `Bearer ${secret}`);
  assert.deepEqual(refreshed.omniRoute.models, [
    { id: 'a/model', label: 'A Model', description: 'General implementation and debugging capability',
      thinkingOptions: [{ id: 'low', label: 'low' }, { id: 'high', label: 'high' }] },
    { id: 'z/model', label: 'Z Model', thinkingOptions: [{ id: 'medium', label: 'medium' }] },
  ]);
  assert.deepEqual(service.catalogModels(home), {
    models: [
      { id: 'a/model', label: 'A Model', description: 'General implementation and debugging capability',
        thinkingOptions: [{ id: 'low', label: 'low' }, { id: 'high', label: 'high' }] },
      { id: 'z/model', label: 'Z Model', thinkingOptions: [{ id: 'medium', label: 'medium' }] },
    ],
    error: null,
  });
  assert.equal(refreshed.latencyMs, 7);
  assert.equal(JSON.stringify(refreshed).includes(secret), false);
  assert.deepEqual(service.sessionEnv(home), {
    OPENAI_BASE_URL: 'https://omniroute.ai/v1', OPENAI_API_KEY: secret,
  });
});

test('OmniRoute fails closed for stale writes and non-private key permissions', async t => {
  const home = makeHome(t);
  const secret = 'never-in-error';
  const service = createOmniRoute({
    uuid: () => '00000000-0000-4000-8000-000000000003',
    fetchImpl: async () => { throw new Error(`transport leaked ${secret}`); },
  });
  const saved = await service.setOmniRoute({
    schemaVersion: 1, target: target(home), omniRoute: config(), expectedSha256: null,
  });
  await assert.rejects(service.setOmniRoute({
    schemaVersion: 1, target: target(home), omniRoute: config('https://example.com/v1'), expectedSha256: null,
  }), /changed; reload/);
  await service.setOmniRouteKey({ schemaVersion: 1, target: target(home), key: secret });
  const keyPath = join(home, 'slp-runtime/state/omniroute.key');
  chmodSync(keyPath, 0o644);
  assert.throws(() => service.sessionEnv(home), /private, non-empty API key is required/);
  assert.equal((await service.getOmniRoute(getInput(home))).omniRoute.keyPermissionsOk, false);
  chmodSync(keyPath, 0o600);
  await assert.rejects(service.refreshModels({
    schemaVersion: 1, target: target(home), expectedSha256: saved.omniRoute.sha256,
  }), error => {
    assert.equal(String(error.message).includes(secret), false);
    assert.match(error.message, /model discovery failed/);
    return true;
  });
});

test('OmniRoute endpoint validation permits loopback HTTP and rejects insecure remote URLs', async t => {
  const home = makeHome(t);
  const service = createOmniRoute();
  await service.setOmniRoute({
    schemaVersion: 1, target: target(home), omniRoute: config('http://localhost:20128/v1'), expectedSha256: null,
  });
  await assert.rejects(service.setOmniRoute({
    schemaVersion: 1, target: target(home), omniRoute: config('http://omniroute.example/v1'),
    expectedSha256: (await service.getOmniRoute(getInput(home))).omniRoute.sha256,
  }), /HTTPS URL ending in \/v1/);
});

test('OmniRoute catalog is independent from Codex availability', () => {
  const base = {
    schemaVersion: 1,
    resolvedProvider: 'codex',
    models: [],
    modes: [],
    features: [],
    error: 'provider codex is unavailable — enter values manually',
  };
  assert.deepEqual(mergeOmniRouteCatalog(base, {
    models: [
      { id: 'openai/gpt-5', label: 'GPT-5' },
      { id: 'anthropic/claude', label: 'Claude' },
    ],
    error: null,
  }, 'openai/'), {
    schemaVersion: 1,
    models: [{ id: 'openai/gpt-5', label: 'GPT-5' }],
    modes: [],
    features: [],
    error: null,
  });
  assert.equal(mergeOmniRouteCatalog(base, { models: [], error: 'omniroute.json is invalid' }).error,
    'omniroute.json is invalid');
});

test('an unconfigured OmniRoute catalog is empty rather than unavailable', t => {
  const home = makeHome(t);
  const previousHome = process.env.PASEO_HOME;
  process.env.PASEO_HOME = home;
  t.after(() => {
    if (previousHome === undefined) delete process.env.PASEO_HOME;
    else process.env.PASEO_HOME = previousHome;
  });
  assert.deepEqual(createOmniRoute().catalogModels(), { models: [], error: null });
});
