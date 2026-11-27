export const TOOL_IMPROVEMENT_RUNTIME_INSTRUCTIONS = {
  "verify-execution-prerequisites":
    "Before dispatch, verify the working directory, target path, executable, and required local prerequisites. After ENOENT or an equivalent prerequisite failure, correct the verified prerequisite before one justified retry.",
  "correct-request-contract":
    "Validate the current tool schema before dispatch. After a schema or validation rejection, refresh the exposed contract, correct the rejected fields or arguments, and do not repeat the unchanged request.",
  "refresh-durable-state":
    "Before a state-sensitive mutation, read the current route, record, revision, or durable state. After a conflict, rebuild the request from that fresh state instead of replaying stale arguments.",
  "restore-capability-or-authority":
    "Before dispatch, verify the required capability and authority. If either is missing, obtain the explicit grant or report the capability gap; never substitute a different tool or broaden scope silently.",
  "stabilize-network-or-infrastructure":
    "Before retrying a network, timeout, or host-infrastructure failure, run a bounded readiness check. Retry only an idempotent operation within the applicable backoff policy; inspect durable state before any uncertain mutation.",
  "handle-command-outcome":
    "Treat documented command exit codes explicitly. Do not classify every non-zero exit as infrastructure failure, and do not hide an unexpected failure with a blanket success fallback.",
  "insufficient-evidence":
    "Do not infer or apply a broader durable fix from the current signal. Collect bounded evidence, preserve coverage gaps, and return the missing proof or owner decision before changing tool-call policy.",
} as const;

export type ToolImprovementRuntimeTemplate = keyof typeof TOOL_IMPROVEMENT_RUNTIME_INSTRUCTIONS;

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function activeToolImprovementTemplate(value: unknown): ToolImprovementRuntimeTemplate | null {
  if (!record(value) || value.schemaVersion !== 1 || !Array.isArray(value.candidates)
      || value.candidates.length > 20) return null;
  for (let index = value.candidates.length - 1; index >= 0; index--) {
    const candidate = value.candidates[index];
    if (!record(candidate) || typeof candidate.status !== "string") continue;
    if (candidate.status === "ineffective") return null;
    if (candidate.status !== "implemented" && candidate.status !== "verified") continue;
    return typeof candidate.template === "string"
        && Object.hasOwn(TOOL_IMPROVEMENT_RUNTIME_INSTRUCTIONS, candidate.template)
      ? candidate.template as ToolImprovementRuntimeTemplate
      : null;
  }
  return null;
}
