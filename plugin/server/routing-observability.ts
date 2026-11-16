import { GetRoutingObservationsOutput } from "../shared/contracts.ts";
import type { GetRoutingObservationsResult, RoutingObservationValue } from "../shared/contracts.ts";

const STATES = new Set<RoutingObservationValue["state"]>(["issued", "selected", "declined", "mismatch", "failed"]);
const MODES = new Set<RoutingObservationValue["mode"]>(["unknown", "unconfigured", "off", "shadow", "armed"]);
const ORIGINS = new Set<NonNullable<RoutingObservationValue["origin"]>>(["unique", "lead", "jev"]);
const TERMINAL_PRIORITY = { issued: 0, failed: 1, selected: 2, declined: 3, mismatch: 3 } as const;

export type RoutingObservationUpdate = {
  stableRoot: string;
  operationKey: string;
  requestId: string;
  state: RoutingObservationValue["state"];
  mode?: RoutingObservationValue["mode"];
  origin?: NonNullable<RoutingObservationValue["origin"]>;
  optionId?: string;
  thinkingOptionId?: string | null;
  decisionReceiptSha256?: string;
  code?: string;
};

type RoutingObservabilityDeps = {
  now?: () => Date;
  log?: (line: string) => void;
  limit?: number;
};

const bounded = (value: unknown, max: number): string | null =>
  typeof value === "string" && value.length > 0 ? value.slice(0, max) : null;

/** Process-local, non-authoritative routing projection. The durable operation
 * receipt owns evidence; this ring exists only to make recent use/failure
 * visible in the Manager and plugin logs without copying private briefs or
 * full Jev receipts into another store. */
export function createRoutingObservability(deps: RoutingObservabilityDeps = {}) {
  const now = deps.now ?? (() => new Date());
  const log = deps.log ?? (line => console.info(line));
  const limit = Math.max(1, Math.min(32, deps.limit ?? 32));
  const processStartedAt = now().toISOString();
  const roots = new Map<string, Map<string, RoutingObservationValue>>();

  const record = (input: RoutingObservationUpdate): void => {
    if (!/^[a-f0-9]{64}$/.test(input.operationKey) || !STATES.has(input.state)) return;
    const requestId = bounded(input.requestId, 256);
    if (requestId === null) return;
    const rows = roots.get(input.stableRoot) ?? new Map<string, RoutingObservationValue>();
    roots.set(input.stableRoot, rows);
    const current = rows.get(input.operationKey);
    if (current && TERMINAL_PRIORITY[current.state] > TERMINAL_PRIORITY[input.state]) return;
    const observedAt = now().toISOString();
    const mode = input.mode && MODES.has(input.mode) ? input.mode : current?.mode ?? "unknown";
    const origin = input.origin && ORIGINS.has(input.origin) ? input.origin : current?.origin ?? null;
    const receipt = bounded(input.decisionReceiptSha256, 64);
    const row: RoutingObservationValue = {
      requestId,
      startedAt: current?.startedAt ?? observedAt,
      updatedAt: observedAt,
      state: input.state,
      mode,
      jev: mode === "armed" ? "armed" : mode === "shadow" ? "shadow" : "not-consulted",
      origin,
      optionId: bounded(input.optionId, 256) ?? current?.optionId ?? null,
      thinkingOptionId: input.thinkingOptionId === null ? null
        : bounded(input.thinkingOptionId, 256) ?? current?.thinkingOptionId ?? null,
      decisionReceiptSha256: receipt && /^[a-f0-9]{64}$/.test(receipt)
        ? receipt
        : current?.decisionReceiptSha256 ?? null,
      code: bounded(input.code, 64) ?? (input.state === "failed" ? current?.code ?? "routing-failed" : null),
    };
    rows.delete(input.operationKey);
    rows.set(input.operationKey, row);
    while (rows.size > limit) rows.delete(rows.keys().next().value!);
    try { log(`[slp-routing] ${JSON.stringify(row)}`); } catch { /* diagnostics never affect routing */ }
  };

  const read = (stableRoot: string): GetRoutingObservationsResult => {
    const rows = [...(roots.get(stableRoot)?.values() ?? [])].reverse();
    return GetRoutingObservationsOutput.parse({
      schemaVersion: 1,
      scope: "current-plugin-process",
      processStartedAt,
      observations: rows,
    });
  };

  return { record, read };
}

export type RoutingObservability = ReturnType<typeof createRoutingObservability>;
