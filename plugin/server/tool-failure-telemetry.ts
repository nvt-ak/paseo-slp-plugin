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
const MAX_PROCESSED = 4096;
const MAX_HOUR_BUCKETS = 8 * 24;
const LATER_SUCCESS_WINDOW_MS = 10 * 60 * 1000;
const MAX_REQUEST_FINGERPRINT_BYTES = 64 * 1024;

export type ToolOutcomeClass = "infrastructure-failure" | "tool-rejection" | "command-nonzero";
export type ToolOutcomeCategory =
  | "process-spawn-enoent" | "timeout" | "permission" | "network" | "infrastructure-unknown"
  | "schema" | "route-drift" | "invalid-record" | "capability-gap" | "revision-conflict"
  | "execution-unknown" | "tool-rejection-other" | "nonzero-exit";
export type ToolRemediation =
  | "verify-path-or-binary" | "bounded-idempotent-retry" | "obtain-permission"
  | "inspect-network" | "inspect-infrastructure" | "refresh-schema" | "refresh-route"
  | "refresh-record" | "restore-capability" | "refresh-revision" | "inspect-durable-state"
  | "inspect-tool-rejection" | "handle-exit-explicitly";
const remediationCodes = new Set<ToolRemediation>([
  "verify-path-or-binary", "bounded-idempotent-retry", "obtain-permission",
  "inspect-network", "inspect-infrastructure", "refresh-schema", "refresh-route",
  "refresh-record", "restore-capability", "refresh-revision", "inspect-durable-state",
  "inspect-tool-rejection", "handle-exit-explicitly",
]);

type TelemetryGapReason = TurnHistoryGapReason
  | "agent-closed-before-turn-end"
  | "observer-restarted-before-turn-end"
  | "turn-started-before-prior-end"
  | "failed-turn-without-failed-tool";
type HookTurnStarted = PluginLifecycleEvents["agent.turn_started"];
type HookAgentClosed = PluginLifecycleEvents["agent.closed"];

