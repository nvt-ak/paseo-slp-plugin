// Read-only operator projection for managed orchestrator sessions whose saved
// agent configuration predates (or otherwise missed) the slp_desk graft.
//
// The session-open hook cannot safely repair these records: the desk handle is
// deliberately not persisted outside the saved MCP server and plugin-local
// session-open contributions cannot inspect saved/foreign MCP entries. This
// audit therefore reports the gap without minting, rotating, or guessing a
// handle. Manager status is the owner-facing recovery surface.

import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { OWNED_PROVIDER_ID_RE } from "../shared/runtime/families.ts";

const MAX_AGENT_FILES = 4096;
const MAX_AGENT_BYTES = 1024 * 1024;
const MAX_TOTAL_AGENT_BYTES = 16 * 1024 * 1024;
const MAX_GAPS = 32;

type JsonRecord = Record<string, unknown>;

export interface DeskTransportGap {
  agentId: string;
  provider: string;
}

export interface DeskTransportReadiness {
  state: "complete" | "partial" | "unavailable";
  gaps: DeskTransportGap[];
  omitted: number;
}

function record(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function mcpServers(state: JsonRecord): JsonRecord | null {
  const config = record(state.config) ? state.config : null;
  if (config && record(config.mcpServers)) return config.mcpServers;
  const persistence = record(state.persistence) ? state.persistence : null;
  const metadata = persistence && record(persistence.metadata) ? persistence.metadata : null;
  return metadata && record(metadata.mcpServers) ? metadata.mcpServers : null;
}

function providerOf(state: JsonRecord): string | null {
  const direct = text(state.provider);
  if (direct) return direct;
  return record(state.persistence) ? text(state.persistence.provider) : null;
}

function active(state: JsonRecord): boolean {
  if (state.archivedAt !== undefined && state.archivedAt !== null) return false;
  const status = text(state.lastStatus) ?? text(state.status);
  return status !== "closed";
}

function orchestrator(provider: string): boolean {
  const match = OWNED_PROVIDER_ID_RE.exec(provider);
  return match !== null && (match[2] === "supervisor" || match[2] === "lead");
}

/**
 * Inspect only bounded daemon agent-state metadata. Prompt, title, cwd, model,
 * environment values and MCP server bodies never enter the result.
 */
export function auditDeskTransportReadiness(daemonHome: string): DeskTransportReadiness {
  const root = join(daemonHome, "agents");
  let groups: string[];
  try {
    if (!lstatSync(root).isDirectory()) {
      return { state: "unavailable", gaps: [], omitted: 0 };
    }
    groups = readdirSync(root).sort();
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT"
      ? { state: "complete", gaps: [], omitted: 0 }
      : { state: "unavailable", gaps: [], omitted: 0 };
  }

  let partial = false;
  let seen = 0;
  let totalBytes = 0;
  const found: DeskTransportGap[] = [];
  scan: for (const group of groups) {
    const groupDir = join(root, group);
    let names: string[];
    try {
      if (!lstatSync(groupDir).isDirectory()) { partial = true; continue; }
      names = readdirSync(groupDir).filter(name => name.endsWith(".json")).sort();
    } catch {
      partial = true;
      continue;
    }
    for (const name of names) {
      if (seen >= MAX_AGENT_FILES) { partial = true; break; }
      seen += 1;
      const path = join(groupDir, name);
      let state: unknown;
      try {
        const file = lstatSync(path);
        if (!file.isFile() || file.size > MAX_AGENT_BYTES) { partial = true; continue; }
        if (totalBytes + file.size > MAX_TOTAL_AGENT_BYTES) { partial = true; break scan; }
        totalBytes += file.size;
        state = JSON.parse(readFileSync(path, "utf8"));
      } catch {
        partial = true;
        continue;
      }
      if (!record(state) || !active(state)) continue;
      const agentId = text(state.id);
      const provider = providerOf(state);
      if (!agentId || !provider || !orchestrator(provider)) continue;
      if (Object.hasOwn(mcpServers(state) ?? {}, "slp_desk")) continue;
      found.push({ agentId, provider });
    }
    if (seen >= MAX_AGENT_FILES) break;
  }
  found.sort((left, right) => left.agentId.localeCompare(right.agentId));
  return {
    state: partial ? "partial" : "complete",
    gaps: found.slice(0, MAX_GAPS),
    omitted: Math.max(0, found.length - MAX_GAPS),
  };
}
