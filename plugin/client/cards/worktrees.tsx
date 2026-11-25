import { useMemo, useState } from "react";
import { usePaseo, useWorkspace, useWorkspaces } from "@getpaseo/plugin/client";
import type { PluginScreenProps, WorkspaceRef } from "@getpaseo/plugin/client";
import type { PluginWorkspaceSnapshot } from "@getpaseo/plugin";
import { Modal } from "@getpaseo/plugin/client/react-native";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { Badge, Button, ChipSelect, focusRing, styles } from "../ui-kit.tsx";
import type { Colors, ControlState } from "../ui-kit.tsx";

type WorktreeFilter = "all" | "active" | "done" | "failed";

const ACTIVE_STATUSES = new Set(["running", "attention", "needs_input"]);

const includesSearch = (workspace: PluginWorkspaceSnapshot, search: string): boolean => {
  const needle = search.trim().toLocaleLowerCase();
  if (!needle) return true;
  return [workspace.name, workspace.title, workspace.projectDisplayName, workspace.directory, workspace.branch]
    .some(value => value?.toLocaleLowerCase().includes(needle));
};

const includesStatus = (workspace: PluginWorkspaceSnapshot, filter: WorktreeFilter): boolean =>
  filter === "all" || (filter === "active" ? ACTIVE_STATUSES.has(workspace.status) : workspace.status === filter);

const stateTone = (status: PluginWorkspaceSnapshot["status"]): "good" | "draft" | "bad" | "neutral" =>
  status === "failed" ? "bad" : status === "done" ? "good" : ACTIVE_STATUSES.has(status) ? "draft" : "neutral";

const stateLabel = (workspace: PluginWorkspaceSnapshot): string => {
  if (workspace.archivingAt) return "Archiving";
  if (workspace.status === "needs_input") return "Needs input";
  return workspace.status.charAt(0).toUpperCase() + workspace.status.slice(1);
};

