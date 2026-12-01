import { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { usePaseo } from "@getpaseo/plugin/client";
import type { PaseoWorkspace } from "@getpaseo/client";
import { z } from "zod";
import type { StatusResult } from "../../shared/contracts.ts";
import type { ToolImprovementCandidateValue } from "../../shared/tool-failure-improvement.ts";
import type { Colors, ControlState } from "../ui-kit.tsx";
import { Badge, Button, KV, focusRing, styles } from "../ui-kit.tsx";

const ProposalChange = z.object({
  file: z.string().min(1).max(500),
  symbols: z.array(z.string().min(1).max(240)).max(12),
  intent: z.string().min(1).max(1_500),
  proposedDiff: z.string().min(1).max(8_000),
}).strict();

export const SourceImprovementProposal = z.object({
  summary: z.string().min(1).max(2_000),
  rootCause: z.string().min(1).max(2_000),
  confidence: z.number().min(0).max(1),
  recommendation: z.enum(["ready-for-review", "needs-more-evidence", "not-a-repository-fix"]),
  changes: z.array(ProposalChange).max(6),
  tests: z.array(z.string().min(1).max(1_000)).max(12),
  risks: z.array(z.string().min(1).max(1_000)).max(12),
  limitations: z.array(z.string().min(1).max(1_000)).max(12),
}).strict();

export type SourceImprovementProposalValue = z.infer<typeof SourceImprovementProposal>;
type ManagedProfile = StatusResult["managedProfiles"][number];

export const SOURCE_IMPROVEMENT_OUTPUT_SCHEMA: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  required: ["summary", "rootCause", "confidence", "recommendation", "changes", "tests", "risks", "limitations"],
  properties: {
    summary: { type: "string", minLength: 1, maxLength: 2_000 },
    rootCause: { type: "string", minLength: 1, maxLength: 2_000 },
    confidence: { type: "number", minimum: 0, maximum: 1 },
    recommendation: { type: "string", enum: ["ready-for-review", "needs-more-evidence", "not-a-repository-fix"] },
    changes: {
      type: "array", maxItems: 6, items: {
        type: "object", additionalProperties: false,
        required: ["file", "symbols", "intent", "proposedDiff"],
        properties: {
          file: { type: "string", minLength: 1, maxLength: 500 },
          symbols: { type: "array", maxItems: 12, items: { type: "string", minLength: 1, maxLength: 240 } },
          intent: { type: "string", minLength: 1, maxLength: 1_500 },
          proposedDiff: { type: "string", minLength: 1, maxLength: 8_000 },
        },
      },
    },
    tests: { type: "array", maxItems: 12, items: { type: "string", minLength: 1, maxLength: 1_000 } },
    risks: { type: "array", maxItems: 12, items: { type: "string", minLength: 1, maxLength: 1_000 } },
    limitations: { type: "array", maxItems: 12, items: { type: "string", minLength: 1, maxLength: 1_000 } },
  },
};

export function buildSourceImprovementPrompt(candidate: ToolImprovementCandidateValue, runtimeInstruction: string): string {
  return `Analyze a possible source-level fix for this bounded tool-reliability signal.

This is an investigation only. Do not edit or create files, change configuration or durable state, install dependencies, run destructive commands, create commits, push, request permissions, or claim acceptance. Inspect the selected workspace read-only. If the evidence cannot be linked to code in this repository, return no changes and use needs-more-evidence or not-a-repository-fix.

Bounded signal:
- Candidate: ${candidate.id}
- Tool: ${candidate.tool ?? "unknown"}
- Category: ${candidate.category ?? "unknown"}
- Template: ${candidate.template}
- Matching outcomes: ${candidate.occurrences}
- Unchanged repeats: ${candidate.repeatedUnchanged}
- Evidence gaps: ${candidate.evidenceGaps}
- Runtime guidance already available: ${runtimeInstruction}

Return only the requested structured result. Every proposed repository change must identify the repository-relative file, affected symbols, intent, and a reviewable unified-diff excerpt. Do not invent a file or diff when repository evidence is absent. Include the tests that would verify the change, risks, and evidence limitations.`;
}

const workspaceLabel = (workspace: PaseoWorkspace): string =>
  `${workspace.projectDisplayName} / ${workspace.title?.trim() || workspace.name}`;

