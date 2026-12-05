import { Pressable, StyleSheet, Text, View } from "react-native";
import type { StatusResult } from "../shared/contracts.ts";
import type { ManagerSectionId } from "./manager-navigation.ts";
import type { Colors, ControlState } from "./ui-kit.tsx";
import { Badge, Button, focusRing, styles } from "./ui-kit.tsx";
import type { ToolFailureTelemetryCardState } from "./cards/tool-failure-telemetry.tsx";
import { formatTimestamp, timestampAccessibilityLabel } from "./format-timestamp.ts";

type ConfigurationFact = {
  label: string;
  value: string;
  section: ManagerSectionId;
};

type Attention = {
  id: string;
  title: string;
  detail: string;
  tone: "warning" | "bad";
  action?: { label: string; section: ManagerSectionId };
};

const bindingLabel = (status: StatusResult | null) => {
  if (!status) return "Awaiting inspection";
  if (!status.binding) return "Not bound";
  return status.binding.candidateSha256 === status.embeddedCandidateSha256 ? "Current" : "Update available";
};

const runtimeTone = (state: StatusResult["state"] | null): "good" | "warning" | "bad" | "neutral" =>
  state === "ACTIVE" ? "good" : state === "RECOVERY_REQUIRED" ? "bad"
    : state === "ACTIVATING" || state === "DEACTIVATING" ? "warning" : "neutral";