export interface ToolOutcomeClassification {
  outcomeClass: ToolOutcomeClass;
  category: ToolOutcomeCategory;
  code: string | null;
  classified: boolean;
}
interface Counters {
  turnsObserved: number;
  totalCalls: number;
  infrastructureFailures: number;
  toolRejections: number;
  commandNonzero: number;
  exactRecoveries: number;
  laterSuccessHints: number;
  repeatedUnchanged: number;
  evidenceGaps: number;
  unclassified: number;
}
interface Breakdown {
  totalCalls: number;
  infrastructureFailures: number;
  toolRejections: number;
  commandNonzero: number;
  exactRecoveries: number;
  laterSuccessHints: number;
  repeatedUnchanged: number;
}
interface IncidentEntry {
  callKey: string;
  retryKey: string;
  agentKey: string;
  turnKey: string;
  toolKey: string;
  observedAt: string;
  provider: string;
  tool: string;
  outcomeClass: ToolOutcomeClass;
  category: ToolOutcomeCategory;
  code: string | null;
  requestKey: string | null;
  requestCycleClosed: boolean;
  exactRecovery: boolean;
  laterSuccessHint: boolean;
  repeatedUnchanged: boolean;
  remediation: ToolRemediation;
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
interface HourBucket extends Counters { hourStart: string }
interface LegacySummary {
  migratedAt: string;
  turnsObserved: number;
  failedCalls: number;
  recoveredCalls: number;
  evidenceGaps: number;
}
export interface ToolFailureTelemetryState {
  schemaVersion: 2;
  startedAt: string;
  updatedAt: string;
  totals: Counters;
  byCategory: Partial<Record<ToolOutcomeCategory, number>>;
  byTool: Record<string, Breakdown>;
  byProvider: Record<string, Breakdown>;
  recent: IncidentEntry[];
  gaps: GapEntry[];
  hourBuckets: HourBucket[];
  legacy: LegacySummary | null;
  processedTurns: string[];
  processedCalls: string[];
  active: Record<string, ActiveTurn>;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const hash = (...parts: string[]) => createHash("sha256").update(parts.join("\0"), "utf8").digest("hex");
const ownedProviders = new Set(OWNED_PROVIDER_IDS);
const safeProvider = (provider: string) => ownedProviders.has(provider) ? provider : "slp-managed";
const count = (candidate: unknown) => typeof candidate === "number" && Number.isSafeInteger(candidate) && candidate >= 0;
const digest = (candidate: unknown) => typeof candidate === "string" && /^[a-f0-9]{64}$/.test(candidate);
const validTime = (candidate: unknown) => typeof candidate === "string" && Number.isFinite(Date.parse(candidate));

const emptyCounters = (): Counters => ({
  turnsObserved: 0, totalCalls: 0, infrastructureFailures: 0, toolRejections: 0,
  commandNonzero: 0, exactRecoveries: 0, laterSuccessHints: 0, repeatedUnchanged: 0,
  evidenceGaps: 0, unclassified: 0,
});
const emptyBreakdown = (): Breakdown => ({
  totalCalls: 0, infrastructureFailures: 0, toolRejections: 0,
  commandNonzero: 0, exactRecoveries: 0, laterSuccessHints: 0, repeatedUnchanged: 0,
});
const counterFields = Object.keys(emptyCounters()) as (keyof Counters)[];
const breakdownFields = Object.keys(emptyBreakdown()) as (keyof Breakdown)[];
const validCounters = (value: unknown): value is Counters => isRecord(value)
  && counterFields.every(field => count(value[field]));
const validBreakdown = (value: unknown): value is Breakdown => isRecord(value)
  && breakdownFields.every(field => count(value[field]));

const detailTypeOf = (item: ToolCallTimelineItem) =>
  isRecord(item.detail) && typeof item.detail.type === "string" ? item.detail.type.toLowerCase() : "";
export const safeToolName = (item: ToolCallTimelineItem) => {
  const detailType = detailTypeOf(item);
  const name = item.name.trim().toLowerCase();
  if (detailType === "shell" || /^(shell|bash|exec|exec_command)$/.test(name)) return "shell";
  if (/^(read|file_read|cat)$/.test(detailType) || /^(read|file_read|cat)$/.test(name)) return "read";
  if (/^(write|file_write)$/.test(detailType) || /^(write|file_write)$/.test(name)) return "write";
  if (/^(edit|apply_patch)$/.test(detailType) || /^(edit|apply_patch)$/.test(name)) return "edit";
  if (/^(search|grep|rg|find)$/.test(detailType) || /^(search|grep|rg|find)$/.test(name)) return "search";
  if (/^(web|browser|http|fetch)$/.test(detailType) || /^(web|browser|http|fetch)$/.test(name)) return "network";
  if (detailType === "worktree_setup") return "workspace";
  if (detailType === "sub_agent" || /^(check|read|create|send|archive|list|update) agent/.test(name)) return "agent-control";
  if (name.startsWith("mcp") || name.includes("__") || /^[a-z0-9_-]+[./][a-z0-9_.-]+$/.test(name)) return "mcp";
  return "unknown";
};
const toolIdentity = (item: ToolCallTimelineItem) => hash("tool", detailTypeOf(item), item.name.trim().toLowerCase());
const exitCode = (item: ToolCallTimelineItem): number | null => {
  const detail: unknown = item.detail;
  return isRecord(detail) && typeof detail.exitCode === "number" ? detail.exitCode : null;
};
const outputOf = (item: ToolCallTimelineItem): unknown => {
  const detail: unknown = item.detail;
  return isRecord(detail) ? detail.output : undefined;
};
const outputIsError = (item: ToolCallTimelineItem): boolean => {
  const output = outputOf(item);
  if (!isRecord(output)) return false;
  if (output.isError === true) return true;
  return isRecord(output.result) && output.result.isError === true;
};
function errorText(value: unknown, depth = 0): string {
  if (depth > 5 || value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(item => errorText(item, depth + 1)).join(" ");
  if (!isRecord(value)) return "";
  return [value.message, value.code, value.slpCode, value.text, value.error, value.content, value.data, value.result]
    .map(item => errorText(item, depth + 1)).join(" ");
}
function candidateCodes(value: unknown, depth = 0): string[] {
  if (depth > 5 || value === null || value === undefined) return [];
  if (Array.isArray(value)) return value.flatMap(item => candidateCodes(item, depth + 1));
  if (!isRecord(value)) return [];
  const direct = [value.code, value.slpCode].filter(item => typeof item === "string") as string[];
  return [...direct, ...Object.values(value).flatMap(item => candidateCodes(item, depth + 1))];
}
const safeCode = (item: ToolCallTimelineItem): string | null => {
  const allowed = new Set(["ROUTE_DRIFT", "INVALID_RECORD", "CAPABILITY_GAP", "REVISION_CONFLICT", "EXECUTION_UNKNOWN"]);
  for (const candidate of candidateCodes([item.error, outputOf(item)])) {
    const normalized = candidate.trim().toUpperCase().replaceAll("-", "_");
    if (allowed.has(normalized)) return normalized;
  }
  return null;
};

const canonicalize = (value: unknown, depth = 0): unknown => {
  if (depth > 12 || value === null || typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (Array.isArray(value)) return value.map(item => canonicalize(item, depth + 1));
  if (!isRecord(value)) return String(value);
  return Object.fromEntries(Object.keys(value).sort()
    .filter(key => value[key] !== undefined)
    .map(key => [key, canonicalize(value[key], depth + 1)]));
};

/** Opaque equality key only; raw request material never enters telemetry state or the RPC view. */
export const requestFingerprint = (item: ToolCallTimelineItem): string | null => {
  const detail: unknown = item.detail;
  if (!isRecord(detail)) return null;
  const type = detailTypeOf(item);
  const fields = type === "shell" ? ["command", "cwd"]
    : type === "read" ? ["filePath", "offset", "limit"]
      : type === "write" ? ["filePath", "content"]
        : type === "edit" ? ["filePath", "oldText", "newText"]
          : type === "search" ? ["query", "path", "glob", "pattern"]
            : ["input", "arguments", "request"];
  const request = Object.fromEntries(fields.filter(field => detail[field] !== undefined)
    .map(field => [field, detail[field]]));
  if (Object.keys(request).length === 0) return null;
  const serialized = JSON.stringify(canonicalize({ name: item.name.trim().toLowerCase(), type, request }));
  if (Buffer.byteLength(serialized, "utf8") > MAX_REQUEST_FINGERPRINT_BYTES) return null;
  return hash("tool-request", serialized);
};

export const remediationFor = (category: ToolOutcomeCategory): ToolRemediation => {
  switch (category) {
    case "process-spawn-enoent": return "verify-path-or-binary";
    case "timeout": return "bounded-idempotent-retry";
    case "permission": return "obtain-permission";
    case "network": return "inspect-network";
    case "infrastructure-unknown": return "inspect-infrastructure";
    case "schema": return "refresh-schema";
    case "route-drift": return "refresh-route";
    case "invalid-record": return "refresh-record";
    case "capability-gap": return "restore-capability";
    case "revision-conflict": return "refresh-revision";
    case "execution-unknown": return "inspect-durable-state";
    case "tool-rejection-other": return "inspect-tool-rejection";
    case "nonzero-exit": return "handle-exit-explicitly";
  }
};

export function classifyToolFailure(item: AgentTimelineItem): ToolOutcomeClassification | null {
  if (item.type !== "tool_call") return null;
  const code = exitCode(item);
  const text = errorText([item.error, outputOf(item)]).toLowerCase();
  const structuredCode = safeCode(item);
  const explicitFailure = item.status === "failed" || outputIsError(item);
  if (explicitFailure && /enoent|no such file or directory|failed to create unified exec process|createprocess.*error 2/.test(text)) {
    return { outcomeClass: "infrastructure-failure", category: "process-spawn-enoent", code: null, classified: true };
  }
  if (explicitFailure && /timed?\s*out|timeout|deadline exceeded|etimedout/.test(text)) {
    return { outcomeClass: "infrastructure-failure", category: "timeout", code: null, classified: true };
  }
  if (explicitFailure && /permission denied|not permitted|sandbox|eacces|eperm/.test(text)) {
    return { outcomeClass: "infrastructure-failure", category: "permission", code: null, classified: true };
  }
  if (explicitFailure && /enotfound|econnrefused|econnreset|network|dns|socket|fetch failed/.test(text)) {
    return { outcomeClass: "infrastructure-failure", category: "network", code: null, classified: true };
  }
  if (outputIsError(item) || structuredCode !== null
    || (safeToolName(item) === "mcp" && /schema|validation|invalid (request|argument|input)|parse error/.test(text))) {
    const category: ToolOutcomeCategory = structuredCode === "ROUTE_DRIFT" ? "route-drift"
      : structuredCode === "INVALID_RECORD" ? "invalid-record"
        : structuredCode === "CAPABILITY_GAP" ? "capability-gap"
          : structuredCode === "REVISION_CONFLICT" ? "revision-conflict"
            : structuredCode === "EXECUTION_UNKNOWN" ? "execution-unknown"
              : /schema|validation|invalid (request|argument|input)|parse error/.test(text) ? "schema"
                : "tool-rejection-other";
    return { outcomeClass: "tool-rejection", category, code: structuredCode,
      classified: category !== "tool-rejection-other" };
  }
  if (item.status === "failed") {
    return { outcomeClass: "infrastructure-failure", category: "infrastructure-unknown", code: null, classified: false };
  }
  if (code !== null && code !== 0) {
    return { outcomeClass: "command-nonzero", category: "nonzero-exit", code: null, classified: true };
  }
  return null;
}

const validLegacyV1 = (value: unknown): value is Record<string, unknown> => {
  if (!isRecord(value) || value.schemaVersion !== 1 || !isRecord(value.totals)) return false;
  const totals = value.totals;
  return [totals.turnsObserved, totals.failedCalls, totals.recoveredCalls, totals.evidenceGaps].every(count)
    && Array.isArray(value.processedTurns) && value.processedTurns.every(digest)
    && Array.isArray(value.processedCalls) && value.processedCalls.every(digest)
    && isRecord(value.active);
};
const migrateLegacyV1 = (value: Record<string, unknown>, at: Date): ToolFailureTelemetryState => {
  const totals = value.totals as Record<string, number>;
  const active = Object.fromEntries(Object.entries(value.active as Record<string, unknown>).filter(([agentKey, row]) =>
    digest(agentKey) && isRecord(row) && digest(row.turnKey) && typeof row.provider === "string" && validTime(row.startedAt))) as Record<string, ActiveTurn>;
  const migratedAt = at.toISOString();
  return {
    schemaVersion: 2, startedAt: migratedAt, updatedAt: migratedAt, totals: emptyCounters(),
    byCategory: {}, byTool: {}, byProvider: {}, recent: [], gaps: [], hourBuckets: [],
    legacy: { migratedAt, turnsObserved: totals.turnsObserved, failedCalls: totals.failedCalls,
      recoveredCalls: totals.recoveredCalls, evidenceGaps: totals.evidenceGaps },
    processedTurns: (value.processedTurns as string[]).slice(-MAX_PROCESSED),
    processedCalls: (value.processedCalls as string[]).slice(-MAX_PROCESSED), active,
  };
};
const validState = (value: unknown): value is ToolFailureTelemetryState => {
  if (!isRecord(value) || value.schemaVersion !== 2 || !validTime(value.startedAt) || !validTime(value.updatedAt)
    || !validCounters(value.totals) || !isRecord(value.byCategory) || !isRecord(value.byTool)
    || !Object.values(value.byTool).every(validBreakdown) || !isRecord(value.byProvider)
    || !Object.values(value.byProvider).every(validBreakdown)) return false;
  if (!Array.isArray(value.recent) || value.recent.length > MAX_RECENT || !value.recent.every(item =>
    isRecord(item) && digest(item.callKey) && digest(item.retryKey) && digest(item.agentKey)
    && digest(item.turnKey) && digest(item.toolKey) && validTime(item.observedAt)
    && (item.requestKey === null || digest(item.requestKey)) && typeof item.requestCycleClosed === "boolean"
    && typeof item.repeatedUnchanged === "boolean" && typeof item.remediation === "string"
    && remediationCodes.has(item.remediation as ToolRemediation))) return false;
  if (!Array.isArray(value.gaps) || value.gaps.length > MAX_GAPS || !value.gaps.every(item =>
    isRecord(item) && digest(item.gapKey) && digest(item.agentKey) && digest(item.turnKey) && validTime(item.observedAt))) return false;
  if (!Array.isArray(value.hourBuckets) || value.hourBuckets.length > MAX_HOUR_BUCKETS || !value.hourBuckets.every(item =>
    isRecord(item) && validTime(item.hourStart) && validCounters(item))) return false;
  if (value.legacy !== null && (!isRecord(value.legacy) || !validTime(value.legacy.migratedAt)
    || ![value.legacy.turnsObserved, value.legacy.failedCalls, value.legacy.recoveredCalls, value.legacy.evidenceGaps].every(count))) return false;
  return Array.isArray(value.processedTurns) && value.processedTurns.length <= MAX_PROCESSED && value.processedTurns.every(digest)
    && Array.isArray(value.processedCalls) && value.processedCalls.length <= MAX_PROCESSED && value.processedCalls.every(digest)
    && isRecord(value.active) && Object.entries(value.active).every(([agentKey, item]) =>
      digest(agentKey) && isRecord(item) && digest(item.turnKey) && typeof item.provider === "string" && validTime(item.startedAt));
};

/**
 * P3 added retry-hygiene evidence while retaining schemaVersion 2. Upgrade only
 * the fields that did not exist in the earlier v2 shape; explicitly invalid
 * values remain untouched and are rejected by validState.
 */
const upgradePreRetryHygieneV2 = (value: unknown): ToolFailureTelemetryState | null => {
  if (!isRecord(value) || value.schemaVersion !== 2) return null;
  const missing = (record: Record<string, unknown>, field: string) => record[field] === undefined;
  const breakdownNeedsUpgrade = (candidate: unknown) => isRecord(candidate)
    && Object.values(candidate).some(row => isRecord(row) && missing(row, "repeatedUnchanged"));
  const needsUpgrade = (isRecord(value.totals) && missing(value.totals, "repeatedUnchanged"))
    || breakdownNeedsUpgrade(value.byTool) || breakdownNeedsUpgrade(value.byProvider)
    || (Array.isArray(value.hourBuckets) && value.hourBuckets.some(row =>
      isRecord(row) && missing(row, "repeatedUnchanged")))
    || (Array.isArray(value.recent) && value.recent.some(row => isRecord(row)
      && ["requestKey", "requestCycleClosed", "repeatedUnchanged", "remediation"].some(field => missing(row, field))));
  if (!needsUpgrade) return null;

  const addRepeatedCount = (candidate: unknown): unknown => isRecord(candidate)
    ? { ...candidate, repeatedUnchanged: candidate.repeatedUnchanged === undefined ? 0 : candidate.repeatedUnchanged }
    : candidate;
  const upgradeBreakdowns = (candidate: unknown): unknown => isRecord(candidate)
    ? Object.fromEntries(Object.entries(candidate).map(([key, row]) => [key, addRepeatedCount(row)]))
    : candidate;
  const candidate: unknown = {
    ...value,
    totals: addRepeatedCount(value.totals),
    byTool: upgradeBreakdowns(value.byTool),
    byProvider: upgradeBreakdowns(value.byProvider),
    hourBuckets: Array.isArray(value.hourBuckets) ? value.hourBuckets.map(addRepeatedCount) : value.hourBuckets,
    recent: Array.isArray(value.recent) ? value.recent.map(row => {
      if (!isRecord(row)) return row;
      const category = row.category as ToolOutcomeCategory;
      return {
        ...row,
        requestKey: row.requestKey === undefined ? null : row.requestKey,
        requestCycleClosed: row.requestCycleClosed === undefined ? false : row.requestCycleClosed,
        repeatedUnchanged: row.repeatedUnchanged === undefined ? false : row.repeatedUnchanged,
        remediation: row.remediation === undefined ? remediationFor(category) : row.remediation,
      };
    }) : value.recent,
  };
  return validState(candidate) ? candidate : null;
};

export function readToolFailureTelemetry(stableRoot: string, migrationTime = new Date()): ToolFailureTelemetryState {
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
    if (validState(parsed)) return parsed;
    const upgradedV2 = upgradePreRetryHygieneV2(parsed);
    if (upgradedV2 !== null) return upgradedV2;
    if (validLegacyV1(parsed)) return migrateLegacyV1(parsed, migrationTime);
    throw new Error("invalid");
  } catch {
    throw new Error("invalid tool failure telemetry");
  }
}

const unavailableView = (status: "not-recorded" | "unavailable",
  reason: "not-recorded" | "invalid-state"): GetToolFailureTelemetryResult => ({
  schemaVersion: 2, status, startedAt: null, updatedAt: null, totals: null, windows: null, legacy: null,
  byCategory: [], byTool: [], byProvider: [], recent: [], recurringPatterns: [], gaps: [],
  omitted: { recent: 0, gaps: 0 }, reason,
});
const sumWindow = (state: ToolFailureTelemetryState, hours: number, to: Date) => {
  const from = new Date(to.getTime() - hours * 60 * 60 * 1000);
  const totals = emptyCounters();
  for (const bucket of state.hourBuckets) {
    const bucketTime = Date.parse(bucket.hourStart);
    if (bucketTime < from.getTime() || bucketTime > to.getTime()) continue;
    for (const field of counterFields) totals[field] += bucket[field];
  }
  return { from: from.toISOString(), to: to.toISOString(), ...totals };
};

/** Bounded, read-only projection. Internal identities and correlation hashes never cross the RPC boundary. */
export function readToolFailureTelemetryView(stableRoot: string, viewTime = new Date()): GetToolFailureTelemetryResult {
  let state: ToolFailureTelemetryState;
  try {
    state = readToolFailureTelemetry(stableRoot);
  } catch (error) {
    return (error as Error).message === "tool failure telemetry not found"
      ? unavailableView("not-recorded", "not-recorded")
      : unavailableView("unavailable", "invalid-state");
  }
  const recent = state.recent.slice(-20).reverse().map(entry => ({
    observedAt: entry.observedAt, provider: entry.provider, tool: entry.tool,
    outcomeClass: entry.outcomeClass, category: entry.category, code: entry.code,
    exactRecovery: entry.exactRecovery, laterSuccessHint: entry.laterSuccessHint,
    repeatedUnchanged: entry.repeatedUnchanged, remediation: entry.remediation, outcome: entry.outcome,
  }));
  const patterns = new Map<string, { tool: string; category: ToolOutcomeCategory; count: number; remediation: ToolRemediation }>();
  for (const entry of state.recent) {
    if (!entry.repeatedUnchanged) continue;
    const key = `${entry.tool}\0${entry.category}`;
    const pattern = patterns.get(key) ?? { tool: entry.tool, category: entry.category, count: 0, remediation: entry.remediation };
    pattern.count++;
    patterns.set(key, pattern);
  }
  const gaps = state.gaps.slice(-20).reverse().map(entry => ({
    observedAt: entry.observedAt, provider: entry.provider, reason: entry.reason, outcome: entry.outcome,
  }));
  const projected = {
    schemaVersion: 2 as const, status: "available" as const, startedAt: state.startedAt, updatedAt: state.updatedAt,
    totals: state.totals, windows: { last24Hours: sumWindow(state, 24, viewTime), last7Days: sumWindow(state, 168, viewTime) },
    legacy: state.legacy,
    byCategory: Object.entries(state.byCategory).map(([category, value]) => ({ category, count: value ?? 0 }))
      .sort((a, b) => b.count - a.count),
    byTool: Object.entries(state.byTool).map(([tool, counts]) => ({ tool, ...counts }))
      .sort((a, b) => b.infrastructureFailures - a.infrastructureFailures || b.toolRejections - a.toolRejections
        || b.commandNonzero - a.commandNonzero || a.tool.localeCompare(b.tool)).slice(0, 8),
    byProvider: Object.entries(state.byProvider).map(([provider, counts]) => ({ provider, ...counts }))
      .sort((a, b) => b.infrastructureFailures - a.infrastructureFailures || b.toolRejections - a.toolRejections
        || b.commandNonzero - a.commandNonzero || a.provider.localeCompare(b.provider)).slice(0, 8),
    recent,
    recurringPatterns: [...patterns.values()].sort((a, b) => b.count - a.count
      || a.tool.localeCompare(b.tool) || a.category.localeCompare(b.category)).slice(0, 8),
    gaps,
    omitted: { recent: Math.max(0, state.recent.length - recent.length), gaps: Math.max(0, state.gaps.length - gaps.length) },
    reason: null,
  };
  const parsed = ToolFailureTelemetryView.safeParse(projected);
  return parsed.success ? parsed.data : unavailableView("unavailable", "invalid-state");
}

function initialState(now: Date): ToolFailureTelemetryState {
  const startedAt = now.toISOString();
  return { schemaVersion: 2, startedAt, updatedAt: startedAt, totals: emptyCounters(), byCategory: {}, byTool: {},
    byProvider: {}, recent: [], gaps: [], hourBuckets: [], legacy: null,
    processedTurns: [], processedCalls: [], active: {} };
}
const retryReference = (item: ToolCallTimelineItem): string | null => {
  const metadata = item.metadata;
  if (!isRecord(metadata)) return null;
  for (const key of ["retryOfCallId", "retry_of_call_id", "retryOf"]) {
    if (typeof metadata[key] === "string" && metadata[key].length > 0) return metadata[key];
  }
  return null;
};

export function createToolFailureTelemetry(options: { stableRoot: string; now?: () => Date; uuid?: () => string }) {
  const now = options.now ?? (() => new Date());
  const uuid = options.uuid ?? randomUUID;
  let state: ToolFailureTelemetryState;
  const loadedAt = now();
  try {
    state = readToolFailureTelemetry(options.stableRoot, loadedAt);
  } catch (error) {
    if ((error as Error).message !== "tool failure telemetry not found") throw error;
    state = initialState(loadedAt);
  }
  const currentBucket = (at: Date) => {
    const hourStart = new Date(at);
    hourStart.setUTCMinutes(0, 0, 0);
    const key = hourStart.toISOString();
    let bucket = state.hourBuckets.find(item => item.hourStart === key);
    if (!bucket) {
      bucket = { hourStart: key, ...emptyCounters() };
      state.hourBuckets.push(bucket);
      state.hourBuckets.sort((a, b) => a.hourStart.localeCompare(b.hourStart));
      state.hourBuckets = state.hourBuckets.slice(-MAX_HOUR_BUCKETS);
    }
    return bucket;
  };
  const persist = () => {
    state.updatedAt = now().toISOString();
    writePrivate(options.stableRoot, TOOL_FAILURE_TELEMETRY_FILE, `${JSON.stringify(state, null, 2)}\n`, uuid);
  };
  const providerBucket = (provider: string) => state.byProvider[provider] ??= emptyBreakdown();
  const toolBucket = (tool: string) => state.byTool[tool] ??= emptyBreakdown();
  const increment = (field: keyof Counters, at: Date) => {
    state.totals[field]++;
    currentBucket(at)[field]++;
  };
  const incrementBreakdown = (provider: string, tool: string, field: keyof Breakdown) => {
    providerBucket(provider)[field]++;
    toolBucket(tool)[field]++;
  };
  const addGap = (agentKey: string, turnKey: string, provider: string, reason: TelemetryGapReason,
    outcome: GapEntry["outcome"]) => {
    const gapKey = hash("gap", turnKey, reason);
    if (state.gaps.some(gap => gap.gapKey === gapKey)) return;
    const at = now();
    increment("evidenceGaps", at);
    state.gaps.push({ gapKey, agentKey, turnKey, observedAt: at.toISOString(), provider, reason, outcome });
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
  const recordSuccess = (item: ToolCallTimelineItem, agentKey: string, toolKey: string, at: Date) => {
    const requestKey = requestFingerprint(item);
    if (requestKey !== null) {
      for (const entry of state.recent) {
        if (entry.agentKey === agentKey && entry.requestKey === requestKey) entry.requestCycleClosed = true;
      }
    }
    const retryOf = retryReference(item);
    const exact = retryOf === null ? null : [...state.recent].reverse().find(entry =>
      entry.agentKey === agentKey && entry.retryKey === hash("retry-call", agentKey, retryOf) && !entry.exactRecovery);
    if (exact) {
      exact.exactRecovery = true;
      exact.requestCycleClosed = true;
      if (exact.requestKey !== null) {
        for (const entry of state.recent) {
          if (entry.agentKey === agentKey && entry.requestKey === exact.requestKey) entry.requestCycleClosed = true;
        }
      }
      increment("exactRecoveries", at);
      incrementBreakdown(exact.provider, exact.tool, "exactRecoveries");
      return;
    }
    const hint = [...state.recent].reverse().find(entry => entry.agentKey === agentKey && entry.toolKey === toolKey
      && !entry.exactRecovery && !entry.laterSuccessHint
      && at.getTime() - Date.parse(entry.observedAt) >= 0
      && at.getTime() - Date.parse(entry.observedAt) <= LATER_SUCCESS_WINDOW_MS);
    if (hint) {
      hint.laterSuccessHint = true;
      increment("laterSuccessHints", at);
      incrementBreakdown(hint.provider, hint.tool, "laterSuccessHints");
    }
  };
  const recordTurnEnd = (event: TurnEndedWithTimeline) => {
    const { agentKey, active } = finishActive(event.agent.id);
    const turnKey = event.turnId === null ? active?.turnKey ?? hash("turn", event.agent.id, uuid())
      : hash("turn", event.agent.id, event.turnId);
    if (state.processedTurns.includes(turnKey)) { persist(); return; }
    state.processedTurns.push(turnKey);
    state.processedTurns = state.processedTurns.slice(-MAX_PROCESSED);
    const at = now();
    increment("turnsObserved", at);
    const provider = safeProvider(event.agent.provider);
    let incidents = 0;
    for (const item of event.timeline) {
      if (item.type !== "tool_call" || item.status === "running") continue;
      const callKey = hash("call", turnKey, item.callId);
      if (state.processedCalls.includes(callKey)) continue;
      state.processedCalls.push(callKey);
      state.processedCalls = state.processedCalls.slice(-MAX_PROCESSED);
      const tool = safeToolName(item);
      const toolKey = toolIdentity(item);
      const requestKey = requestFingerprint(item);
      increment("totalCalls", at);
      incrementBreakdown(provider, tool, "totalCalls");
      const classification = classifyToolFailure(item);
      if (classification === null) {
        if (item.status === "completed") recordSuccess(item, agentKey, toolKey, at);
        continue;
      }
      incidents++;
      const counter = classification.outcomeClass === "infrastructure-failure" ? "infrastructureFailures"
        : classification.outcomeClass === "tool-rejection" ? "toolRejections" : "commandNonzero";
      increment(counter, at);
      incrementBreakdown(provider, tool, counter);
      if (!classification.classified) increment("unclassified", at);
      const repeatedUnchanged = requestKey !== null && [...state.recent].reverse().some(entry =>
        entry.agentKey === agentKey && entry.requestKey === requestKey && !entry.requestCycleClosed
        && at.getTime() - Date.parse(entry.observedAt) >= 0
        && at.getTime() - Date.parse(entry.observedAt) <= LATER_SUCCESS_WINDOW_MS);
      if (repeatedUnchanged) {
        increment("repeatedUnchanged", at);
        incrementBreakdown(provider, tool, "repeatedUnchanged");
      }
      state.byCategory[classification.category] = (state.byCategory[classification.category] ?? 0) + 1;
      state.recent.push({
        callKey, retryKey: hash("retry-call", agentKey, item.callId), agentKey, turnKey, toolKey,
        observedAt: at.toISOString(), provider, tool, outcomeClass: classification.outcomeClass,
        category: classification.category, code: classification.code, requestKey, requestCycleClosed: false,
        exactRecovery: false, laterSuccessHint: false, repeatedUnchanged,
        remediation: remediationFor(classification.category), outcome: event.outcome.kind,
      });
      state.recent = state.recent.slice(-MAX_RECENT);
    }
    if (event.outcome.kind === "failed" && incidents === 0) {
      addGap(agentKey, turnKey, provider, "failed-turn-without-failed-tool", "failed");
    }
    persist();
  };
  const recordHistoryGap = (event: Omit<TurnEndedWithTimeline, "timeline"> & { timeline?: AgentTimelineItem[] },
    reason: TurnHistoryGapReason) => {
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
