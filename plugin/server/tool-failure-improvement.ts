import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  AnalyzeToolFailuresInput,
  ToolImprovementCandidate,
  ToolImprovementTemplate,
  UpdateToolImprovementInput,
  type AnalyzeToolFailuresResult,
  type GetToolFailureImprovementResult,
  type ToolImprovementCandidateValue,
  type ToolImprovementEligibilityValue,
  type ToolImprovementTemplateValue,
  type UpdateToolImprovementResult,
} from "../shared/tool-failure-improvement.ts";
import type { GetToolFailureTelemetryResult } from "../shared/tool-failure-telemetry.ts";
import { OperationConflict } from "../shared/contracts.ts";
import { askJevDecision, resolveToolAnalysis } from "./jev.ts";
import { writePrivate } from "./state-store.ts";
import { readToolFailureTelemetryView } from "./tool-failure-telemetry.ts";

export const TOOL_FAILURE_IMPROVEMENTS_FILE = join("state", "tool-failure-improvements.json");
const MAX_FILE_BYTES = 256 * 1024;
const MAX_CANDIDATES = 20;

type StoredCandidate = Omit<ToolImprovementCandidateValue, "stale"> & { evidenceDigest: string };
interface ImprovementState { schemaVersion: 1; candidates: StoredCandidate[] }

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const sha256 = (value: string) => createHash("sha256").update(value, "utf8").digest("hex");
const validTime = (value: unknown) => typeof value === "string" && Number.isFinite(Date.parse(value));
const validDigest = (value: unknown) => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);

const templateCriteria: Record<ToolImprovementTemplateValue, string> = {
  "verify-execution-prerequisites": "Failures indicate paths, working directories, executables, or required local prerequisites should be verified before the tool call.",
  "correct-request-contract": "Failures indicate tool schema or request construction should be corrected and validated before dispatch.",
  "refresh-durable-state": "Failures indicate stale route, record, revision, or durable state should be reread before another mutation.",
  "restore-capability-or-authority": "Failures indicate a missing capability or permission must be restored or explicitly obtained before retrying.",
  "stabilize-network-or-infrastructure": "Failures indicate network, timeout, or host infrastructure prerequisites need a bounded readiness check.",
  "handle-command-outcome": "Failures indicate command exit semantics should be handled explicitly instead of treating every non-zero result as infrastructure failure.",
  "insufficient-evidence": "The bounded evidence does not support a durable change; collect more trustworthy observations first.",
};

const storedCandidate = (value: unknown): value is StoredCandidate => {
  if (!isRecord(value) || !validDigest(value.evidenceDigest)) return false;
  const { evidenceDigest: _digest, stale: _stale, ...publicFields } = value;
  return ToolImprovementCandidate.safeParse({ ...publicFields, stale: false }).success;
};
const validState = (value: unknown): value is ImprovementState => isRecord(value)
  && value.schemaVersion === 1 && Array.isArray(value.candidates)
  && value.candidates.length <= MAX_CANDIDATES && value.candidates.every(storedCandidate);

const readState = (stableRoot: string): ImprovementState => {
  const file = join(stableRoot, TOOL_FAILURE_IMPROVEMENTS_FILE);
  let raw: string;
  try { raw = readFileSync(file, "utf8"); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { schemaVersion: 1, candidates: [] };
    throw error;
  }
  if (Buffer.byteLength(raw, "utf8") > MAX_FILE_BYTES) throw new Error("invalid tool improvement state");
  try {
    const parsed: unknown = JSON.parse(raw);
    if (validState(parsed)) return parsed;
  } catch { /* normalized below */ }
  throw new Error("invalid tool improvement state");
};

const stableWindowEvidence = (window: NonNullable<GetToolFailureTelemetryResult["windows"]>["last24Hours"]) => {
  const { from: _from, to: _to, ...counters } = window;
  return counters;
};
const evidenceMaterial = (view: GetToolFailureTelemetryResult) => ({
  updatedAt: view.updatedAt,
  windows: view.windows === null ? null : {
    last24Hours: stableWindowEvidence(view.windows.last24Hours),
    last7Days: stableWindowEvidence(view.windows.last7Days),
  },
  byCategory: view.byCategory,
  byTool: view.byTool,
  recurringPatterns: view.recurringPatterns,
  gaps: view.gaps.map(row => ({ reason: row.reason, outcome: row.outcome })),
});
const evidenceDigest = (view: GetToolFailureTelemetryResult) => sha256(JSON.stringify(evidenceMaterial(view)));