/** A durable proposal belongs to the registered repository source of truth,
 * not to one of its disposable linked worktrees or managed checkout clones.
 * The list is activity-sorted, so duplicate sessions for the same canonical
 * root retain the most recently active inspectable workspace. */
export function canonicalRepositoryWorkspaces(workspaces: PaseoWorkspace[]): PaseoWorkspace[] {
  const roots = new Set<string>();
  return workspaces.filter(workspace => {
    if (workspace.internal || workspace.background || workspace.archivingAt) return false;
    if (workspace.workspaceKind !== "directory" && workspace.workspaceKind !== "local_checkout") return false;
    const directory = workspace.workspaceDirectory ?? workspace.projectRootPath;
    if (directory !== workspace.projectRootPath || roots.has(workspace.projectRootPath)) return false;
    roots.add(workspace.projectRootPath);
    return true;
  });
}

function recommendationLabel(value: SourceImprovementProposalValue["recommendation"]): string {
  if (value === "ready-for-review") return "Ready for human review";
  if (value === "not-a-repository-fix") return "Not a repository fix";
  return "More evidence needed";
}

export function SourceImprovementInvestigation({ colors, candidate, runtimeInstruction, leadProfile }: {
  colors: Colors;
  candidate: ToolImprovementCandidateValue;
  runtimeInstruction: string;
  leadProfile: ManagedProfile | null;
}) {
  const paseo = usePaseo();
  const generation = useRef(0);
  const [workspaces, setWorkspaces] = useState<PaseoWorkspace[] | null>(null);
  const [selectedId, setSelectedId] = useState("");
  const [loadingWorkspaces, setLoadingWorkspaces] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [proposal, setProposal] = useState<SourceImprovementProposalValue | null>(null);
  const [agentId, setAgentId] = useState<string | null>(null);

  useEffect(() => {
    generation.current++;
    setWorkspaces(null);
    setSelectedId("");
    setLoadingWorkspaces(false);
    setRunning(false);
    setError(null);
    setProposal(null);
    setAgentId(null);
    return () => { generation.current++; };
  }, [candidate.id]);

  const loadWorkspaces = async () => {
    const runGeneration = generation.current;
    setLoadingWorkspaces(true);
    setError(null);
    try {
      const result = await paseo.workspaces.list({
        filter: { includeInternal: false, includeBackground: false },
        sort: [{ key: "activity_at", direction: "desc" }],
        page: { limit: 50 },
      });
      if (runGeneration !== generation.current) return;
      const available = canonicalRepositoryWorkspaces(result.entries);
      setWorkspaces(available);
      setSelectedId(current => available.some(workspace => workspace.id === current) ? current : available[0]?.id ?? "");
    } catch (reason) {
      if (runGeneration === generation.current) setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      if (runGeneration === generation.current) setLoadingWorkspaces(false);
    }
  };

  const investigate = async () => {
    if (!selectedId || !leadProfile?.provider || !leadProfile.model || running) return;
    const runGeneration = generation.current;
    setRunning(true);
    setError(null);
    setProposal(null);
    setAgentId(null);
    try {
      const agent = await paseo.workspaces.ref(selectedId).agents.create({
        config: {
          provider: `${leadProfile.provider}/${leadProfile.model}`,
          ...(leadProfile.modeId ? { modeId: leadProfile.modeId } : {}),
          ...(leadProfile.thinkingOptionId ? { thinkingOptionId: leadProfile.thinkingOptionId } : {}),
          ...(leadProfile.featureValues ? { featureValues: leadProfile.featureValues } : {}),
          systemPrompt: "You are a read-only source investigation agent. Inspect and report only. Never edit files, mutate repository or host state, install dependencies, create commits, push, or request permissions.",
        },
        title: "SLP tool reliability investigation",
        autoArchive: false,
        prompt: buildSourceImprovementPrompt(candidate, runtimeInstruction),
        outputSchema: SOURCE_IMPROVEMENT_OUTPUT_SCHEMA,
        labels: { "paseo-slp.tool-improvement": candidate.id },
      });
      if (runGeneration !== generation.current) return;
      setAgentId(agent.id);
      const result = await agent.waitForFinish();
      if (runGeneration !== generation.current) return;
      if (result.status === "permission") throw new Error("The read-only investigator requested permission. No proposal was accepted; inspect the agent before continuing.");
      if (result.status !== "idle" || !result.lastMessage) {
        throw new Error(result.error || `Investigation ended with status ${result.status} and produced no proposal.`);
      }
      const parsed = SourceImprovementProposal.safeParse(JSON.parse(result.lastMessage));
      if (!parsed.success) throw new Error("The investigator returned an invalid proposal. Inspect its agent transcript; no change was approved or applied.");
      setProposal(parsed.data);
    } catch (reason) {
      if (runGeneration === generation.current) setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      if (runGeneration === generation.current) setRunning(false);
    }
  };

  const selected = workspaces?.find(workspace => workspace.id === selectedId) ?? null;
  const profileReady = Boolean(leadProfile?.provider && leadProfile.model);
  return <View style={[source.section, { borderTopColor: colors.border }]}>
    <View style={source.heading}>
      <Text style={[source.title, { color: colors.foreground }]}>Source-level proposal</Text>
      <Badge colors={colors} label="Proposal only · no apply action" tone="neutral" />
    </View>
    <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>Runtime guidance cannot identify repository files. Start a separate read-only investigation against the canonical repository checkout to produce file, symbol and diff evidence before any source change is considered.</Text>
    <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>Linked worktrees and checkout clones are excluded because a durable fix must target the repository source of truth once, not each disposable copy.</Text>
    <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>The investigator is retained in the selected workspace so its transcript and any unexpected activity remain inspectable.</Text>
    {leadProfile ? <KV colors={colors} label="Investigator mode" value={leadProfile.modeId ?? "Provider default"} /> : null}
    {!profileReady ? <Text style={[styles.mutedSmall, { color: colors.statusWarning }]}>A managed Lead provider and model are required to run repository investigation.</Text> : null}
    {workspaces === null ? <Button colors={colors} label={loadingWorkspaces ? "Loading repositories…" : "Select main repository"}
      disabled={loadingWorkspaces || running} onPress={() => { void loadWorkspaces(); }} /> : null}
    {workspaces?.length === 0 ? <View style={{ gap: 6 }}>
      <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>No canonical repository checkout is available on this host.</Text>
      <Button colors={colors} label="Reload repositories" disabled={loadingWorkspaces} onPress={() => { void loadWorkspaces(); }} />
    </View> : null}
    {workspaces && workspaces.length > 0 ? <>
      <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>Main repository to inspect</Text>
      <ScrollView style={[source.workspaceList, { borderColor: colors.border }]} nestedScrollEnabled showsVerticalScrollIndicator>
        {workspaces.map(workspace => {
          const selectedWorkspace = workspace.id === selectedId;
          return <Pressable key={workspace.id} accessibilityRole="button"
            accessibilityState={{ selected: selectedWorkspace, disabled: running }} disabled={running}
            onPress={() => { setSelectedId(workspace.id); setProposal(null); setError(null); setAgentId(null); }}
            style={(state: ControlState) => [source.workspaceOption,
              { borderBottomColor: colors.border, backgroundColor: selectedWorkspace ? colors.surface2 : colors.surface0 },
              state.focused && focusRing(colors), state.pressed && { opacity: 0.72 }]}
          >
            <Text style={[source.workspaceName, { color: selectedWorkspace ? colors.accent : colors.foreground }]}>{workspaceLabel(workspace)}</Text>
            <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]} numberOfLines={2}>{workspace.workspaceDirectory ?? workspace.projectRootPath}</Text>
          </Pressable>;
        })}
      </ScrollView>
      <KV colors={colors} label="Canonical target" value={selected ? `${workspaceLabel(selected)} · ${selected.projectRootPath}` : "Select a main repository"} />
      <Button colors={colors} label={running ? "Investigating repository…" : "Investigate source-level fix"}
        disabled={running || !selectedId || !profileReady} onPress={() => { void investigate(); }} />
    </> : null}
    {running ? <View accessibilityLiveRegion="polite" style={{ gap: 6 }}>
      <Text style={[styles.mutedSmall, { color: colors.foreground }]}>Inspecting code and preparing a reviewable proposal…</Text>
      <View accessibilityRole="progressbar" accessibilityLabel="Investigating source-level tool reliability fix"
        accessibilityValue={{ text: "In progress" }} style={[source.progressTrack, { backgroundColor: colors.surface2 }]}>
        <View style={[source.progressIndicator, { backgroundColor: colors.accent }]} />
      </View>
    </View> : null}
    {agentId ? <KV colors={colors} label="Investigation agent" value={`${agentId} · retained in the selected workspace for inspection`} /> : null}
    {error ? <Text selectable accessibilityLiveRegion="polite" style={[styles.mutedSmall, { color: colors.statusDanger }]}>{error}</Text> : null}
    {proposal ? <ProposalView colors={colors} proposal={proposal} /> : null}
  </View>;
}