function WorktreeRow({ colors, workspaceRef, hostId, search, filter, navigation }: {
  colors: Colors;
  workspaceRef: WorkspaceRef;
  hostId: string;
  search: string;
  filter: WorktreeFilter;
  navigation: PluginScreenProps["navigation"];
}) {
  const paseo = usePaseo();
  const workspace = useWorkspace(workspaceRef);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!workspace || !includesSearch(workspace, search) || !includesStatus(workspace, filter)) return null;

  const isActive = ACTIVE_STATUSES.has(workspace.status);
  const canArchive = !isActive && !workspace.archivingAt && !archiving;
  const branch = workspace.branch || "Detached / branch unavailable";
  const diff = workspace.diffStat
    ? `+${workspace.diffStat.additions} / −${workspace.diffStat.deletions}`
    : "Changes unavailable";
  const archive = async () => {
    if (!canArchive) return;
    setArchiving(true);
    setError(null);
    try {
      const result = await paseo.workspaces.ref(workspace.ref).archive();
      if (result.error) throw new Error(result.error);
      setConfirmOpen(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Archive failed. Try again from Paseo.");
    } finally {
      setArchiving(false);
    }
  };

  const openWorkspace = () => navigation?.openWorkspace({
    workspaceId: workspace.id,
    serverId: hostId,
    ...(navigation.supportsFocusHost ? { focusHost: true } : {}),
  });
  return <View style={[styles.worktreeRow, { borderTopColor: colors.border }]}>
    <View style={styles.worktreeRowMain}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Open worktree ${workspace.name}`}
        onPress={openWorkspace}
        style={(state: ControlState) => [styles.worktreeIdentity, state.focused && focusRing(colors), state.pressed && { opacity: 0.72 }]}
      >
        <Text style={[styles.worktreeName, { color: colors.foreground }]} numberOfLines={1}>{workspace.name}</Text>
        <Text style={[styles.worktreeRoute, { color: colors.foregroundMuted }]} numberOfLines={2}>
          {workspace.projectDisplayName} → {branch} → {workspace.directory}
        </Text>
      </Pressable>
      <View style={styles.worktreeStateColumn}>
        <Badge colors={colors} label={stateLabel(workspace)} tone={stateTone(workspace.status)} />
        <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>{diff}</Text>
      </View>
    </View>
    {error ? <Text accessibilityLiveRegion="polite" selectable style={[styles.mutedSmall, { color: colors.statusDanger }]}>{error}</Text> : null}
    <View style={styles.chipRow}>
      {navigation?.openWorkspace ? <Button colors={colors} label="Open workspace"
        onPress={openWorkspace} /> : null}
      <Button colors={colors} kind="danger" label={archiving ? "Archiving…" : "Archive"}
        disabled={!canArchive} onPress={() => setConfirmOpen(true)} />
      {isActive ? <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>Settle active work before archiving.</Text> : null}
    </View>
    <Modal title="Archive worktree" open={confirmOpen} onOpenChange={setConfirmOpen}>
      <Modal.Content>
        <View style={{ gap: 12 }}>
          <Text style={[styles.profileSectionTitle, { color: colors.foreground }]}>Archive {workspace.name}?</Text>
          <Text style={[styles.muted, { color: colors.foregroundMuted }]}>Paseo will remove this worktree from the active workspace list. This does not run a Git command from SLP.</Text>
          <Text selectable style={[styles.mutedSmall, styles.mono, { color: colors.foregroundMuted }]}>{workspace.directory}</Text>
          <View style={styles.chipRow}>
            <Button colors={colors} label="Cancel" disabled={archiving} onPress={() => setConfirmOpen(false)} />
            <Button colors={colors} kind="danger" label={archiving ? "Archiving…" : "Archive worktree"}
              disabled={archiving} onPress={() => void archive()} />
          </View>
        </View>
      </Modal.Content>
    </Modal>
  </View>;
}

export function WorktreesCard({ colors, compact, hostId, navigation }: {
  colors: Colors;
  compact: boolean;
  hostId: string;
  navigation: PluginScreenProps["navigation"];
}) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<WorktreeFilter>("all");
  const query = useMemo(() => ({
    hosts: [hostId],
    where: (workspace: PluginWorkspaceSnapshot) => workspace.kind === "worktree" && !workspace.background,
    orderBy: (left: PluginWorkspaceSnapshot, right: PluginWorkspaceSnapshot) =>
      (right.lastPromptAt ?? right.createdAt ?? "").localeCompare(left.lastPromptAt ?? left.createdAt ?? ""),
  }), [hostId]);
  const worktrees = useWorkspaces(query) as readonly WorkspaceRef[];
  const filteredQuery = useMemo(() => ({
    ...query,
    where: (workspace: PluginWorkspaceSnapshot) => query.where(workspace)
      && includesSearch(workspace, search) && includesStatus(workspace, filter),
  }), [filter, query, search]);
  const visibleWorktrees = useWorkspaces(filteredQuery) as readonly WorkspaceRef[];
  const list = <View style={styles.worktreeRows}>
    {visibleWorktrees.map(ref => <WorktreeRow key={ref.key} colors={colors} workspaceRef={ref} hostId={hostId}
      search={search} filter={filter} navigation={navigation} />)}
  </View>;

  return <View style={styles.worktreeSurface}>
    <View style={[styles.worktreeSummaryBar, { backgroundColor: colors.surface1 }]}>
      <View style={styles.worktreeSummaryCopy}>
        <Text style={[styles.profileSectionTitle, { color: colors.foreground }]}>{worktrees.length} worktree{worktrees.length === 1 ? "" : "s"} in active inventory</Text>
        <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>Live Paseo inventory for the selected host. Archived worktrees leave this active view.</Text>
      </View>
      <Badge colors={colors} label="Host scoped" tone="managed" />
    </View>
    <View style={[styles.worktreeWorkbenchGrid, compact && styles.worktreeWorkbenchGridCompact]}>
      <View style={[styles.worktreeFilterRail, compact && styles.worktreeFilterRailCompact, { backgroundColor: colors.surface1 }]}>
        <View style={styles.customSectionHeading}>
          <Text style={[styles.profileSectionTitle, { color: colors.foreground }]}>Find a worktree</Text>
          <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>Search title, project, branch or path.</Text>
        </View>
        <TextInput value={search} onChangeText={setSearch} placeholder="Search worktrees"
          placeholderTextColor={colors.foregroundMuted} accessibilityLabel="Search worktrees"
          style={[styles.input, { color: colors.foreground, borderColor: colors.border, backgroundColor: colors.surface0 }]} />
        <View style={{ gap: 7 }}>
          <Text style={[styles.fieldLabel, { color: colors.foreground }]}>Lifecycle</Text>
          <ChipSelect<WorktreeFilter> colors={colors} value={filter} onChange={setFilter} variant="choice" options={[
            { label: "All", value: "all" }, { label: "Active", value: "active" },
            { label: "Done", value: "done" }, { label: "Failed", value: "failed" },
          ]} />
        </View>
        <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>Archive is intentionally unavailable while work is running, waiting for input or needs attention.</Text>
      </View>
      <View style={[styles.worktreeInventoryDesk, { borderTopColor: colors.border, borderBottomColor: colors.border }]}>
        <View style={styles.worktreeInventoryHead}>
          <View style={styles.customSectionHeading}>
            <Text style={[styles.profileSectionTitle, { color: colors.foreground }]}>Worktree inventory</Text>
            <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>Project → branch → path stays visible for identity checks.</Text>
          </View>
        </View>
        {worktrees.length === 0 ? <View style={[styles.worktreeEmpty, { backgroundColor: colors.surface1 }]}>
          <Text style={[styles.profileSectionTitle, { color: colors.foreground }]}>No active worktrees</Text>
          <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>Create or open a worktree in Paseo; it will appear here automatically.</Text>
        </View> : visibleWorktrees.length === 0 ? <View style={[styles.worktreeEmpty, { backgroundColor: colors.surface1 }]}>
          <Text style={[styles.profileSectionTitle, { color: colors.foreground }]}>No matching worktrees</Text>
          <Text style={[styles.mutedSmall, { color: colors.foregroundMuted }]}>Clear the search or choose another lifecycle filter.</Text>
        </View> : compact ? list : <ScrollView style={styles.worktreeList} contentContainerStyle={styles.worktreeListContent}>{list}</ScrollView>}
      </View>
    </View>
  </View>;
}
