import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";
import { Target, Time } from "./contracts.ts";

export const ToolOutcomeClass = z.enum([
  "infrastructure-failure", "tool-rejection", "command-nonzero",
]);

export const ToolOutcomeCategory = z.enum([
  "process-spawn-enoent", "timeout", "permission", "network", "infrastructure-unknown",
  "schema", "route-drift", "invalid-record", "capability-gap", "revision-conflict",
  "execution-unknown", "tool-rejection-other", "nonzero-exit",
]);

export const ToolFailureGapReason = z.enum([
  "aborted", "missing-turn-id", "history-unavailable", "timeout",
  "history-rejected", "foreign-agent", "page-error", "page-reset",
  "stale-cursor", "page-gap", "invalid-bounds", "oversized-page",
  "turn-not-found", "truncated-start", "truncated-end", "unknown-boundary",
  "discontinuous-turn", "agent-closed-before-turn-end",
  "observer-restarted-before-turn-end", "turn-started-before-prior-end",
  "failed-turn-without-failed-tool",
]);

const Count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const Provider = z.string().min(1).max(128);
const Tool = z.string().min(1).max(64);
const Counters = z.object({
  turnsObserved: Count,
  totalCalls: Count,
  infrastructureFailures: Count,
  toolRejections: Count,
  commandNonzero: Count,
  exactRecoveries: Count,
  laterSuccessHints: Count,
  evidenceGaps: Count,
  unclassified: Count,
}).strict();
const Window = Counters.extend({ from: Time, to: Time }).strict();
const Breakdown = z.object({
  totalCalls: Count,
  infrastructureFailures: Count,
  toolRejections: Count,
  commandNonzero: Count,
  exactRecoveries: Count,
  laterSuccessHints: Count,
}).strict();

export const ToolFailureTelemetryView = z.object({
  schemaVersion: z.literal(2),
  status: z.enum(["available", "not-recorded", "unavailable"]),
  startedAt: Time.nullable(),
  updatedAt: Time.nullable(),
  totals: Counters.nullable(),
  windows: z.object({ last24Hours: Window, last7Days: Window }).strict().nullable(),
  legacy: z.object({
    migratedAt: Time,
    turnsObserved: Count,
    failedCalls: Count,
    recoveredCalls: Count,
    evidenceGaps: Count,
  }).strict().nullable(),
  byCategory: z.array(z.object({ category: ToolOutcomeCategory, count: Count }).strict()).max(13),
  byTool: z.array(z.object({ tool: Tool }).merge(Breakdown).strict()).max(8),
  byProvider: z.array(z.object({ provider: Provider }).merge(Breakdown).strict()).max(8),
  recent: z.array(z.object({
    observedAt: Time,
    provider: Provider,
    tool: Tool,
    outcomeClass: ToolOutcomeClass,
    category: ToolOutcomeCategory,
    code: z.string().min(1).max(64).nullable(),
    exactRecovery: z.boolean(),
    laterSuccessHint: z.boolean(),
    outcome: z.enum(["completed", "failed", "canceled"]),
  }).strict()).max(20),
  gaps: z.array(z.object({
    observedAt: Time,
    provider: Provider,
    reason: ToolFailureGapReason,
    outcome: z.enum(["completed", "failed", "canceled", "unknown"]),
  }).strict()).max(20),
  omitted: z.object({ recent: Count, gaps: Count }).strict(),
  reason: z.enum(["not-recorded", "invalid-state"]).nullable(),
}).strict();

export const GetToolFailureTelemetryInput = z.object({
  schemaVersion: z.literal(1),
  target: Target,
}).strict();

export const getToolFailureTelemetry = defineRpc({
  name: "get-tool-failure-telemetry",
  input: GetToolFailureTelemetryInput,
  output: ToolFailureTelemetryView,
});

export type GetToolFailureTelemetryRequest = z.infer<typeof GetToolFailureTelemetryInput>;
export type GetToolFailureTelemetryResult = z.infer<typeof ToolFailureTelemetryView>;
