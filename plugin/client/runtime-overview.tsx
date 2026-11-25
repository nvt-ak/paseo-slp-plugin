import { Text, View } from "react-native";
import type { JevViewValue, StatusResult } from "../shared/contracts.ts";
import { Badge, Card, KV, styles } from "./ui-kit.tsx";
import type { Colors } from "./ui-kit.tsx";
import { formatTimestamp, timestampAccessibilityLabel } from "./format-timestamp.ts";

function jevSavedState(view: JevViewValue | null, readError: string | null): string {
  if (readError) return "Read unavailable";
  if (!view) return "Awaiting settings read";
  if (view.error) return "Configuration error; open Routing / Jev";
  if (!view.configured) return "Not configured";
  return view.enabled === true ? "Enabled; inspect capabilities"
    : view.enabled === false ? "Disabled" : "State unavailable";
}

export function jevSummary(view: JevViewValue | null, readError: string | null,
  editor: { dirty: boolean; saved: boolean } = { dirty: false, saved: false }): string {
  const observed = jevSavedState(view, readError);
  if (editor.dirty) return `Unsaved settings · Saved state: ${observed}`;
  if (editor.saved && !readError && view?.configured && !view.error && typeof view.enabled === "boolean") {
    return `Saved settings · ${observed}`;
  }
  return observed;
}

/** Binding identity is server data, never an acceptance or activation oracle. */
export function RuntimeIdentity({ colors, statusView, home, appearance = "card" }: {
  colors: Colors; statusView: StatusResult | null; home: string; appearance?: "card" | "open";
}) {
  const binding = statusView?.binding;
  const same = binding != null && binding.candidateSha256 === statusView?.embeddedCandidateSha256;
  const content = <>
    <KV colors={colors} label={statusView ? "Daemon home (canonical)" : "Daemon home (awaiting inspection)"}
      value={statusView?.target.daemonHome ?? (home || "Not detected — open Maintenance to enter a home.")} />
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
      <View style={{ flex: 1, minWidth: 180, gap: 6 }}>
        <Text style={[styles.fieldLabel, { color: colors.foregroundMuted }]}>Active binding</Text>
        <Text selectable style={[styles.mono, styles.mutedSmall, { color: colors.foreground, flexShrink: 1 }]}>
          {statusView ? binding?.candidateSha256 ?? "No active binding" : "Awaiting inspection"}
        </Text>
      </View>
      <View style={{ flex: 1, minWidth: 180, gap: 6 }}>
        <Text style={[styles.fieldLabel, { color: colors.foregroundMuted }]}>In this plugin</Text>
        <Text selectable style={[styles.mono, styles.mutedSmall, { color: colors.foreground, flexShrink: 1 }]}>
          {statusView?.embeddedCandidateSha256 ?? "Awaiting inspection"}
        </Text>
      </View>
    </View>
      <Badge colors={colors} label={!statusView ? "Awaiting inspection" : !binding ? "Not bound" : same ? "Candidate matches binding" : "Runtime differs from this plugin"}
        tone={!binding ? "neutral" : same ? "good" : "draft"} />
      {binding && !same ? <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>
        Choose Update SLP runtime to use the runtime packaged with this plugin. Reloading the UI does not change the active binding.
      </Text> : null}
      <KV colors={colors} label="Last binding verification"
        value={statusView?.verifiedAt ? formatTimestamp(statusView.verifiedAt) : statusView ? "Not yet verified" : "Awaiting inspection"}
        valueAccessibilityLabel={statusView?.verifiedAt
          ? timestampAccessibilityLabel("Last binding verification", statusView.verifiedAt) : undefined} />
    <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>
      Runtime state and binding verification do not establish project acceptance.
    </Text>
  </>;
  if (appearance === "open") return <View style={styles.runtimeIdentityOpen}>
    <View style={styles.customSectionHeading}>
      <Text style={[styles.profileSectionTitle, { color: colors.foreground }]}>Runtime & binding</Text>
      <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>Read-only identity for the selected daemon and packaged candidate.</Text>
    </View>
    {content}
  </View>;
  return <Card colors={colors} title="Runtime binding">{content}</Card>;
}