export const improvementEligibility = (view: GetToolFailureTelemetryResult): ToolImprovementEligibilityValue => {
  if (view.status !== "available" || view.windows === null) return {
    eligible: false, reason: "telemetry-unavailable", detail: "A valid v2 telemetry snapshot is required before AI analysis.",
  };
  const day = view.windows.last24Hours;
  if (day.repeatedUnchanged >= 2) return {
    eligible: true, reason: "repeated-unchanged", detail: `${day.repeatedUnchanged} unchanged failed requests repeated in the last 24 hours.`,
  };
  const recentPatterns = new Map<string, number>();
  for (const row of view.recent) {
    const key = `${row.tool}\0${row.category}`;
    recentPatterns.set(key, (recentPatterns.get(key) ?? 0) + 1);
  }
  if ([...recentPatterns.values()].some(count => count >= 3)) return {
    eligible: true, reason: "recurring-pattern", detail: "The same tool and failure category occurred at least three times in recent bounded evidence.",
  };
  if (day.evidenceGaps > 0 && (day.totalCalls === 0 || day.evidenceGaps * 2 >= Math.max(1, day.turnsObserved))) return {
    eligible: false, reason: "evidence-incomplete", detail: "Coverage gaps are too large for a rate-based durable improvement assessment.",
  };
  if (day.totalCalls >= 20 && day.infrastructureFailures * 10 >= day.totalCalls) return {
    eligible: true, reason: "failure-rate", detail: `${day.infrastructureFailures} infrastructure failures across ${day.totalCalls} calls in the last 24 hours.`,
  };
  if (day.totalCalls < 20) return {
    eligible: false, reason: "insufficient-sample", detail: `${day.totalCalls} calls observed; 20 are required unless a repeat threshold is reached.`,
  };
  return { eligible: false, reason: "no-signal", detail: "No bounded failure pattern currently reaches the analysis threshold." };
};

const dominantPattern = (view: GetToolFailureTelemetryResult) => {
  const grouped = new Map<string, { tool: string; category: GetToolFailureTelemetryResult["recent"][number]["category"]; count: number }>();
  for (const row of view.recent) {
    const key = `${row.tool}\0${row.category}`;
    const current = grouped.get(key) ?? { tool: row.tool, category: row.category, count: 0 };
    current.count++;
    grouped.set(key, current);
  }
  return [...grouped.values()].sort((a, b) => b.count - a.count || a.tool.localeCompare(b.tool))[0] ?? null;
};

const publicCandidate = (candidate: StoredCandidate, currentDigest: string | null): ToolImprovementCandidateValue => {
  const { evidenceDigest: digest, ...fields } = candidate;
  return { ...fields, stale: currentDigest !== null && digest !== currentDigest };
};

const parsedChoice = (answer: unknown): { choice: ToolImprovementTemplateValue; confidence: number } | null => {
  if (!isRecord(answer) || answer.type !== "choice" || !ToolImprovementTemplate.safeParse(answer.choice).success
    || typeof answer.confidence !== "number" || !Number.isFinite(answer.confidence)
    || answer.confidence < 0 || answer.confidence > 1 || !isRecord(answer.probabilities)) return null;
  const probabilityRecord = answer.probabilities;
  const choices = ToolImprovementTemplate.options;
  const probabilities = choices.map(choice => probabilityRecord[choice]);
  if (probabilities.some(value => typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1)) return null;
  const numericProbabilities = probabilities as number[];
  const sum = numericProbabilities.reduce((total, value) => total + value, 0);
  if (Math.abs(sum - 1) > 0.01) return null;
  const selected = probabilityRecord[answer.choice as string] as number;
  if (numericProbabilities.filter(value => value >= selected).length !== 1) return null;
  return { choice: answer.choice as ToolImprovementTemplateValue, confidence: answer.confidence };
};

