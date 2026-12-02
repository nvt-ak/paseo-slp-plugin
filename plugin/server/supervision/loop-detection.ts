// plugin/server/supervision/loop-detection.ts — deterministic reciprocal
// notification-loop detection. Separate from assessment.ts's localGate:
// that gate only ever CLOSES a case before Jev judgment (a provenance gap).
// This check can produce a finding directly, because a Lead stuck sending
// `threshold`-or-more consecutive messages to the SAME recipient — with no
// other recipient interrupting the run — is provable from captured send
// metadata alone; no model judgment is needed to see who keeps receiving.
//
// Heuristic, not a verdict: content is intentionally ignored (a paraphrased
// relay is still a loop; identical text is not required). A legitimate
// multi-step exchange can cross the threshold too — the finding is a
// suspected communication issue for Supervisor review, exactly like every
// other supervision finding (spec docs/spec/supervision-integration.md
// §Decision: "never ... an automatic Peer follow-up"), never an automatic
// verdict or correction.

export interface LoopCandidate {
  callId: string;
  recipient: string;
}

export interface LoopDetection {
  recipient: string;
  /** The oldest call in the detected run — the point where the repetition
   *  with no other recipient interrupting it began. */
  callId: string;
  count: number;
}

/** `ordered` must already be in chronological (ascending) order — callers
 *  pass the evidence payload's merged, seq-sorted send lane. Returns the
 *  newest contiguous run to one recipient once it reaches `threshold`,
 *  or null below it or when another recipient interrupts the run. */
export function detectNotificationLoop(
  ordered: readonly LoopCandidate[],
  threshold = 4,
): LoopDetection | null {
  if (!Number.isSafeInteger(threshold) || threshold < 2) throw new Error("invalid loop threshold");
  if (ordered.length < threshold) return null;
  const recipient = ordered[ordered.length - 1].recipient;
  let count = 0;
  let callId = ordered[ordered.length - 1].callId;
  for (let i = ordered.length - 1; i >= 0; i -= 1) {
    if (ordered[i].recipient !== recipient) break;
    callId = ordered[i].callId;
    count += 1;
  }
  return count >= threshold ? { recipient, callId, count } : null;
}
