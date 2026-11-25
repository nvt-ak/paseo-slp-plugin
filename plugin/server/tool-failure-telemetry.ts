import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { AgentTimelineItem, ToolCallTimelineItem } from "@getpaseo/protocol/agent-types";
import type { PluginLifecycleEvents } from "@getpaseo/plugin/server";
import { writePrivate } from "./state-store.ts";
import type { TurnEndedWithTimeline, TurnHistoryGapReason } from "./turn-history.ts";
import { OWNED_PROVIDER_IDS } from "../shared/runtime/families.ts";
import { ToolFailureTelemetryView, type GetToolFailureTelemetryResult } from "../shared/tool-failure-telemetry.ts";

export const TOOL_FAILURE_TELEMETRY_FILE = join("state", "tool-failure-telemetry.json");
const MAX_FILE_BYTES = 1024 * 1024;
const MAX_RECENT = 200;
const MAX_GAPS = 100;
const MAX_PROCESSED = 2048;

export type ToolFailureCategory =
  | "process-spawn-enoent"
  | "nonzero-exit"
  | "timeout"
  | "permission"
  | "network"
  | "schema"
  | "unknown";

type TelemetryGapReason = TurnHistoryGapReason
  | "agent-closed-before-turn-end"
  | "observer-restarted-before-turn-end"
  | "turn-started-before-prior-end"
  | "failed-turn-without-failed-tool";
type HookTurnStarted = PluginLifecycleEvents["agent.turn_started"];
type HookAgentClosed = PluginLifecycleEvents["agent.closed"];

