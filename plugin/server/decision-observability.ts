import { GetDecisionObservationsOutput } from "../shared/contracts.ts";
import type { DecisionObservationValue, GetRoutingObservationsResult } from "../shared/contracts.ts";
import type { SupervisionObservation } from "../shared/supervision.ts";
import { readWorkflowObservations } from "./runtime/workflow-observability.ts";

export function readDecisionObservations(stableRoot: string, routing: GetRoutingObservationsResult,
  supervision: SupervisionObservation[] | null) {
  const workflow = readWorkflowObservations(stableRoot);
  const observations: DecisionObservationValue[] = routing.observations.map(row => ({
    kind: "routing", id: row.requestId, updatedAt: row.updatedAt, state: row.state,
    jev: row.decisionReceiptSha256 || row.origin === "jev" || ["declined", "mismatch"].includes(row.state) ? "consulted"
      : row.jev === "not-consulted" || /^jev-(?:key-|config-|capability-|disabled|unconfigured|provider-)/.test(row.code ?? "") ? "not-consulted"
      : ["jev-request-failed", "jev-timeout", "jev-response-invalid"].includes(row.code ?? "") ? "failed" : "unknown",
    reason: row.code, receiptSha256: row.decisionReceiptSha256, mode: `${row.mode} / ${row.origin ?? "pending"}`,
    optionId: row.optionId, thinkingOptionId: row.thinkingOptionId, retention: "process",
  }));
  for (const row of workflow.observations) observations.push({
    kind: "workflow", id: row.requestId, updatedAt: row.assessedAt, state: row.status, jev: row.jev,
    reason: row.reason, receiptSha256: row.receiptSha256,
    mode: `${row.source} / ${row.decisionType}`, optionId: null, thinkingOptionId: null, retention: "daemon",
  });
  for (const row of (supervision ?? []).slice(0, 64)) observations.push({
    kind: "supervision", id: row.fingerprint, updatedAt: row.updatedAt, state: row.state,
    jev: row.lastAssessment ? "consulted" : row.reason?.startsWith("jev-") && row.assessmentsUsed > 0 ? "failed"
      : row.assessmentsUsed > 0 ? "unknown" : "not-consulted",
    reason: row.reason && /^[a-zA-Z0-9,:._-]{1,400}$/.test(row.reason) ? row.reason : null,
    receiptSha256: null, mode: row.route?.mode ?? null, optionId: null, thinkingOptionId: null, retention: "daemon",
  });
  observations.sort((left, right) => Date.parse(right.updatedAt) - Date.parse(left.updatedAt));
  return GetDecisionObservationsOutput.parse({
    schemaVersion: 1, processStartedAt: routing.processStartedAt,
    sources: [
      { kind: "routing", status: "available", omitted: 0 },
      { kind: "workflow", status: workflow.status, omitted: 0 },
      { kind: "supervision", status: supervision === null ? "unavailable" : "available", omitted: Math.max(0, (supervision?.length ?? 0) - 64) },
    ],
    observations,
  });
}
