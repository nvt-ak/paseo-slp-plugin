import type { AgentTimelineItem } from "@getpaseo/protocol/agent-types";
import type { PluginLifecycleEvents } from "@getpaseo/plugin/server";

type HookTurnEnded = PluginLifecycleEvents["agent.turn_ended"];
export type TurnEndedWithTimeline = HookTurnEnded & { timeline: AgentTimelineItem[] };
export type TurnHistoryGapReason =
  | "aborted"
  | "missing-turn-id"
  | "history-unavailable"
  | "timeout"
  | "history-rejected"
  | "foreign-agent"
  | "page-error"
  | "page-reset"
  | "stale-cursor"
  | "page-gap"
  | "invalid-bounds"
  | "oversized-page"
  | "turn-not-found"
  | "truncated-start"
  | "truncated-end"
  | "unknown-boundary"
  | "discontinuous-turn";
export type TurnHistoryObservation =
  | { state: "observed"; event: TurnEndedWithTimeline }
  | { state: "gap"; reason: TurnHistoryGapReason };
type Page = {
  agentId: string;
  entries: { turnId?: string; item: AgentTimelineItem }[];
  hasOlder: boolean;
  hasNewer: boolean;
  error: string | null;
  reset: boolean;
  staleCursor: boolean;
  gap: boolean;
};
export type TurnHistoryApi = {
  agents: { ref(id: string): {
    timeline?: { refetch(options: { direction: "tail"; limit: number; projection: "projected" }): Promise<Page> };
  } };
};

const transientGaps = new Set<TurnHistoryGapReason>([
  "timeout", "history-rejected", "page-reset", "stale-cursor", "page-gap",
  "turn-not-found", "truncated-end", "unknown-boundary",
]);

const pause = (delayMs: number, signal: AbortSignal) => new Promise<boolean>(resolve => {
  if (signal.aborted) { resolve(false); return; }
  const timer = setTimeout(() => { signal.removeEventListener("abort", aborted); resolve(true); }, delayMs);
  const aborted = () => { clearTimeout(timer); resolve(false); };
  signal.addEventListener("abort", aborted, { once: true });
});

async function readOnce(event: HookTurnEnded, paseo: TurnHistoryApi, signal: AbortSignal,
  timeoutMs: number): Promise<TurnHistoryObservation> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let abort: (() => void) | undefined;
  try {
    const history = paseo.agents.ref(event.agent.id).timeline;
    if (!history) return { state: "gap", reason: "history-unavailable" };
    const result = await Promise.race([
      history.refetch({ direction: "tail", limit: 500, projection: "projected" })
        .then(page => ({ kind: "page" as const, page })),
      new Promise<{ kind: "timeout" }>(resolve => {
        timer = setTimeout(() => resolve({ kind: "timeout" }), timeoutMs);
        abort = () => resolve({ kind: "timeout" });
        signal.addEventListener("abort", abort, { once: true });
        if (signal.aborted) abort();
      }),
    ]);
    if (signal.aborted) return { state: "gap", reason: "aborted" };
    if (result.kind === "timeout") return { state: "gap", reason: "timeout" };
    const page = result.page;
    if (page.agentId !== event.agent.id) return { state: "gap", reason: "foreign-agent" };
    if (page.error) return { state: "gap", reason: "page-error" };
    if (page.reset) return { state: "gap", reason: "page-reset" };
    if (page.staleCursor) return { state: "gap", reason: "stale-cursor" };
    if (page.gap) return { state: "gap", reason: "page-gap" };
    if (typeof page.hasOlder !== "boolean" || typeof page.hasNewer !== "boolean") {
      return { state: "gap", reason: "invalid-bounds" };
    }
    if (page.entries.length > 500) return { state: "gap", reason: "oversized-page" };
    const first = page.entries.findIndex(row => row.turnId === event.turnId);
    if (first < 0) return { state: "gap", reason: "turn-not-found" };
    let end = first;
    while (end < page.entries.length && page.entries[end].turnId === event.turnId) end++;
    if (first === 0 && page.hasOlder) return { state: "gap", reason: "truncated-start" };
    if (first > 0 && !page.entries[first - 1].turnId) return { state: "gap", reason: "unknown-boundary" };
    if (end === page.entries.length && page.hasNewer) return { state: "gap", reason: "truncated-end" };
    if (end < page.entries.length && !page.entries[end].turnId) return { state: "gap", reason: "unknown-boundary" };
    if (page.entries.slice(end).some(row => row.turnId === event.turnId)) {
      return { state: "gap", reason: "discontinuous-turn" };
    }
    return { state: "observed", event: { ...event, timeline: page.entries.slice(first, end).map(row => row.item) } };
  } catch {
    return { state: "gap", reason: "history-rejected" };
  } finally {
    clearTimeout(timer);
    if (abort) signal.removeEventListener("abort", abort);
  }
}

// 0.13+ turn-ended hooks no longer carry history. Bounded tail reads supply
// evidence only when BOTH edges of the exact turn are visible. A small retry
// budget absorbs eventual-consistency gaps; persistent ambiguity stays a gap.
export async function readTurnHistoryObservation(event: HookTurnEnded | TurnEndedWithTimeline, paseo: TurnHistoryApi,
  signal: AbortSignal = new AbortController().signal, timeoutMs = 1500,
  retryDelaysMs: readonly number[] = [25, 75]): Promise<TurnHistoryObservation> {
  if (signal.aborted) return { state: "gap", reason: "aborted" };
  const legacyTimeline = "timeline" in event && Array.isArray(event.timeline) ? event.timeline : [];
  if (legacyTimeline.length) return { state: "observed", event: event as TurnEndedWithTimeline }; // Legacy hosts retain their payload contract.
  if (event.turnId === null) return { state: "gap", reason: "missing-turn-id" };
  let observation = await readOnce(event, paseo, signal, timeoutMs);
  for (const delayMs of retryDelaysMs) {
    if (observation.state === "observed" || !transientGaps.has(observation.reason) || signal.aborted) return observation;
    if (!await pause(delayMs, signal)) return { state: "gap", reason: "aborted" };
    observation = await readOnce(event, paseo, signal, timeoutMs);
  }
  return observation;
}

export async function readTurnHistory(event: HookTurnEnded | TurnEndedWithTimeline, paseo: TurnHistoryApi,
  signal: AbortSignal = new AbortController().signal, timeoutMs = 1500,
  retryDelaysMs: readonly number[] = [25, 75]): Promise<TurnEndedWithTimeline | null> {
  const observation = await readTurnHistoryObservation(event, paseo, signal, timeoutMs, retryDelaysMs);
  return observation.state === "observed" ? observation.event : null;
}
