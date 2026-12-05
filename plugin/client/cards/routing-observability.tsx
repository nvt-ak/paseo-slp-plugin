import { useState } from "react";
import { Text, View } from "react-native";
import { useTargetSnapshot } from "../target-async.ts";
import type {
  GetDecisionObservationsRequest,
  GetDecisionObservationsResult,
  DecisionObservationValue,
  TargetValue,
} from "../../shared/contracts.ts";
import type { Colors } from "../ui-kit.tsx";
import { formatTimestamp, timestampAccessibilityLabel } from "../format-timestamp.ts";
import { Badge, Button, ChipSelect, KV, styles } from "../ui-kit.tsx";

export function useRoutingObservability({ target, targetKey, callGet }: {
  target: TargetValue | null;
  targetKey: string | null;
  callGet: (input: GetDecisionObservationsRequest) => Promise<GetDecisionObservationsResult>;
}) {
  const snapshot = useTargetSnapshot(target, targetKey,
    target => callGet({ schemaVersion: 1, target }), "decision-observability");
  return {
    data: snapshot.data,
    error: snapshot.error,
    loaded: snapshot.loaded,
    fresh: snapshot.fresh,
    refresh: () => target ? snapshot.reload(target) : Promise.resolve(null),
  };
}

export type RoutingObservabilityState = ReturnType<typeof useRoutingObservability>;

const kinds = { routing: "Peer routing", workflow: "Workflow approval", supervision: "Supervision assessment" };
const jevLabels = { consulted: "Jev assessed", "not-consulted": "Jev not consulted", failed: "Jev call failed", unknown: "Jev outcome unknown" };
const states: Record<string, string> = {
  issued: "Request issued", selected: "Route selected", declined: "Route declined", mismatch: "Route mismatch", failed: "Routing failed",
  approved: "Approved within declared grant", escalated: "Human decision required", observed: "Observed; not assessed",
  evaluated: "Evaluated; not artifact acceptance", unknown: "Assessment unresolved", suspected_drift: "Suspected drift",
  notification_uncertain: "Notification delivery uncertain",
};
const reasons: Record<string, string> = {
  "human-grant-required": "No Human grant was supplied",
  "grant-expired": "The Human grant has expired",
  "operation-grant-required": "The grant does not list this exact operation",
  "operation-not-delegable": "This operation requires Human authority",
  "human-reserved-decision": "This decision is reserved for Human",
  "unresolved-questions": "Unresolved questions need a Human decision",
  "supervisor-on-behalf-of-human": "Supervisor approval under the supplied Human grant; no execution authority",
};
const tone = (row: DecisionObservationValue): "good" | "draft" | "bad" | "neutral" =>
  ["selected", "approved"].includes(row.state) ? "good" : row.state === "issued" ? "draft"
    : ["failed", "declined", "mismatch", "suspected_drift", "notification_uncertain"].includes(row.state) ? "bad" : "neutral";

export function RoutingObservabilityCard({ colors, activity }: {
  colors: Colors;
  activity: RoutingObservabilityState;
}) {
  const [filter, setFilter] = useState<"all" | DecisionObservationValue["kind"]>("all");
  const allRows = activity.data?.observations ?? [];
  const rows = filter === "all" ? allRows : allRows.filter(row => row.kind === filter);
  return <View style={[styles.routingEvidenceSurface, { borderTopColor: colors.border, borderBottomColor: colors.border }]}>
    <View style={styles.routingEvidenceHead}>
      <View style={styles.customSectionHeading}>
        <Text style={[styles.profileSectionTitle, { color: colors.foreground }]}>Decision evidence</Text>
        <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>Recent Peer routing, workflow approvals and supervision assessments. Metadata only; this view grants no authority and is not an acceptance record.</Text>
      </View>
      <Button colors={colors} label="Refresh" disabled={!activity.loaded && !activity.error} onPress={() => { void activity.refresh(); }} />
    </View>
    {activity.error ? <View style={{ gap: 8 }}>
      <Badge colors={colors} label="Decision evidence unavailable" tone="bad" />
      <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>Could not read decision evidence. Refresh to try again; no decision outcome can be inferred.</Text>
    </View> : null}
    {!activity.error && activity.data ? <>
      <KV colors={colors} label="Process observation started" value={formatTimestamp(activity.data.processStartedAt)}
        valueAccessibilityLabel={timestampAccessibilityLabel("Process observation started", activity.data.processStartedAt)} />
      <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>Counts cover retained records, not lifetime decisions. Routing resets on plugin restart; up to 64 workflow records and retained supervision cases can survive restart. Full receipts remain the evidence of record.</Text>
      <ChipSelect<"all" | DecisionObservationValue["kind"]> colors={colors} value={filter} onChange={setFilter}
        options={[
          { value: "all", label: `All (${allRows.length})` },
          ...(["routing", "workflow", "supervision"] as const).map(kind => ({ value: kind,
            label: `${kinds[kind]} (${allRows.filter(row => row.kind === kind).length})` })),
        ]} />
      {activity.data.sources.filter(source => source.status !== "available").map(source => <Text key={source.kind}
        style={[styles.mutedSmall, { color: source.status === "unavailable" ? colors.statusWarning : colors.foregroundMuted }]}>
        {`${kinds[source.kind]}: ${source.status === "unavailable" ? "evidence unavailable or incomplete; counts may be partial" : "no retained records"}.`}
      </Text>)}
      {activity.data.sources.filter(source => source.omitted > 0).map(source => <Text key={`omitted:${source.kind}`}
        style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>
        {`${kinds[source.kind]}: ${source.omitted} older retained records are not shown.`}
      </Text>)}
      {rows.length === 0 ? <View style={[styles.routingEvidenceEmpty, { backgroundColor: colors.surface1 }]}><Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>No retained records in this view. Approval prompts that never invoke workflow-decide are not captured; missing records do not prove Jev was bypassed.</Text></View> : null}
      {rows.map((row, index) => <View key={`${row.kind}:${row.id}:${row.updatedAt}:${index}`}
        style={[styles.routingEvidenceRow, { borderTopColor: colors.border }]}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
          <Badge colors={colors} label={kinds[row.kind]} tone="neutral" />
          <Badge colors={colors} label={states[row.state] ?? row.state} tone={tone(row)} />
          <Text selectable style={[styles.mono, styles.mutedSmall, { color: colors.foreground }]}>{row.id}</Text>
        </View>
        <KV colors={colors} label="Observed" value={formatTimestamp(row.updatedAt)} valueAccessibilityLabel={timestampAccessibilityLabel("Observed", row.updatedAt)} />
        <KV colors={colors} label="Jev" value={jevLabels[row.jev]} />
        {row.mode ? <KV colors={colors} label="Mode / source" value={row.mode} /> : null}
        {row.optionId ? <KV colors={colors} label="Route" value={row.optionId} /> : null}
        {row.thinkingOptionId ? <KV colors={colors} label="Thinking option" value={row.thinkingOptionId} /> : null}
        {row.receiptSha256 ? <KV colors={colors} label="Decision receipt SHA-256" value={row.receiptSha256} /> : null}
        {row.reason ? <KV colors={colors} label="Reason" value={reasons[row.reason] ?? row.reason} /> : null}
        <KV colors={colors} label="Retention" value={row.retention === "process" ? "Current plugin process" : "Retained on this daemon"} />
      </View>)}
    </> : !activity.error ? <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>Loading decision evidence…</Text> : null}
  </View>;
}