export function createToolFailureImprovement(options: {
  now?: () => Date;
  uuid?: () => string;
  fetchImpl?: typeof fetch;
} = {}) {
  const now = options.now ?? (() => new Date());
  const uuid = options.uuid ?? randomUUID;
  const analyzing = new Set<string>();
  const persist = (stableRoot: string, state: ImprovementState) =>
    writePrivate(stableRoot, TOOL_FAILURE_IMPROVEMENTS_FILE, `${JSON.stringify(state, null, 2)}\n`, uuid);

  const get = (stableRoot: string): GetToolFailureImprovementResult => {
    const telemetry = readToolFailureTelemetryView(stableRoot, now());
    const digest = telemetry.status === "available" ? evidenceDigest(telemetry) : null;
    const state = readState(stableRoot);
    const latest = state.candidates.at(-1) ?? null;
    return { schemaVersion: 1, eligibility: improvementEligibility(telemetry),
      candidate: latest === null ? null : publicCandidate(latest, digest) };
  };

  const analyze = async (stableRoot: string, input: unknown): Promise<AnalyzeToolFailuresResult> => {
    const parsed = AnalyzeToolFailuresInput.safeParse(input);
    if (!parsed.success) throw new OperationConflict("INVALID_REQUEST", `invalid analyze-tool-failures input: ${parsed.error.issues[0]?.message ?? "schema"}`);
    if (analyzing.has(stableRoot)) throw new OperationConflict("BUSY", "tool failure analysis is already running for this daemon home");
    analyzing.add(stableRoot);
    try {
      const telemetry = readToolFailureTelemetryView(stableRoot, now());
      const eligibility = improvementEligibility(telemetry);
      if (telemetry.status !== "available" || telemetry.updatedAt === null || telemetry.windows === null) {
        throw new OperationConflict("INVALID_REQUEST", "tool telemetry is unavailable for analysis");
      }
      if (telemetry.updatedAt !== parsed.data.expectedEvidenceUpdatedAt) {
        throw new OperationConflict("IDEMPOTENCY_CONFLICT", "tool telemetry changed before analysis started — refresh and retry");
      }
      if (!eligibility.eligible) throw new OperationConflict("INVALID_REQUEST", eligibility.detail);
      const gate = resolveToolAnalysis(stableRoot);
      if (!gate.ok) throw new OperationConflict("INVALID_REQUEST", `Jev analysis unavailable: ${gate.reason}`);
      const request = {
        state: evidenceMaterial(telemetry),
        questions: { improvement: {
          type: "choice",
          instructions: "Select the single safest durable improvement supported by the bounded telemetry. Prefer insufficient-evidence when the evidence cannot support a durable change. Never infer raw commands, paths, credentials, or repository content.",
          criteria: templateCriteria,
        } },
      };
      const envelope = await askJevDecision(gate.provider, gate.authorization, request,
        { fetchImpl: options.fetchImpl, timeoutMs: 10_000 });
      if (!(envelope.model === gate.provider.model || envelope.model.startsWith(`${gate.provider.model}-`))) {
        throw new OperationConflict("IO_FAILURE", "Jev analysis response model does not match the configured model pin");
      }
      const choice = parsedChoice(envelope.answers.improvement);
      if (choice === null) throw new OperationConflict("IO_FAILURE", "Jev analysis returned an invalid structured answer");
      const pattern = dominantPattern(telemetry);
      const stamp = now().toISOString();
      const candidate: StoredCandidate = {
        id: uuid(), createdAt: stamp, updatedAt: stamp, status: "proposed",
        evidenceDigest: evidenceDigest(telemetry), template: choice.choice, confidence: choice.confidence,
        tool: pattern?.tool ?? null, category: pattern?.category ?? null,
        occurrences: pattern?.count ?? 0,
        repeatedUnchanged: telemetry.windows.last24Hours.repeatedUnchanged,
        evidenceGaps: telemetry.windows.last24Hours.evidenceGaps,
      };
      const state = readState(stableRoot);
      state.candidates.push(candidate);
      state.candidates = state.candidates.slice(-MAX_CANDIDATES);
      persist(stableRoot, state);
      return { schemaVersion: 1, candidate: publicCandidate(candidate, candidate.evidenceDigest) };
    } finally {
      analyzing.delete(stableRoot);
    }
  };

  const update = (stableRoot: string, input: unknown): UpdateToolImprovementResult => {
    const parsed = UpdateToolImprovementInput.safeParse(input);
    if (!parsed.success) throw new OperationConflict("INVALID_REQUEST", `invalid update-tool-improvement input: ${parsed.error.issues[0]?.message ?? "schema"}`);
    const state = readState(stableRoot);
    const candidate = state.candidates.find(row => row.id === parsed.data.candidateId);
    if (!candidate) throw new OperationConflict("NOT_FOUND", "tool improvement candidate not found");
    if (candidate.updatedAt !== parsed.data.expectedUpdatedAt) {
      throw new OperationConflict("IDEMPOTENCY_CONFLICT", "tool improvement candidate changed — refresh and retry");
    }
    const transitions = {
      approve: ["proposed", "implemented"], dismiss: ["proposed", "dismissed"],
      "mark-implemented": ["approved", "implemented"],
      "mark-verified": ["implemented", "verified"],
      "mark-ineffective": ["implemented", "ineffective"],
    } as const;
    const [from, to] = transitions[parsed.data.action];
    if (candidate.status !== from) throw new OperationConflict("INVALID_REQUEST", `cannot ${parsed.data.action} a ${candidate.status} candidate`);
    candidate.status = to;
    candidate.updatedAt = now().toISOString();
    persist(stableRoot, state);
    const telemetry = readToolFailureTelemetryView(stableRoot, now());
    const digest = telemetry.status === "available" ? evidenceDigest(telemetry) : null;
    return { schemaVersion: 1, candidate: publicCandidate(candidate, digest) };
  };

  return { get, analyze, update };
}
