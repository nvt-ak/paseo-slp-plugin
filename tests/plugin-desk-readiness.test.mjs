import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import { auditDeskTransportReadiness } from '../plugin/server/desk-readiness.ts';

function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'slp-desk-readiness-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  return home;
}

function writeAgent(home, group, id, value) {
  const dir = join(home, 'agents', group);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${id}.json`), JSON.stringify({ id, ...value }));
}

test('desk readiness reports only active managed orchestrators missing slp_desk', t => {
  const home = fixture(t);
  writeAgent(home, 'repo', 'lead-missing', {
    provider: 'slp-omniroute-lead', lastStatus: 'idle', config: { mcpServers: { chat_polish: {} } },
  });
  writeAgent(home, 'repo', 'supervisor-ready', {
    provider: 'slp-codex-supervisor', lastStatus: 'running', config: { mcpServers: { slp_desk: {} } },
  });
  writeAgent(home, 'repo', 'peer-missing', {
    provider: 'slp-omniroute-peer', lastStatus: 'idle', config: { mcpServers: {} },
  });
  writeAgent(home, 'repo', 'closed-lead', {
    provider: 'slp-omniroute-lead', lastStatus: 'closed', config: { mcpServers: {} },
  });
  writeAgent(home, 'repo', 'archived-lead', {
    provider: 'slp-omniroute-lead', lastStatus: 'idle', archivedAt: '2026-01-01T00:00:00.000Z', config: { mcpServers: {} },
  });

  assert.deepEqual(auditDeskTransportReadiness(home), {
    state: 'complete',
    gaps: [{ agentId: 'lead-missing', provider: 'slp-omniroute-lead' }],
    omitted: 0,
  });
});

test('desk readiness accepts persistence metadata and reports partial scans without inventing gaps', t => {
  const home = fixture(t);
  writeAgent(home, 'repo', 'lead-ready', {
    persistence: {
      provider: 'slp-pi-lead',
      metadata: { mcpServers: { slp_desk: { type: 'stdio' } } },
    },
    lastStatus: 'idle',
  });
  const badDir = join(home, 'agents', 'repo');
  writeFileSync(join(badDir, 'corrupt.json'), '{');

  assert.deepEqual(auditDeskTransportReadiness(home), {
    state: 'partial', gaps: [], omitted: 0,
  });
});

test('desk readiness treats a missing agent directory as a complete empty inventory', t => {
  const home = fixture(t);
  assert.deepEqual(auditDeskTransportReadiness(home), {
    state: 'complete', gaps: [], omitted: 0,
  });
});

test('desk readiness refuses an agents-directory symlink', t => {
  const home = fixture(t);
  const outside = fixture(t);
  mkdirSync(join(outside, 'agents'));
  symlinkSync(join(outside, 'agents'), join(home, 'agents'));
  assert.deepEqual(auditDeskTransportReadiness(home), {
    state: 'unavailable', gaps: [], omitted: 0,
  });
});