function ProposalView({ colors, proposal }: { colors: Colors; proposal: SourceImprovementProposalValue }) {
  return <View accessibilityLabel="Source improvement proposal" style={[source.proposal, { borderColor: colors.border }]}>
    <View style={source.heading}>
      <Text style={[source.title, { color: colors.foreground }]}>Repository change preview</Text>
      <Badge colors={colors} label={recommendationLabel(proposal.recommendation)}
        tone={proposal.recommendation === "ready-for-review" ? "good" : "draft"} />
    </View>
    <KV colors={colors} label="Summary" value={proposal.summary} />
    <KV colors={colors} label="Root cause" value={proposal.rootCause} />
    <KV colors={colors} label="Confidence" value={`${Math.round(proposal.confidence * 100)}%`} />
    {proposal.changes.length === 0 ? <Text style={[styles.mutedSmall, { color: colors.statusWarning }]}>No repository file is supported by the available evidence.</Text> : proposal.changes.map((change, index) =>
      <View key={`${change.file}:${index}`} style={[source.change, { borderTopColor: colors.border }]}>
        <Text selectable style={[source.file, { color: colors.foreground }]}>{change.file}</Text>
        <KV colors={colors} label="Symbols" value={change.symbols.length > 0 ? change.symbols.join(", ") : "File-level change"} />
        <KV colors={colors} label="Proposed change" value={change.intent} />
        <Text selectable style={[source.diff, { color: colors.foreground, backgroundColor: colors.surface2 }]}>{change.proposedDiff}</Text>
      </View>)}
    <List colors={colors} label="Verification" values={proposal.tests} empty="No verification was proposed." />
    <List colors={colors} label="Risks" values={proposal.risks} empty="No specific risk was identified." />
    <List colors={colors} label="Evidence limitations" values={proposal.limitations} empty="No additional limitation was reported." />
    <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>Review only. This preview cannot approve, edit or apply repository files.</Text>
  </View>;
}

