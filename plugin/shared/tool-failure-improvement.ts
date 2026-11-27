import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";
import { Target, Time } from "./contracts.ts";
import { ToolOutcomeCategory } from "./tool-failure-telemetry.ts";

const Count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);

export const ToolImprovementTemplate = z.enum([
  "verify-execution-prerequisites",
  "correct-request-contract",
  "refresh-durable-state",
  "restore-capability-or-authority",
  "stabilize-network-or-infrastructure",
  "handle-command-outcome",
  "insufficient-evidence",
]);

export const ToolImprovementStatus = z.enum([
  "proposed", "approved", "implemented", "verified", "ineffective", "dismissed",
]);

export const ToolImprovementEligibility = z.object({
  eligible: z.boolean(),
  reason: z.enum([
    "failure-rate", "repeated-unchanged", "recurring-pattern",
    "insufficient-sample", "no-signal", "evidence-incomplete", "telemetry-unavailable",
  ]),
  detail: z.string().min(1).max(240),
}).strict();

export const ToolImprovementCandidate = z.object({
  id: z.string().uuid(),
  createdAt: Time,
  updatedAt: Time,
  status: ToolImprovementStatus,
  stale: z.boolean(),
  template: ToolImprovementTemplate,
  confidence: z.number().min(0).max(1),
  tool: z.string().min(1).max(64).nullable(),
  category: ToolOutcomeCategory.nullable(),
  occurrences: Count,
  repeatedUnchanged: Count,
  evidenceGaps: Count,
}).strict();

export const GetToolFailureImprovementInput = z.object({
  schemaVersion: z.literal(1),
  target: Target,
}).strict();
export const GetToolFailureImprovementOutput = z.object({
  schemaVersion: z.literal(1),
  eligibility: ToolImprovementEligibility,
  candidate: ToolImprovementCandidate.nullable(),
}).strict();

export const AnalyzeToolFailuresInput = z.object({
  schemaVersion: z.literal(1),
  target: Target,
  expectedEvidenceUpdatedAt: Time,
}).strict();
export const AnalyzeToolFailuresOutput = z.object({
  schemaVersion: z.literal(1),
  candidate: ToolImprovementCandidate,
}).strict();

export const UpdateToolImprovementInput = z.object({
  schemaVersion: z.literal(1),
  target: Target,
  candidateId: z.string().uuid(),
  expectedUpdatedAt: Time,
  action: z.enum(["approve", "dismiss", "mark-implemented", "mark-verified", "mark-ineffective"]),
}).strict();
export const UpdateToolImprovementOutput = z.object({
  schemaVersion: z.literal(1),
  candidate: ToolImprovementCandidate,
}).strict();

export const getToolFailureImprovement = defineRpc({
  name: "get-tool-failure-improvement",
  input: GetToolFailureImprovementInput,
  output: GetToolFailureImprovementOutput,
});
export const analyzeToolFailures = defineRpc({
  name: "analyze-tool-failures",
  input: AnalyzeToolFailuresInput,
  output: AnalyzeToolFailuresOutput,
});
export const updateToolImprovement = defineRpc({
  name: "update-tool-improvement",
  input: UpdateToolImprovementInput,
  output: UpdateToolImprovementOutput,
});

export type GetToolFailureImprovementRequest = z.infer<typeof GetToolFailureImprovementInput>;
export type GetToolFailureImprovementResult = z.infer<typeof GetToolFailureImprovementOutput>;
export type AnalyzeToolFailuresRequest = z.infer<typeof AnalyzeToolFailuresInput>;
export type AnalyzeToolFailuresResult = z.infer<typeof AnalyzeToolFailuresOutput>;
export type UpdateToolImprovementRequest = z.infer<typeof UpdateToolImprovementInput>;
export type UpdateToolImprovementResult = z.infer<typeof UpdateToolImprovementOutput>;
export type ToolImprovementCandidateValue = z.infer<typeof ToolImprovementCandidate>;
export type ToolImprovementEligibilityValue = z.infer<typeof ToolImprovementEligibility>;
export type ToolImprovementTemplateValue = z.infer<typeof ToolImprovementTemplate>;
