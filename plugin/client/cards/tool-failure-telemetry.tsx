import { StyleSheet, Text, View } from "react-native";
import type {
  GetToolFailureTelemetryRequest,
  GetToolFailureTelemetryResult,
} from "../../shared/tool-failure-telemetry.ts";
import type { TargetValue } from "../../shared/contracts.ts";
import { useTargetSnapshot } from "../target-async.ts";
import type { Colors } from "../ui-kit.tsx";
import { Badge, Button, Card, KV, styles } from "../ui-kit.tsx";
import { formatTimestamp, timestampAccessibilityLabel } from "../format-timestamp.ts";

export function useToolFailureTelemetry({ target, targetKey, callGet }: {
  target: TargetValue | null;
  targetKey: string | null;
  callGet: (input: GetToolFailureTelemetryRequest) => Promise<GetToolFailureTelemetryResult>;
}) {
  const snapshot = useTargetSnapshot(target, targetKey,
    target => callGet({ schemaVersion: 1, target }), "tool-failure-telemetry");
  return {
    data: snapshot.data,
    error: snapshot.error,
    loaded: snapshot.loaded,
    refresh: () => target ? snapshot.reload(target) : Promise.resolve(null),
  };
}

export type ToolFailureTelemetryCardState = ReturnType<typeof useToolFailureTelemetry>;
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

export function ToolFailureTelemetryCard({ colors, telemetry }: {
  colors: Colors;
  telemetry: ToolFailureTelemetryCardState;
}) {
  const view = telemetry.data;
  const status = !view ? null : view.status === "available" && view.totals
    ? view.totals.evidenceGaps > 0 ? { label: "Coverage incomplete", tone: "draft" as const }
      : view.totals.failedCalls > 0 ? { label: "Failures observed", tone: "bad" as const }
        : { label: "No observed issues", tone: "good" as const }
    : view.status === "not-recorded" ? { label: "Not recorded", tone: "neutral" as const }
      : { label: "Unavailable", tone: "bad" as const };
  return <Card colors={colors} title="Tool reliability evidence"
    subtitle="A bounded, redacted view of SLP-agent tool outcomes. Coverage gaps mean evidence could not be verified; they are not tool failures."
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
    {!telemetry.error && view?.status === "not-recorded" ? <View style={{ gap: 8 }}>
      <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>No SLP-managed agent turn has produced trustworthy telemetry for this daemon home.</Text>
    </View> : null}
    {!telemetry.error && view?.status === "unavailable" ? <View style={{ gap: 8 }}>
      <Badge colors={colors} label="Telemetry state unavailable" tone="bad" />
      <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>The local state failed validation and was not exposed.</Text>
    </View> : null}
    {!telemetry.error && view?.status === "available" && view.totals ? <>
      <View style={[detail.readout, { borderColor: colors.border }]}>
        <View style={detail.readoutItem}>
          <Text style={[detail.readoutValue, { color: colors.foreground }]}>{view.totals.turnsObserved}</Text>
          <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>Turns observed</Text>
        </View>
        <View style={detail.readoutItem}>
          <Text style={[detail.readoutValue, { color: view.totals.failedCalls > 0 ? colors.statusDanger : colors.foreground }]}>
            {view.totals.failedCalls} / {view.totals.recoveredCalls}
          </Text>
          <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>Failed / recovered</Text>
        </View>
        <View style={detail.readoutItem}>
          <Text style={[detail.readoutValue, { color: view.totals.evidenceGaps > 0 ? colors.statusWarning : colors.foreground }]}>{view.totals.evidenceGaps}</Text>
          <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>Coverage gaps</Text>
        </View>
      </View>
      <KV colors={colors} label="Updated" value={formatTimestamp(view.updatedAt)}
        valueAccessibilityLabel={view.updatedAt ? timestampAccessibilityLabel("Updated", view.updatedAt) : undefined} />
      {view.byCategory.length > 0 ? <View style={{ gap: 6 }}>
        <Text style={[detail.sectionLabel, { color: colors.foreground }]}>Failure categories</Text>
        <View style={styles.chipRow}>{view.byCategory.map(row =>
          <Badge key={row.category} colors={colors} label={`${label(row.category)} · ${row.count}`} tone="bad" />)}</View>
      </View> : null}
      {view.byTool.length > 0 ? <View style={{ gap: 6 }}>
        <Text style={[detail.sectionLabel, { color: colors.foreground }]}>Tools</Text>
        {view.byTool.map(row => <KV key={row.tool} colors={colors} label={row.tool}
          value={`${row.failedCalls} failed · ${row.recoveredCalls} recovered`} />)}
      </View> : null}
      {view.recent.length > 0 ? <View style={{ gap: 8 }}>
        <Text style={[detail.sectionLabel, { color: colors.foreground }]}>Recent failures</Text>
        {view.recent.map((row, index) => <View key={`${row.observedAt}:${index}`}
          style={[detail.evidenceRow, { borderTopColor: colors.border }]}>
          <Badge colors={colors} label={row.recovered ? "Recovered" : label(row.category)} tone={row.recovered ? "good" : "bad"} />
          <KV colors={colors} label="Provider / tool" value={`${row.provider} / ${row.tool}`} />
          <KV colors={colors} label="Observed" value={formatTimestamp(row.observedAt)}
            valueAccessibilityLabel={timestampAccessibilityLabel("Observed", row.observedAt)} />
        </View>)}
        {view.omitted.recent > 0 ? <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>+{view.omitted.recent} older failures omitted.</Text> : null}
      </View> : null}
      {view.gaps.length > 0 ? <View style={{ gap: 8 }}>
        <Text style={[detail.sectionLabel, { color: colors.foreground }]}>Coverage gaps</Text>
        {view.gaps.map((row, index) => <View key={`${row.observedAt}:${index}`}
          style={[detail.evidenceRow, { borderTopColor: colors.border }]}>
          <Text style={[detail.gapTitle, { color: colors.foreground }]}>{gapLabel(row.reason)}</Text>
          <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>Coverage reason: {label(row.reason)}</Text>
          <KV colors={colors} label="Provider / outcome" value={`${row.provider} / ${row.outcome}`} />
          <KV colors={colors} label="Observed" value={formatTimestamp(row.observedAt)}
            valueAccessibilityLabel={timestampAccessibilityLabel("Observed", row.observedAt)} />
        </View>)}
        {view.omitted.gaps > 0 ? <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>+{view.omitted.gaps} older gaps omitted.</Text> : null}
      </View> : null}
      {view.totals.failedCalls === 0 && view.totals.evidenceGaps === 0
        ? <Text style={[styles.mutedSmall, { color: colors.statusSuccess }]}>No tool failures or evidence gaps have been recorded.</Text>
        : null}
    </> : null}
  </Card>;
}

const detail = StyleSheet.create({
  headerActions: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 },
  readout: { borderWidth: 1, flexDirection: "row", flexWrap: "wrap" },
  readoutItem: { flexGrow: 1, flexBasis: 150, minWidth: 0, padding: 14, gap: 3 },
  readoutValue: { fontSize: 23, lineHeight: 28, fontWeight: "700" },
  sectionLabel: { fontSize: 14, lineHeight: 19, fontWeight: "600" },
  evidenceRow: { borderTopWidth: 1, paddingTop: 11, gap: 5 },
  gapTitle: { fontSize: 14, lineHeight: 19, fontWeight: "600" },
});