function Metric({ colors, label, value, tone = "neutral", onPress }: {
  colors: Colors;
  label: string;
  value: string;
  tone?: "good" | "warning" | "bad" | "neutral";
  onPress?: () => void;
}) {
  const valueColor = tone === "good" ? colors.statusSuccess : tone === "warning" ? colors.statusWarning
    : tone === "bad" ? colors.statusDanger : colors.foreground;
  const content = <>
    <Text style={[local.metricLabel, { color: colors.foregroundMuted }]}>{label}</Text>
    <Text style={[local.metricValue, { color: valueColor }]}>{value}</Text>
    {onPress ? <Text style={[local.metricLink, { color: colors.accent }]}>Inspect runtime</Text> : null}
  </>;
  return onPress ? <Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${value}. Inspect runtime`}
    onPress={onPress} style={(state: ControlState) => [local.metric, { borderColor: colors.border },
      state.hovered && { backgroundColor: colors.surface2 }, state.focused && focusRing(colors),
      state.pressed && { opacity: 0.72 }]}>{content}</Pressable>
    : <View style={[local.metric, { borderColor: colors.border }]}>{content}</View>;
}

function ConfigurationRow({ colors, fact, onOpen }: {
  colors: Colors;
  fact: ConfigurationFact;
  onOpen(section: ManagerSectionId): void;
}) {
  return <Pressable
    accessibilityRole="button"
    accessibilityLabel={`Open ${fact.label}: ${fact.value}`}
    onPress={() => onOpen(fact.section)}
    style={(state: ControlState) => [
      local.configurationRow,
      { borderTopColor: colors.border },
      state.hovered && { backgroundColor: colors.surface2 },
      state.focused && focusRing(colors),
      state.pressed && { opacity: 0.72 },
    ]}
  >
    <View style={local.configurationCopy}>
      <Text style={[local.configurationLabel, { color: colors.foreground }]}>{fact.label}</Text>
      <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>{fact.value}</Text>
    </View>
    <Text style={[local.openLabel, { color: colors.accent }]}>Open</Text>
  </Pressable>;
}

export function OverviewDashboard({ colors, compact, status, conflicts, telemetry, configuration, onOpenSection }: {
  colors: Colors;
  compact: boolean;
  status: StatusResult | null;
  conflicts: { code: string; message: string }[];
  telemetry: ToolFailureTelemetryCardState;
  configuration: ConfigurationFact[];
  onOpenSection(section: ManagerSectionId): void;
}) {
  const toolView = telemetry.data;
  const totals = toolView?.status === "available" ? toolView.totals : null;
  const last24Hours = toolView?.status === "available" ? toolView.windows?.last24Hours : null;
  const deskGapCount = status?.deskTransport
    ? status.deskTransport.gaps.length + status.deskTransport.omitted : 0;
  const binding = bindingLabel(status);
  const bindingNeedsAttention = status !== null && binding !== "Current";
  const coverageGaps = last24Hours?.evidenceGaps ?? null;
  const infrastructureFailures = last24Hours?.infrastructureFailures ?? null;
  const repeatedUnchanged = last24Hours?.repeatedUnchanged ?? null;
  const telemetryUnavailable = telemetry.error !== null || toolView?.status === "unavailable";
  const telemetryMissing = toolView?.status === "not-recorded";
  const telemetryPending = !telemetry.error && !toolView;
  const attention: Attention[] = [];

  if (status?.state === "RECOVERY_REQUIRED") attention.push({
    id: "runtime-recovery", title: "Runtime recovery is required",
    detail: "Inspect the recorded operation and recovery subject before attempting another mutation.",
    tone: "bad", action: { label: "Open Maintenance", section: "maintenance" },
  });
  if (conflicts.length > 0) attention.push(...conflicts.map((conflict, index) => ({
    id: `conflict:${index}`, title: conflict.code,
    detail: conflict.message, tone: "bad" as const,
    action: { label: "Inspect runtime", section: "maintenance" as const },
  })));
  if (bindingNeedsAttention) attention.push({
    id: "binding", title: binding,
    detail: binding === "Not bound" ? "No active SLP runtime binding has been verified for this daemon home."
      : "The active runtime differs from the candidate packaged with this plugin.",
    tone: "warning", action: { label: "Open Maintenance", section: "maintenance" },
  });
  if (deskGapCount > 0) attention.push({
    id: "desk", title: "Desk transport coverage is incomplete",
    detail: `${deskGapCount} existing session${deskGapCount === 1 ? "" : "s"} cannot use the bound SLP formation path.`,
    tone: "warning", action: { label: "Inspect runtime", section: "maintenance" },
  });
  if (telemetryUnavailable) attention.push({
    id: "telemetry-unavailable", title: "Tool reliability evidence is unavailable",
    detail: "The bounded telemetry view could not be read or did not pass validation.", tone: "warning",
  });
  else if (telemetryMissing) attention.push({
    id: "telemetry-missing", title: "Tool reliability has not been observed yet",
    detail: "No SLP-managed turn has produced a trustworthy telemetry record for this daemon home.", tone: "warning",
  });
  else if ((coverageGaps ?? 0) > 0) attention.push({
    id: "coverage", title: "Tool-history coverage is incomplete",
    detail: `${coverageGaps} completed turn${coverageGaps === 1 ? "" : "s"} could not be assigned an exact history boundary.`,
    tone: "warning",
  });
  if ((infrastructureFailures ?? 0) > 0) attention.push({
    id: "tool-failures", title: "Tool infrastructure failures were observed",
    detail: `${infrastructureFailures} infrastructure failure${infrastructureFailures === 1 ? "" : "s"} in the last 24 hours; ${totals?.exactRecoveries ?? 0} exact retry recoveries recorded in v2 evidence.`,
    tone: "warning",
  });
  if ((repeatedUnchanged ?? 0) > 0) attention.push({
    id: "unchanged-retries", title: "Failed requests were repeated unchanged",
    detail: `${repeatedUnchanged} unchanged failed request${repeatedUnchanged === 1 ? " was" : "s were"} repeated in the last 24 hours. Review the deterministic remediation before another attempt.`,
    tone: "warning",
  });

  const runtimeCritical = status?.state === "RECOVERY_REQUIRED" || conflicts.length > 0;
  const evidenceIncomplete = telemetryPending || telemetryUnavailable || telemetryMissing || (coverageGaps ?? 0) > 0;
  const title = !status ? "Awaiting inspection."
    : runtimeCritical ? "Runtime needs attention."
      : status.state === "INACTIVE" ? "SLP is not active."
        : status.state === "ACTIVE" && (infrastructureFailures ?? 0) > 0 ? "Running. Infrastructure failures observed."
          : status.state === "ACTIVE" && (repeatedUnchanged ?? 0) > 0 ? "Running. Repeated requests need attention."
          : status.state === "ACTIVE" && telemetryPending ? "Running. Evidence pending."
            : status.state === "ACTIVE" && evidenceIncomplete ? "Running. Evidence incomplete."
            : status.state === "ACTIVE" && bindingNeedsAttention ? "Running. Binding needs attention."
              : status.state === "ACTIVE" ? "Running. Evidence verified."
                : `${status.state.toLowerCase().replaceAll("_", " ")}.`;
  const explanation = !status ? "Inspect this daemon home to establish current runtime and binding state."
    : runtimeCritical ? "Resolve runtime conflicts before treating the environment as ready."
      : (infrastructureFailures ?? 0) > 0 ? "Runtime is available; investigate the observed infrastructure failures and exact retry evidence below."
        : (repeatedUnchanged ?? 0) > 0 ? "Runtime is available; repeated unchanged requests need a corrected request or fresh state evidence."
        : telemetryPending ? "Runtime state is available while bounded tool reliability evidence is still loading."
          : evidenceIncomplete ? "Runtime state is available, but tool-history coverage cannot support a complete reliability claim."
          : bindingNeedsAttention ? "Runtime is available, but its active binding is not current."
            : "Runtime, binding and available evidence show no issue requiring action.";
  const evidenceLabel = telemetryUnavailable ? "Unavailable" : telemetryMissing ? "Not recorded"
    : (coverageGaps ?? 0) > 0 ? "Incomplete" : toolView?.status === "available" ? "Verified" : "Loading";

  return <View style={local.stack}>
    <View style={[local.summary, { borderColor: colors.border, backgroundColor: colors.surface1 }]}>
    <View style={[local.statement, compact && local.statementCompact]}>
      <View style={local.statementCopy}>
        <Text style={[local.statementTitle, compact && local.statementTitleCompact, { color: colors.foreground }]}>{title}</Text>
        <Text style={[local.statementBody, { color: colors.foregroundMuted }]}>{explanation}</Text>
      </View>
      <View style={[local.evidence, compact && local.evidenceCompact]}>
        <Badge colors={colors} label={`Evidence · ${evidenceLabel}`} tone={evidenceIncomplete ? "draft" : "neutral"} />
        <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}
          accessibilityLabel={toolView?.updatedAt ? timestampAccessibilityLabel("Tool evidence updated", toolView.updatedAt) : undefined}>
          {toolView?.updatedAt ? `Tool evidence updated ${formatTimestamp(toolView.updatedAt)}` : "Waiting for a bounded tool-evidence read"}
        </Text>
      </View>
    </View>

    <View style={[local.metrics, { borderTopColor: colors.border }]}>
      <Metric colors={colors} label="Runtime" value={status?.state ?? "Unknown"} tone={runtimeTone(status?.state ?? null)}
        onPress={() => onOpenSection("maintenance")} />
      <Metric colors={colors} label="Binding" value={binding}
        onPress={() => onOpenSection("maintenance")}
        tone={binding === "Current" ? "good" : bindingNeedsAttention ? "warning" : "neutral"} />
      <Metric colors={colors} label="Infra failures · 24h" value={infrastructureFailures === null ? "—" : String(infrastructureFailures)}
        tone={(infrastructureFailures ?? 0) > 0 ? "bad" : infrastructureFailures === 0 ? "good" : "neutral"} />
      <Metric colors={colors} label="Coverage gaps · 24h" value={coverageGaps === null ? "—" : String(coverageGaps)}
        tone={(coverageGaps ?? 0) > 0 ? "warning" : coverageGaps === 0 ? "good" : "neutral"} />
    </View>
    </View>

    <View style={[local.columns, compact && local.columnsCompact]}>
      <View style={[local.attention, { borderColor: colors.border, backgroundColor: colors.surface1 }]}>
        <View style={local.sectionHeader}>
          <Text style={[local.sectionTitle, { color: colors.foreground }]}>Needs attention</Text>
          <Badge colors={colors} label={attention.length === 0 ? "Clear" : String(attention.length)}
            tone={attention.some(item => item.tone === "bad") ? "bad" : attention.length ? "draft" : "good"} />
        </View>
        {attention.length === 0 ? <Text style={[styles.muted, { color: colors.foregroundMuted }]}>No observed condition currently needs investigation.</Text> : null}
        {attention.map(item => <View key={item.id} style={[local.attentionRow, { borderTopColor: colors.border }]}>
          <View style={[local.stateMark, { backgroundColor: item.tone === "bad" ? colors.statusDanger : colors.statusWarning }]} />
          <View style={local.attentionCopy}>
            <Text style={[local.attentionTitle, { color: colors.foreground }]}>{item.title}</Text>
            <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>{item.detail}</Text>
          </View>
          {item.action ? <Button colors={colors} label={item.action.label} onPress={() => onOpenSection(item.action!.section)} /> : null}
        </View>)}
        {(telemetryUnavailable || telemetryMissing || (coverageGaps ?? 0) > 0
          || (infrastructureFailures ?? 0) > 0 || (repeatedUnchanged ?? 0) > 0)
          ? <Button colors={colors} label="Refresh tool evidence" onPress={() => { void telemetry.refresh(); }} /> : null}
      </View>

      <View style={[local.configuration, compact && local.configurationCompact, { borderColor: colors.border, backgroundColor: colors.surface1 }]}>
        <Text style={[local.sectionTitle, { color: colors.foreground }]}>Configuration facts</Text>
        <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>Open the responsible section to review or change a saved setting.</Text>
        {configuration.map(fact => <ConfigurationRow key={fact.section} colors={colors} fact={fact} onOpen={onOpenSection} />)}
      </View>
    </View>
  </View>;
}

const local = StyleSheet.create({
  stack: { gap: 12 },
  summary: { borderWidth: 1, borderRadius: 12 },
  statement: { padding: 16, flexDirection: "row", gap: 20, alignItems: "flex-start" },
  statementCompact: { padding: 14, flexDirection: "column", alignItems: "stretch", gap: 10 },
  statementCopy: { flex: 1, minWidth: 0, gap: 5 },
  statementTitle: { fontSize: 24, lineHeight: 30, fontWeight: "700", letterSpacing: -0.35 },
  statementTitleCompact: { fontSize: 21, lineHeight: 27 },
  statementBody: { fontSize: 14, lineHeight: 20, maxWidth: 680 },
  evidence: { width: 230, maxWidth: "100%", gap: 5, alignItems: "flex-start" },
  evidenceCompact: { width: "100%" },
  metrics: { flexDirection: "row", flexWrap: "wrap", borderTopWidth: 1 },
  metric: { paddingVertical: 12, paddingHorizontal: 14, gap: 4, flexGrow: 1, flexBasis: 155, minWidth: 0 },
  metricLabel: { fontSize: 12, lineHeight: 16 },
  metricValue: { fontSize: 18, lineHeight: 24, fontWeight: "700", fontVariant: ["tabular-nums"] },
  metricLink: { fontSize: 12, lineHeight: 16, fontWeight: "600" },
  columns: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  columnsCompact: { flexDirection: "column" },
  attention: { flex: 1.35, minWidth: 0, width: "100%", borderWidth: 1, borderRadius: 12, padding: 14, gap: 10 },
  configuration: { flex: 0.85, minWidth: 0, width: "100%", borderWidth: 1, borderRadius: 12, padding: 14, gap: 6 },
  configurationCompact: { flex: 0 },
  sectionHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  sectionTitle: { fontSize: 16, lineHeight: 22, fontWeight: "700" },
  attentionRow: { borderTopWidth: 1, paddingTop: 10, flexDirection: "row", flexWrap: "wrap", alignItems: "flex-start", gap: 8 },
  stateMark: { width: 9, height: 9, borderRadius: 5, marginTop: 5 },
  attentionCopy: { flex: 1, minWidth: 150, gap: 3 },
  attentionTitle: { fontSize: 14, lineHeight: 19, fontWeight: "600" },
  configurationRow: { minHeight: 52, borderTopWidth: 1, paddingVertical: 10, paddingHorizontal: 3, flexDirection: "row", alignItems: "center", gap: 10 },
  configurationCopy: { flex: 1, minWidth: 0, gap: 2 },
  configurationLabel: { fontSize: 14, lineHeight: 19, fontWeight: "600" },
  openLabel: { fontSize: 13, lineHeight: 18, fontWeight: "700" },
});
