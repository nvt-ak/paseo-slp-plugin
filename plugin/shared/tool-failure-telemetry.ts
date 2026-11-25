import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";
import { Target, Time } from "./contracts.ts";

export const ToolFailureCategory = z.enum([
  "process-spawn-enoent", "nonzero-exit", "timeout", "permission",
  "network", "schema", "unknown",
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

export const ToolFailureTelemetryView = z.object({
  schemaVersion: z.literal(1),
  status: z.enum(["available", "not-recorded", "unavailable"]),
  updatedAt: Time.nullable(),
  totals: z.object({
    turnsObserved: Count,
    failedCalls: Count,
    recoveredCalls: Count,
    evidenceGaps: Count,
  }).strict().nullable(),
  byCategory: z.array(z.object({ category: ToolFailureCategory, count: Count }).strict()).max(7),
  byTool: z.array(z.object({ tool: Tool, failedCalls: Count, recoveredCalls: Count }).strict()).max(8),
  recent: z.array(z.object({
    observedAt: Time,
    provider: Provider,
    tool: Tool,
    category: ToolFailureCategory,
    recovered: z.boolean(),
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