interface FailureClassification {
  category: ToolFailureCategory;
  signature: string;
}
interface FailureEntry {
  callKey: string;
  agentKey: string;
  turnKey: string;
  observedAt: string;
  provider: string;
  tool: string;
  category: ToolFailureCategory;
  signature: string;
  recovered: boolean;
  recovery: "same-agent-tool-later-success" | null;
  outcome: "completed" | "failed" | "canceled";
}
interface GapEntry {
  gapKey: string;
  agentKey: string;
  turnKey: string;
  observedAt: string;
  provider: string;
  reason: TelemetryGapReason;
  outcome: "completed" | "failed" | "canceled" | "unknown";
}
interface ActiveTurn {
  turnKey: string;
  provider: string;
  startedAt: string;
}
export interface ToolFailureTelemetryState {
  schemaVersion: 1;
  updatedAt: string;
  totals: { turnsObserved: number; failedCalls: number; recoveredCalls: number; evidenceGaps: number };
  byCategory: Partial<Record<ToolFailureCategory, number>>;
  byTool: Record<string, { failedCalls: number; recoveredCalls: number }>;
  byProvider: Record<string, { turnsObserved: number; failedCalls: number; recoveredCalls: number; evidenceGaps: number }>;
  recent: FailureEntry[];
  gaps: GapEntry[];
  processedTurns: string[];
  processedCalls: string[];
  active: Record<string, ActiveTurn>;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const hash = (...parts: string[]) => createHash("sha256").update(parts.join("\0"), "utf8").digest("hex");
const ownedProviders = new Set(OWNED_PROVIDER_IDS);
const safeProvider = (provider: string) => ownedProviders.has(provider) ? provider : "slp-managed";
const toolName = (item: ToolCallTimelineItem) => {
  const detail: unknown = item.detail;
  const detailType = isRecord(detail) && typeof detail.type === "string" ? detail.type.toLowerCase() : "";
  const name = item.name.toLowerCase();
  if (detailType === "shell" || /^(shell|bash|exec|exec_command)$/.test(name)) return "shell";
  if (/^(read|file_read|cat)$/.test(detailType) || /^(read|file_read|cat)$/.test(name)) return "read";
  if (/^(write|file_write)$/.test(detailType) || /^(write|file_write)$/.test(name)) return "write";
  if (/^(edit|apply_patch)$/.test(detailType) || /^(edit|apply_patch)$/.test(name)) return "edit";
  if (/^(search|grep|rg|find)$/.test(detailType) || /^(search|grep|rg|find)$/.test(name)) return "search";
  if (/^(web|browser|http|fetch)$/.test(detailType) || /^(web|browser|http|fetch)$/.test(name)) return "network";
  if (name.startsWith("mcp") || name.includes("__")) return "mcp";
  return "unknown";
};
const exitCode = (item: ToolCallTimelineItem): number | null => {
  const detail: unknown = item.detail;
  if (!isRecord(detail)) return null;
  return typeof detail.exitCode === "number" ? detail.exitCode : null;
};
const outputIsError = (item: ToolCallTimelineItem): boolean => {
  const detail: unknown = item.detail;
  if (!isRecord(detail) || !isRecord(detail.output)) return false;
  if (detail.output.isError === true) return true;
  return isRecord(detail.output.result) && detail.output.result.isError === true;
};
function errorText(value: unknown, depth = 0): string {
  if (depth > 4 || value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(item => errorText(item, depth + 1)).join(" ");
  if (!isRecord(value)) return "";
  return [value.message, value.code, value.text, value.error, value.content]
    .map(item => errorText(item, depth + 1)).join(" ");
}

export function classifyToolFailure(item: AgentTimelineItem): FailureClassification | null {
  if (item.type !== "tool_call") return null;
  const code = exitCode(item);
  const failed = item.status === "failed" || (code !== null && code !== 0) || outputIsError(item);
  if (!failed) return null;
  const text = errorText(item.error).toLowerCase();
  let category: ToolFailureCategory = "unknown";
  if (/enoent|no such file or directory|failed to create unified exec process|createprocess.*error 2/.test(text)) {
    category = "process-spawn-enoent";
  } else if (/timed?\s*out|timeout|deadline exceeded|etimedout/.test(text)) {
    category = "timeout";
  } else if (/permission denied|not permitted|sandbox|eacces|eperm/.test(text)) {
    category = "permission";
  } else if (/enotfound|econnrefused|econnreset|network|dns|socket|fetch failed/.test(text)) {
    category = "network";
  } else if (/schema|validation|invalid (request|argument|input)|parse error/.test(text)) {
    category = "schema";
  } else if (code !== null && code !== 0) {
    category = "nonzero-exit";
  }
  return { category, signature: category };
}

function initialState(now: Date): ToolFailureTelemetryState {
  return {
    schemaVersion: 1,
    updatedAt: now.toISOString(),
    totals: { turnsObserved: 0, failedCalls: 0, recoveredCalls: 0, evidenceGaps: 0 },
    byCategory: {}, byTool: {}, byProvider: {}, recent: [], gaps: [],
    processedTurns: [], processedCalls: [], active: {},
  };
}
function validState(value: unknown): value is ToolFailureTelemetryState {
  if (!isRecord(value) || value.schemaVersion !== 1 || !isRecord(value.totals)) return false;
  const totals = value.totals;
  const count = (candidate: unknown) => typeof candidate === "number" && Number.isSafeInteger(candidate) && candidate >= 0;
  const digest = (candidate: unknown) => typeof candidate === "string" && /^[a-f0-9]{64}$/.test(candidate);
  const bucket = (candidate: unknown, fields: string[]) => isRecord(candidate)
    && fields.every(field => count(candidate[field]));
  const stringArray = (candidate: unknown, limit: number) => Array.isArray(candidate) && candidate.length <= limit
    && candidate.every(digest);
  return typeof value.updatedAt === "string"
    && [totals.turnsObserved, totals.failedCalls, totals.recoveredCalls, totals.evidenceGaps].every(count)
    && isRecord(value.byCategory) && Object.values(value.byCategory).every(count)
    && isRecord(value.byTool) && Object.values(value.byTool).every(item => bucket(item, ["failedCalls", "recoveredCalls"]))
    && isRecord(value.byProvider) && Object.values(value.byProvider)
      .every(item => bucket(item, ["turnsObserved", "failedCalls", "recoveredCalls", "evidenceGaps"]))
    && Array.isArray(value.recent) && value.recent.length <= MAX_RECENT
    && value.recent.every(item => isRecord(item) && digest(item.callKey) && digest(item.agentKey) && digest(item.turnKey))
    && Array.isArray(value.gaps) && value.gaps.length <= MAX_GAPS
    && value.gaps.every(item => isRecord(item) && digest(item.gapKey) && digest(item.agentKey) && digest(item.turnKey))
    && stringArray(value.processedTurns, MAX_PROCESSED) && stringArray(value.processedCalls, MAX_PROCESSED)
    && isRecord(value.active) && Object.entries(value.active).every(([agentKey, item]) =>
      digest(agentKey) && isRecord(item) && digest(item.turnKey)
      && typeof item.provider === "string" && typeof item.startedAt === "string");
}

export function readToolFailureTelemetry(stableRoot: string): ToolFailureTelemetryState {
  const file = join(stableRoot, TOOL_FAILURE_TELEMETRY_FILE);
  let raw: string;
  try {
    raw = readFileSync(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new Error("tool failure telemetry not found");
    throw error;
  }
  if (Buffer.byteLength(raw, "utf8") > MAX_FILE_BYTES) throw new Error("invalid tool failure telemetry");
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!validState(parsed)) throw new Error("invalid");
    return parsed;
  } catch {
    throw new Error("invalid tool failure telemetry");
  }
}

const unavailableView = (status: "not-recorded" | "unavailable",
  reason: "not-recorded" | "invalid-state"): GetToolFailureTelemetryResult => ({
  schemaVersion: 1,
  status,
  updatedAt: null,
  totals: null,
  byCategory: [],
  byTool: [],
  recent: [],
  gaps: [],
  omitted: { recent: 0, gaps: 0 },
  reason,
});

/** Bounded, read-only projection for the SLP screen. Internal correlation
 * hashes, signatures and active-turn state never cross the RPC boundary. */
export function readToolFailureTelemetryView(stableRoot: string): GetToolFailureTelemetryResult {
  let state: ToolFailureTelemetryState;
  try {
    state = readToolFailureTelemetry(stableRoot);
  } catch (error) {
    return (error as Error).message === "tool failure telemetry not found"
      ? unavailableView("not-recorded", "not-recorded")
      : unavailableView("unavailable", "invalid-state");
  }
  const recent = state.recent.slice(-20).reverse().map(entry => ({
    observedAt: entry.observedAt,
    provider: entry.provider,
    tool: entry.tool,
    category: entry.category,
    recovered: entry.recovered,
    outcome: entry.outcome,
  }));
  const gaps = state.gaps.slice(-20).reverse().map(entry => ({
    observedAt: entry.observedAt,
    provider: entry.provider,
    reason: entry.reason,
    outcome: entry.outcome,
  }));
  const projected = {
    schemaVersion: 1 as const,
    status: "available" as const,
    updatedAt: state.updatedAt,
    totals: state.totals,
    byCategory: Object.entries(state.byCategory)
      .map(([category, count]) => ({ category, count: count ?? 0 }))
      .sort((a, b) => b.count - a.count),
    byTool: Object.entries(state.byTool)
      .map(([tool, counts]) => ({ tool, ...counts }))
      .sort((a, b) => b.failedCalls - a.failedCalls || a.tool.localeCompare(b.tool))
      .slice(0, 8),
    recent,
    gaps,
    omitted: {
      recent: Math.max(0, state.recent.length - recent.length),
      gaps: Math.max(0, state.gaps.length - gaps.length),
    },
    reason: null,
  };
  const parsed = ToolFailureTelemetryView.safeParse(projected);
  return parsed.success ? parsed.data : unavailableView("unavailable", "invalid-state");
}

export function createToolFailureTelemetry(options: {
  stableRoot: string;
  now?: () => Date;
  uuid?: () => string;
}) {
  const now = options.now ?? (() => new Date());
  const uuid = options.uuid ?? randomUUID;
  let state: ToolFailureTelemetryState;
  try {
    state = readToolFailureTelemetry(options.stableRoot);
  } catch (error) {
    if ((error as Error).message !== "tool failure telemetry not found") throw error;
    state = initialState(now());
  }
  const persist = () => {
    state.updatedAt = now().toISOString();
    writePrivate(options.stableRoot, TOOL_FAILURE_TELEMETRY_FILE, `${JSON.stringify(state, null, 2)}\n`, uuid);
  };
  const providerBucket = (provider: string) => state.byProvider[provider] ??= {
    turnsObserved: 0, failedCalls: 0, recoveredCalls: 0, evidenceGaps: 0,
  };
  const addGap = (agentKey: string, turnKey: string, provider: string, reason: TelemetryGapReason,
    outcome: GapEntry["outcome"]) => {
    const gapKey = hash("gap", turnKey, reason);
    if (state.gaps.some(gap => gap.gapKey === gapKey)) return;
    state.totals.evidenceGaps++;
    providerBucket(provider).evidenceGaps++;
    state.gaps.push({ gapKey, agentKey, turnKey, observedAt: now().toISOString(), provider, reason, outcome });
    state.gaps = state.gaps.slice(-MAX_GAPS);
  };

  const orphaned = Object.entries(state.active);
  if (orphaned.length) {
    for (const [agentKey, active] of orphaned) {
      addGap(agentKey, active.turnKey, active.provider, "observer-restarted-before-turn-end", "unknown");
    }
    state.active = {};
    persist();
  }

  const recordTurnStart = (event: HookTurnStarted) => {
    const agentKey = hash("agent", event.agent.id);
    const turnKey = hash("turn", event.agent.id, event.turnId ?? `unknown:${uuid()}`);
    const current = state.active[agentKey];
    if (current?.turnKey === turnKey) return;
    if (current) addGap(agentKey, current.turnKey, current.provider, "turn-started-before-prior-end", "unknown");
    state.active[agentKey] = { turnKey, provider: safeProvider(event.agent.provider), startedAt: now().toISOString() };
    persist();
  };

  const finishActive = (agentId: string) => {
    const agentKey = hash("agent", agentId);
    const active = state.active[agentKey];
    delete state.active[agentKey];
    return { agentKey, active };
  };
  const recordTurnEnd = (event: TurnEndedWithTimeline) => {
    const { agentKey, active } = finishActive(event.agent.id);
    const turnKey = event.turnId === null ? active?.turnKey ?? hash("turn", event.agent.id, uuid())
      : hash("turn", event.agent.id, event.turnId);
    if (state.processedTurns.includes(turnKey)) {
      persist();
      return;
    }
    state.processedTurns.push(turnKey);
    state.processedTurns = state.processedTurns.slice(-MAX_PROCESSED);
    state.totals.turnsObserved++;
    const provider = safeProvider(event.agent.provider);
    providerBucket(provider).turnsObserved++;
    let failures = 0;
    for (const item of event.timeline) {
      if (item.type !== "tool_call") continue;
      const tool = toolName(item);
      const classification = classifyToolFailure(item);
      if (classification !== null) {
        const callKey = hash("call", turnKey, item.callId);
        if (state.processedCalls.includes(callKey)) continue;
        state.processedCalls.push(callKey);
        state.processedCalls = state.processedCalls.slice(-MAX_PROCESSED);
        failures++;
        state.totals.failedCalls++;
        providerBucket(provider).failedCalls++;
        state.byCategory[classification.category] = (state.byCategory[classification.category] ?? 0) + 1;
        const bucket = state.byTool[tool] ??= { failedCalls: 0, recoveredCalls: 0 };
        bucket.failedCalls++;
        state.recent.push({
          callKey, agentKey, turnKey, observedAt: now().toISOString(), provider, tool,
          category: classification.category, signature: classification.signature,
          recovered: false, recovery: null, outcome: event.outcome.kind,
        });
        state.recent = state.recent.slice(-MAX_RECENT);
        continue;
      }
      if (item.status !== "completed") continue;
      const pending = [...state.recent].reverse().find(entry =>
        entry.agentKey === agentKey && entry.tool === tool && !entry.recovered);
      if (pending) {
        pending.recovered = true;
        pending.recovery = "same-agent-tool-later-success";
        state.totals.recoveredCalls++;
        providerBucket(pending.provider).recoveredCalls++;
        (state.byTool[tool] ??= { failedCalls: 0, recoveredCalls: 0 }).recoveredCalls++;
      }
    }
    if (event.outcome.kind === "failed" && failures === 0) {
      addGap(agentKey, turnKey, provider, "failed-turn-without-failed-tool", "failed");
    }
    persist();
  };

  const recordHistoryGap = (event: Omit<TurnEndedWithTimeline, "timeline"> & { timeline?: AgentTimelineItem[] }, reason: TurnHistoryGapReason) => {
    const { agentKey, active } = finishActive(event.agent.id);
    const turnKey = event.turnId === null ? active?.turnKey ?? hash("turn", event.agent.id, uuid())
      : hash("turn", event.agent.id, event.turnId);
    addGap(agentKey, turnKey, safeProvider(event.agent.provider), reason, event.outcome.kind);
    persist();
  };
  const recordAgentClose = (event: HookAgentClosed) => {
    const agentKey = hash("agent", event.agent.id);
    const active = state.active[agentKey];
    if (!active) return;
    addGap(agentKey, active.turnKey, active.provider, "agent-closed-before-turn-end", "unknown");
    delete state.active[agentKey];
    persist();
  };

  return { recordTurnStart, recordTurnEnd, recordHistoryGap, recordAgentClose };
}
