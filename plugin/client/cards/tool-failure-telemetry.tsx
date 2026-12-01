import { useEffect, useRef, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import type { GetToolFailureTelemetryRequest, GetToolFailureTelemetryResult } from "../../shared/tool-failure-telemetry.ts";
import type {
  AnalyzeToolFailuresRequest,
  AnalyzeToolFailuresResult,
  GetToolFailureImprovementRequest,
  GetToolFailureImprovementResult,
  UpdateToolImprovementRequest,
  UpdateToolImprovementResult,
} from "../../shared/tool-failure-improvement.ts";
import type { StatusResult, TargetValue } from "../../shared/contracts.ts";
import { TOOL_IMPROVEMENT_RUNTIME_INSTRUCTIONS } from "../../shared/runtime/tool-improvement.ts";
import { useTargetSnapshot } from "../target-async.ts";
import type { Colors } from "../ui-kit.tsx";
import { Badge, Button, Card, Collapse, KV, styles } from "../ui-kit.tsx";
import { formatTimestamp, timestampAccessibilityLabel } from "../format-timestamp.ts";
import { SourceImprovementInvestigation } from "./source-improvement-proposal.tsx";

export function useToolFailureTelemetry({ target, targetKey, callGet }: {
  target: TargetValue | null;
  targetKey: string | null;
  callGet: (input: GetToolFailureTelemetryRequest) => Promise<GetToolFailureTelemetryResult>;
}) {
  const snapshot = useTargetSnapshot(target, targetKey,
    target => callGet({ schemaVersion: 1, target }), "tool-failure-telemetry");
  return {
    data: snapshot.data, error: snapshot.error, loaded: snapshot.loaded,
    refresh: () => target ? snapshot.reload(target) : Promise.resolve(null),
  };
}

export type ToolFailureTelemetryCardState = ReturnType<typeof useToolFailureTelemetry>;

export function useToolFailureImprovement({ target, targetKey, callGet, callAnalyze, callUpdate }: {
  target: TargetValue | null;
  targetKey: string | null;
  callGet: (input: GetToolFailureImprovementRequest) => Promise<GetToolFailureImprovementResult>;
  callAnalyze: (input: AnalyzeToolFailuresRequest) => Promise<AnalyzeToolFailuresResult>;
  callUpdate: (input: UpdateToolImprovementRequest) => Promise<UpdateToolImprovementResult>;
}) {
  const snapshot = useTargetSnapshot(target, targetKey,
    target => callGet({ schemaVersion: 1, target }), "tool-failure-improvement");
  const generation = useRef(0);
  const busyRef = useRef(false);
  const [busy, setBusy] = useState(false);
  const [busyAction, setBusyAction] = useState<"analyze" | "update" | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  useEffect(() => {
    generation.current++;
    busyRef.current = false;
    setBusy(false);
    setBusyAction(null);
    setActionError(null);
  }, [targetKey]);
  const run = async <T,>(kind: "analyze" | "update", action: () => Promise<T>,
    applyResult: (result: T) => void) => {
    if (!target || busyRef.current) return null;
    const runGeneration = generation.current;
    busyRef.current = true;
    setBusy(true);
    setBusyAction(kind);
    setActionError(null);
    try {
      const result = await action();
      if (runGeneration !== generation.current) return null;
      applyResult(result);
      return await snapshot.reload(target);
    } catch (error) {
      if (runGeneration === generation.current) setActionError(error instanceof Error ? error.message : String(error));
      return null;
    } finally {
      if (runGeneration === generation.current) {
        busyRef.current = false;
        setBusy(false);
        setBusyAction(null);
      }
    }
  };
  return {
    data: snapshot.data,
    error: snapshot.error,
    loaded: snapshot.loaded,
    busy,
    busyAction,
    actionError,
    analyze: (expectedEvidenceUpdatedAt: string) => run("analyze",
      () => callAnalyze({ schemaVersion: 1, target: target!, expectedEvidenceUpdatedAt }),
      result => snapshot.replace(current => current === null ? current : { ...current, candidate: result.candidate })),
    update: (candidateId: string, expectedUpdatedAt: string, action: UpdateToolImprovementRequest["action"]) =>
      run("update", () => callUpdate({ schemaVersion: 1, target: target!, candidateId, expectedUpdatedAt, action }),
        result => snapshot.replace(current => current === null ? current : { ...current, candidate: result.candidate })),
  };
}

export type ToolFailureImprovementCardState = ReturnType<typeof useToolFailureImprovement>;
const label = (value: string) => value.replaceAll("-", " ");
const gapLabel = (reason: string) => ({
  "unknown-boundary": "Turn boundary could not be verified",
  "missing-turn-id": "Turn identifier was missing",
  "history-unavailable": "Turn history was unavailable",
  "history-rejected": "Turn history was rejected",
  "page-gap": "Timeline page reported a gap",
  "truncated-start": "Turn start was outside the observed history",
  "truncated-end": "Turn end was outside the observed history",
  "turn-not-found": "Turn was not found in bounded history",
  "agent-closed-before-turn-end": "Agent closed before the turn ended",
  "observer-restarted-before-turn-end": "Observer restarted before the turn ended",
  "turn-started-before-prior-end": "A new turn started before the prior turn ended",
  "failed-turn-without-failed-tool": "Failed turn contained no attributable failed tool",
}[reason] ?? label(reason));
const rate = (failures: number, calls: number) => calls === 0 ? "0.0%" : `${(failures * 100 / calls).toFixed(1)}%`;
const outcomeTone = (outcome: string) => outcome === "infrastructure-failure" ? "bad" as const
  : outcome === "tool-rejection" ? "draft" as const : "neutral" as const;
const remediationLabel = (code: string) => ({
  "verify-path-or-binary": "Verify the working directory, target path and binary before retrying.",
  "bounded-idempotent-retry": "Retry only an idempotent read within the bounded backoff policy.",
  "obtain-permission": "Obtain the required authority or permission before another call.",
  "inspect-network": "Verify DNS, endpoint and connectivity before retrying.",
  "inspect-infrastructure": "Inspect the host error and prerequisites before forming a new request.",
  "refresh-schema": "Refresh the exposed schema and correct the request once.",
  "refresh-route": "Reread the current route and form a corrected request.",
  "refresh-record": "Reread the current record and correct the rejected fields.",
  "restore-capability": "Restore or explicitly report the missing capability; do not substitute silently.",
  "refresh-revision": "Reread the current revision and retry only with a fresh guard.",
  "inspect-durable-state": "Inspect durable state before deciding whether another mutation is safe.",
  "inspect-tool-rejection": "Inspect the structured rejection and change the request before retrying.",
  "handle-exit-explicitly": "Handle the expected exit code explicitly; investigate unexpected non-zero exits.",
}[code] ?? "Inspect the evidence and change the request before retrying.");

const improvementCopy = (template: string) => ({
  "verify-execution-prerequisites": {
    assessment: "Execution prerequisites are the strongest supported cause.",
    proposal: "Add a pre-call check for the working directory, target path, executable and required local prerequisites.",
    verification: "Cover missing working directories, paths and executables with regression tests.",
  },
  "correct-request-contract": {
    assessment: "Request construction or schema drift is the strongest supported cause.",
    proposal: "Validate the current tool schema and construct a corrected request before dispatch.",
    verification: "Add regression cases for rejected fields, schema drift and corrected arguments.",
  },
  "refresh-durable-state": {
    assessment: "Stale route, record or revision state is the strongest supported cause.",
    proposal: "Require a fresh bounded read before retrying state-dependent mutations.",
    verification: "Test stale revision rejection followed by a guarded retry against fresh state.",
  },
  "restore-capability-or-authority": {
    assessment: "Missing capability or authority is the strongest supported cause.",
    proposal: "Gate the call on verified capability or explicit permission instead of retrying unchanged.",
    verification: "Test unavailable capability and denied permission paths without fallback mutation.",
  },
  "stabilize-network-or-infrastructure": {
    assessment: "Network or host readiness is the strongest supported cause.",
    proposal: "Add a bounded readiness check and idempotent retry policy for the affected operation.",
    verification: "Test timeout, network rejection and bounded recovery without retry loops.",
  },
  "handle-command-outcome": {
    assessment: "Command exit semantics are the strongest supported cause.",
    proposal: "Handle expected non-zero exits explicitly and investigate only unexpected outcomes.",
    verification: "Test expected and unexpected exit codes as separate outcomes.",
  },
  "insufficient-evidence": {
    assessment: "The bounded evidence does not support a durable change yet.",
    proposal: "Keep collecting trustworthy observations; do not change policy from this snapshot.",
    verification: "Re-run analysis only after the evidence threshold or coverage improves.",
  },
}[template] ?? {
  assessment: "The structured assessment is unavailable.",
  proposal: "Do not change policy until a valid candidate is available.",
  verification: "Refresh the candidate and inspect the bounded evidence.",
});

export function ToolFailureTelemetryCard({ colors, telemetry, improvement, compact, runtimeGuidanceReady, leadProfile }: {
  colors: Colors;
  telemetry: ToolFailureTelemetryCardState;
  improvement: ToolFailureImprovementCardState;
  compact: boolean;
  runtimeGuidanceReady: boolean;
  leadProfile: StatusResult["managedProfiles"][number] | null;
}) {
  const [recentOpen, setRecentOpen] = useState(false);
  const [gapsOpen, setGapsOpen] = useState(false);
  const view = telemetry.data;
  const day = view?.status === "available" ? view.windows?.last24Hours : null;
  const status = !view ? null : view.status === "available" && view.totals && day
    ? day.evidenceGaps > 0 || day.unclassified > 0 ? { label: "Evidence incomplete", tone: "draft" as const }
      : day.infrastructureFailures > 0 ? { label: "Infrastructure failures", tone: "bad" as const }
        : { label: "No observed infrastructure issue", tone: "good" as const }
    : view.status === "not-recorded" ? { label: "Not recorded", tone: "neutral" as const }
      : { label: "Unavailable", tone: "bad" as const };
  return <Card colors={colors} title="Tool reliability evidence"
    subtitle="A bounded, redacted view of tool outcomes. Infrastructure failures, tool rejections, and command non-zero exits are reported separately; coverage gaps are not failures."
    trailing={<View style={detail.headerActions}>
      {status ? <Badge colors={colors} label={status.label} tone={status.tone} /> : null}
      <Button colors={colors} label="Refresh evidence" disabled={!telemetry.loaded && !telemetry.error}
        onPress={() => { void telemetry.refresh(); }} />
    </View>}>
    {telemetry.error ? <View style={{ gap: 8 }}>
      <Badge colors={colors} label="Telemetry read unavailable" tone="bad" />
      <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>The daemon could not return the bounded telemetry view.</Text>
    </View> : null}
    {!telemetry.error && !view ? <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>Loading tool reliability…</Text> : null}
    {!telemetry.error && view?.status === "not-recorded" ?
      <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>No SLP-managed agent turn has produced trustworthy telemetry for this daemon home.</Text> : null}
    {!telemetry.error && view?.status === "unavailable" ? <View style={{ gap: 8 }}>
      <Badge colors={colors} label="Telemetry state unavailable" tone="bad" />
      <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>The local state failed validation and was not exposed.</Text>
    </View> : null}
    {!telemetry.error && view?.status === "available" && view.totals && view.windows ? <>
      <View style={[detail.readout, { borderColor: colors.border }]}>
        <Readout colors={colors} value={String(view.windows.last24Hours.totalCalls)} label="Calls · last 24h" />
        <Readout colors={colors} danger={view.windows.last24Hours.infrastructureFailures > 0}
          value={`${view.windows.last24Hours.infrastructureFailures} · ${rate(view.windows.last24Hours.infrastructureFailures, view.windows.last24Hours.totalCalls)}`}
          label="Infrastructure failures" />
        <Readout colors={colors} warning value={String(view.windows.last24Hours.toolRejections)} label="Tool rejections" />
        <Readout colors={colors} value={String(view.windows.last24Hours.commandNonzero)} label="Command non-zero" />
      </View>
      <KV colors={colors} label="Last 7 days"
        value={`${view.windows.last7Days.totalCalls} calls · ${view.windows.last7Days.infrastructureFailures} infrastructure failures · ${view.windows.last7Days.evidenceGaps} gaps`} />
      <KV colors={colors} label="Recovery evidence"
        value={`${view.totals.exactRecoveries} exact retries recovered · ${view.totals.laterSuccessHints} later-success hints`} />
      <KV colors={colors} label="Retry hygiene"
        value={`${view.windows.last24Hours.repeatedUnchanged} unchanged failed request${view.windows.last24Hours.repeatedUnchanged === 1 ? "" : "s"} repeated · last 24h`} />
      <KV colors={colors} label="Updated" value={formatTimestamp(view.updatedAt)}
        valueAccessibilityLabel={view.updatedAt ? timestampAccessibilityLabel("Updated", view.updatedAt) : undefined} />
      <ImprovementAnalysis colors={colors} telemetry={view} improvement={improvement}
        runtimeGuidanceReady={runtimeGuidanceReady} leadProfile={leadProfile} />
      {view.legacy ? <View style={[detail.notice, { borderColor: colors.statusWarning }]}>
        <Text style={[detail.gapTitle, { color: colors.foreground }]}>Legacy evidence kept separate</Text>
        <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>The earlier counter mixed failure meanings and inferred recovery from later same-tool success, so it is excluded from v2 reliability rates.</Text>
        <KV colors={colors} label="Legacy failed / inferred recovered" value={`${view.legacy.failedCalls} / ${view.legacy.recoveredCalls}`} />
      </View> : null}
      {view.byCategory.length > 0 ? <View style={{ gap: 6 }}>
        <Text style={[detail.sectionLabel, { color: colors.foreground }]}>Outcome categories</Text>
        <View style={styles.chipRow}>{view.byCategory.map(row =>
          <Badge key={row.category} colors={colors} label={`${label(row.category)} · ${row.count}`} tone="neutral" />)}</View>
      </View> : null}
      {view.byTool.length > 0 ? <View style={{ gap: 6 }}>
        <Text style={[detail.sectionLabel, { color: colors.foreground }]}>Tools</Text>
        {view.byTool.map(row => <KV key={row.tool} colors={colors} label={row.tool}
          value={`${row.totalCalls} calls · ${row.infrastructureFailures} infra · ${row.toolRejections} rejected · ${row.commandNonzero} non-zero`} />)}
      </View> : null}
      {view.recurringPatterns.length > 0 ? <View style={{ gap: 8 }}>
        <Text style={[detail.sectionLabel, { color: colors.foreground }]}>Recurring unchanged requests</Text>
        <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>These requests failed again without a detectable request change. Guidance is deterministic; policy is never rewritten automatically.</Text>
        {view.recurringPatterns.map(row => <View key={`${row.tool}:${row.category}`}
          style={[detail.evidenceRow, { borderTopColor: colors.border }]}>
          <KV colors={colors} label={`${row.tool} / ${label(row.category)}`}
            value={`${row.count} unchanged repeat${row.count === 1 ? "" : "s"}`} />
          <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>{remediationLabel(row.remediation)}</Text>
        </View>)}
      </View> : null}
      {view.recent.length > 0 ? <Collapse colors={colors} appearance="inline"
        title="Recent non-success outcomes"
        subtitle={`${view.recent.length} recent outcome${view.recent.length === 1 ? "" : "s"}${view.omitted.recent > 0 ? ` · ${view.omitted.recent} older omitted` : ""}`}
        open={recentOpen} onToggle={setRecentOpen}>
        <ScrollView accessibilityLabel="Recent non-success outcomes"
          style={[detail.recentList, compact && detail.recentListCompact]}
          contentContainerStyle={detail.recentListContent}
          nestedScrollEnabled showsVerticalScrollIndicator>
          {view.recent.map((row, index) => <View key={`${row.observedAt}:${index}`} style={[detail.evidenceRow, { borderTopColor: colors.border }]}>
            <View style={styles.chipRow}>
              <Badge colors={colors} label={label(row.outcomeClass)} tone={outcomeTone(row.outcomeClass)} />
              {row.exactRecovery ? <Badge colors={colors} label="Exact retry recovered" tone="good" /> : null}
              {!row.exactRecovery && row.laterSuccessHint ? <Badge colors={colors} label="Later success hint" tone="managed" /> : null}
              {row.repeatedUnchanged ? <Badge colors={colors} label="Unchanged request repeated" tone="bad" /> : null}
            </View>
            <KV colors={colors} label="Category / code" value={`${label(row.category)}${row.code ? ` / ${row.code}` : ""}`} />
            <KV colors={colors} label="Provider / tool" value={`${row.provider} / ${row.tool}`} />
            <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>{remediationLabel(row.remediation)}</Text>
            <KV colors={colors} label="Observed" value={formatTimestamp(row.observedAt)}
              valueAccessibilityLabel={timestampAccessibilityLabel("Observed", row.observedAt)} />
          </View>)}
          {view.omitted.recent > 0 ? <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>+{view.omitted.recent} older outcomes omitted.</Text> : null}
        </ScrollView>
      </Collapse> : null}
      {view.gaps.length > 0 ? <Collapse colors={colors} appearance="inline"
        title="Coverage gaps"
        subtitle={`${view.gaps.length} recent gap${view.gaps.length === 1 ? "" : "s"}${view.omitted.gaps > 0 ? ` · ${view.omitted.gaps} older omitted` : ""}`}
        open={gapsOpen} onToggle={setGapsOpen}>
        {view.gaps.map((row, index) => <View key={`${row.observedAt}:${index}`} style={[detail.evidenceRow, { borderTopColor: colors.border }]}>
          <Text style={[detail.gapTitle, { color: colors.foreground }]}>{gapLabel(row.reason)}</Text>
          <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>Coverage reason: {label(row.reason)}</Text>
          <KV colors={colors} label="Provider / outcome" value={`${row.provider} / ${row.outcome}`} />
          <KV colors={colors} label="Observed" value={formatTimestamp(row.observedAt)}
            valueAccessibilityLabel={timestampAccessibilityLabel("Observed", row.observedAt)} />
        </View>)}
        {view.omitted.gaps > 0 ? <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>+{view.omitted.gaps} older gaps omitted.</Text> : null}
      </Collapse> : null}
      {view.totals.infrastructureFailures === 0 && view.totals.evidenceGaps === 0 && view.totals.unclassified === 0
        ? <Text style={[styles.mutedSmall, { color: colors.statusSuccess }]}>No infrastructure failures or evidence gaps have been recorded in v2 evidence.</Text> : null}
    </> : null}
  </Card>;
}

function ImprovementAnalysis({ colors, telemetry, improvement, runtimeGuidanceReady, leadProfile }: {
  colors: Colors;
  telemetry: GetToolFailureTelemetryResult;
  improvement: ToolFailureImprovementCardState;
  runtimeGuidanceReady: boolean;
  leadProfile: StatusResult["managedProfiles"][number] | null;
}) {
  const view = improvement.data;
  const candidate = view?.candidate ?? null;
  const copy = candidate ? improvementCopy(candidate.template) : null;
  const runtimeInstruction = candidate ? TOOL_IMPROVEMENT_RUNTIME_INSTRUCTIONS[candidate.template] : null;
  const act = (action: UpdateToolImprovementRequest["action"]) => {
    if (candidate) void improvement.update(candidate.id, candidate.updatedAt, action);
  };
  return <View style={{ gap: 8 }}>
    <View style={detail.sectionHeader}>
      <Text style={[detail.sectionLabel, { color: colors.foreground }]}>AI improvement analysis</Text>
      {candidate ? <Badge colors={colors} label={candidate.stale ? "Stale" : label(candidate.status)}
        tone={candidate.stale ? "draft" : candidate.status === "verified" ? "good"
          : candidate.status === "ineffective" || candidate.status === "dismissed" ? "neutral" : "managed"} /> : null}
    </View>
    <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>Jev receives only bounded, sanitized counters and safe categories. It selects a packaged improvement template; Human approval activates that allowlisted guidance for managed SLP sessions without editing source code.</Text>
    {!runtimeGuidanceReady && (candidate?.status === "proposed" || candidate?.status === "approved") ?
      <Text style={[styles.mutedSmall, { color: colors.statusWarning }]}>Apply the current SLP runtime update before activation. The active role bundle cannot consume this guidance yet.</Text> : null}
    {improvement.error ? <Text style={[styles.mutedSmall, { color: colors.statusWarning }]}>Improvement state unavailable. Refresh the Manager surface to retry.</Text> : null}
    {improvement.actionError ? <Text selectable style={[styles.mutedSmall, { color: colors.statusDanger }]}>{improvement.actionError}</Text> : null}
    {view ? <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>{view.eligibility.detail}</Text> : null}
    {improvement.busyAction === "analyze" ? <View
      accessibilityLiveRegion="polite"
      style={detail.analysisProgress}
    >
      <Text style={[styles.mutedSmall, { color: colors.foreground }]}>Analyzing latest evidence…</Text>
      <View
        accessibilityRole="progressbar"
        accessibilityLabel="Analyzing latest tool reliability evidence"
        accessibilityValue={{ text: "In progress" }}
        style={[detail.progressTrack, { backgroundColor: colors.surface2 }]}
      >
        <View style={[detail.progressIndicator, { backgroundColor: colors.accent }]} />
      </View>
    </View> : null}
    {candidate && copy ? <View style={[detail.analysisResult, { borderColor: colors.border }]}>
      <KV colors={colors} label="Assessment" value={copy.assessment} />
      <KV colors={colors} label="Confidence" value={`${Math.round(candidate.confidence * 100)}%`} />
      <KV colors={colors} label="Runtime guidance proposal" value={copy.proposal} />
      <KV colors={colors} label="Required verification" value={copy.verification} />
      <KV colors={colors} label="Evidence" value={`${candidate.occurrences} matching recent outcomes · ${candidate.repeatedUnchanged} unchanged repeats · ${candidate.evidenceGaps} gaps`} />
      {runtimeInstruction ? <View accessibilityLabel="Approval preview"
        style={[detail.approvalPreview, { borderTopColor: colors.border }]}>
        <View style={detail.sectionHeader}>
          <Text style={[detail.gapTitle, { color: colors.foreground }]}>Approval preview</Text>
          <Badge colors={colors} label={runtimeGuidanceReady ? "Ready to activate" : "Runtime update required"}
            tone={runtimeGuidanceReady ? "good" : "draft"} />
        </View>
        <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>This is the exact packaged guidance approval will activate:</Text>
        <Text selectable style={[detail.guidanceText, { color: colors.foreground, backgroundColor: colors.surface2 }]}>{runtimeInstruction}</Text>
        <KV colors={colors} label="Improvement type" value="Runtime role guidance" />
        <KV colors={colors} label="Repository files changed" value="None" />
        <KV colors={colors} label="MCP server or schema changed" value="No" />
        <KV colors={colors} label="Persistent state" value="slp-runtime/state/tool-failure-improvements.json under the selected daemon home" />
        <KV colors={colors} label="Delivery" value="ACP managed sessions refresh on the next prompt. Other managed transports receive it when a new agent role is rendered." />
        <KV colors={colors} label="Safety boundary" value="Grants no new scope, authority, permission, retry budget or acceptance claim." />
      </View> : null}
      {runtimeInstruction ? <SourceImprovementInvestigation colors={colors} candidate={candidate}
        runtimeInstruction={runtimeInstruction} leadProfile={leadProfile} /> : null}
    </View> : null}
    <View style={styles.chipRow}>
      {view?.eligibility.eligible && telemetry.updatedAt ? <Button colors={colors}
        label={candidate ? "Analyze latest evidence" : "Analyze failure patterns"}
        disabled={improvement.busy} onPress={() => { void improvement.analyze(telemetry.updatedAt!); }} /> : null}
      {candidate?.status === "proposed" ? <>
        <Button colors={colors} label="Approve runtime guidance"
          disabled={improvement.busy || candidate.stale || !runtimeGuidanceReady}
          onPress={() => act("approve")} />
        <Button colors={colors} label="Dismiss" disabled={improvement.busy} onPress={() => act("dismiss")} />
      </> : null}
      {candidate?.status === "approved" ? <Button colors={colors} label="Activate approved improvement"
        disabled={improvement.busy || candidate.stale || !runtimeGuidanceReady}
        onPress={() => act("mark-implemented")} /> : null}
      {candidate?.status === "implemented" ? <>
        <Button colors={colors} label="Mark verified" disabled={improvement.busy || candidate.stale}
          onPress={() => act("mark-verified")} />
        <Button colors={colors} label="Mark ineffective" disabled={improvement.busy}
          onPress={() => act("mark-ineffective")} />
      </> : null}
    </View>
  </View>;
}

function Readout({ colors, value, label: text, danger, warning }: {
  colors: Colors; value: string; label: string; danger?: boolean; warning?: boolean;
}) {
  const color = danger ? colors.statusDanger : warning ? colors.statusWarning : colors.foreground;
  return <View style={detail.readoutItem}>
    <Text style={[detail.readoutValue, { color }]}>{value}</Text>
    <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>{text}</Text>
  </View>;
}

const detail = StyleSheet.create({
  headerActions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 },
  sectionHeader: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8 },
  readout: { borderWidth: 1, flexDirection: "row", flexWrap: "wrap" },
  readoutItem: { flexGrow: 1, flexBasis: 150, minWidth: 0, padding: 14, gap: 3 },
  readoutValue: { fontSize: 23, lineHeight: 28, fontWeight: "700" },
  sectionLabel: { fontSize: 14, lineHeight: 19, fontWeight: "600" },
  evidenceRow: { borderTopWidth: 1, paddingTop: 11, gap: 5 },
  recentList: { maxHeight: 420 },
  recentListCompact: { maxHeight: 320 },
  recentListContent: { gap: 8, paddingRight: 6 },
  notice: { borderWidth: 1, padding: 12, gap: 6 },
  analysisResult: { borderWidth: 1, padding: 12, gap: 8 },
  approvalPreview: { borderTopWidth: 1, marginTop: 4, paddingTop: 12, gap: 8 },
  guidanceText: { padding: 12, fontSize: 13, lineHeight: 19 },
  analysisProgress: { gap: 6 },
  progressTrack: { width: "100%", height: 6, borderRadius: 999, overflow: "hidden" },
  progressIndicator: { width: "45%", height: "100%", borderRadius: 999 },
  gapTitle: { fontSize: 14, lineHeight: 19, fontWeight: "600" },
});
