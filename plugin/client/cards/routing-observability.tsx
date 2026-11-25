import { Text, View } from "react-native";
import { useTargetSnapshot } from "../target-async.ts";
import type {
  GetRoutingObservationsRequest,
  GetRoutingObservationsResult,
  RoutingObservationValue,
  TargetValue,
} from "../../shared/contracts.ts";
import type { Colors } from "../ui-kit.tsx";
import { formatTimestamp, timestampAccessibilityLabel } from "../format-timestamp.ts";
import { Badge, Button, KV, styles } from "../ui-kit.tsx";

export function useRoutingObservability({ target, targetKey, callGet }: {
  target: TargetValue | null;
  targetKey: string | null;
  callGet: (input: GetRoutingObservationsRequest) => Promise<GetRoutingObservationsResult>;
}) {
  const snapshot = useTargetSnapshot(target, targetKey,
    target => callGet({ schemaVersion: 1, target }), "routing-observability");
  return {
    data: snapshot.data,
    error: snapshot.error,
    loaded: snapshot.loaded,
    fresh: snapshot.fresh,
    refresh: () => target ? snapshot.reload(target) : Promise.resolve(null),
  };
}

export type RoutingObservabilityState = ReturnType<typeof useRoutingObservability>;

export function routingObservationLabel(row: RoutingObservationValue): string {
  if (row.state === "issued") return row.mode === "shadow" ? "Shadow JEV request issued" : "Armed JEV request issued";
  if (row.state === "declined") return "JEV declined routing";
  if (row.state === "mismatch") return "Lead choice differs from armed JEV";
  if (row.state === "failed") return row.jev === "not-consulted" ? "Routing failed" : "JEV routing failed";
  if (row.mode === "armed") return "Armed JEV selected";
  if (row.mode === "shadow") return "Shadow JEV consulted; Lead selected";
  if (row.origin === "unique") return "Single eligible route selected";
  return "Lead selected without JEV";
}

const tone = (row: RoutingObservationValue): "good" | "draft" | "bad" | "neutral" =>
  row.state === "selected" ? "good" : row.state === "issued" ? "draft" : row.state === "failed" || row.state === "declined" || row.state === "mismatch" ? "bad" : "neutral";

export function RoutingObservabilityCard({ colors, activity }: {
  colors: Colors;
  activity: RoutingObservabilityState;
}) {
  const rows = activity.data?.observations ?? [];
  return <View style={[styles.routingEvidenceSurface, { borderTopColor: colors.border, borderBottomColor: colors.border }]}>
    <View style={styles.routingEvidenceHead}>
      <View style={styles.customSectionHeading}>
        <Text style={[styles.profileSectionTitle, { color: colors.foreground }]}>Routing evidence</Text>
        <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>Redacted activity from the current plugin process. It resets on plugin or daemon restart; slp_operation_get remains the durable evidence source.</Text>
      </View>
      <Button colors={colors} label="Refresh" disabled={!activity.loaded && !activity.error} onPress={() => { void activity.refresh(); }} />
    </View>
    {activity.error ? <View style={{ gap: 8 }}>
      <Badge colors={colors} label="Activity read unavailable" tone="bad" />
      <Text selectable style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>{activity.error}</Text>
    </View> : null}
    {!activity.error && activity.data ? <>
      <KV colors={colors} label="Process observation started" value={formatTimestamp(activity.data.processStartedAt)}
        valueAccessibilityLabel={timestampAccessibilityLabel("Process observation started", activity.data.processStartedAt)} />
      {rows.length === 0 ? <View style={[styles.routingEvidenceEmpty, { backgroundColor: colors.surface1 }]}><Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>No automatic Peer routing has been observed in this plugin process.</Text></View> : null}
      {rows.map(row => <View key={`${row.requestId}:${row.startedAt}`}
        style={[styles.routingEvidenceRow, { borderTopColor: colors.border }]}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
          <Badge colors={colors} label={routingObservationLabel(row)} tone={tone(row)} />
          <Text selectable style={[styles.mono, styles.mutedSmall, { color: colors.foreground }]}>{row.requestId}</Text>
        </View>
        <KV colors={colors} label="Observed" value={formatTimestamp(row.updatedAt)} valueAccessibilityLabel={timestampAccessibilityLabel("Observed", row.updatedAt)} />
        <KV colors={colors} label="Mode / source" value={`${row.mode} / ${row.origin ?? "not selected"}`} />
        <KV colors={colors} label="Route" value={row.optionId ?? "No option selected"} />
        {row.thinkingOptionId ? <KV colors={colors} label="Thinking option" value={row.thinkingOptionId} /> : null}
        {row.decisionReceiptSha256 ? <KV colors={colors} label="Decision receipt SHA-256" value={row.decisionReceiptSha256} /> : null}
        {row.code ? <KV colors={colors} label="Diagnostic code" value={row.code} /> : null}
      </View>)}
    </> : !activity.error ? <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>Loading routing activity…</Text> : null}
  </View>;
}