function List({ colors, label, values, empty }: { colors: Colors; label: string; values: string[]; empty: string }) {
  return <View style={{ gap: 4 }}>
    <Text style={[source.listLabel, { color: colors.foregroundMuted }]}>{label}</Text>
    <Text selectable style={[styles.mutedSmall, { color: colors.foreground }]}>{values.length > 0 ? values.map(value => `• ${value}`).join("\n") : empty}</Text>
  </View>;
}

const source = StyleSheet.create({
  section: { borderTopWidth: 1, marginTop: 4, paddingTop: 12, gap: 9 },
  heading: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8 },
  title: { fontSize: 14, lineHeight: 19, fontWeight: "600" },
  workspaceList: { maxHeight: 240, borderWidth: 1 },
  workspaceOption: { borderBottomWidth: 1, paddingHorizontal: 12, paddingVertical: 10, gap: 3 },
  workspaceName: { fontSize: 14, lineHeight: 19, fontWeight: "600" },
  progressTrack: { width: "100%", height: 6, borderRadius: 999, overflow: "hidden" },
  progressIndicator: { width: "45%", height: "100%", borderRadius: 999 },
  proposal: { borderWidth: 1, padding: 12, gap: 9 },
  change: { borderTopWidth: 1, paddingTop: 10, gap: 7 },
  file: { fontSize: 14, lineHeight: 20, fontWeight: "600" },
  diff: { padding: 12, fontSize: 12, lineHeight: 18 },
  listLabel: { fontSize: 12, lineHeight: 17, fontWeight: "600" },
});
