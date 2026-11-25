---
version: 1
slug: "plugin-client-cards-worktrees-tsx"
primary_target: "plugin/client/cards/worktrees.tsx"
related_targets: ["plugin/client/ui-kit.tsx","plugin/client/ManagerSurface.tsx","plugin/client/manager-navigation.ts"]
---

# Paseo Worktrees

Mode: Operate

Audience: A Human operator who needs to find, inspect, enter and retire worktrees owned by the currently selected Paseo host.

Task: Scan the complete active worktree inventory, narrow it by name/path/project/branch and lifecycle state, open the corresponding Paseo workspace, and archive an inactive worktree through an explicit confirmation.

Constraints: Paseo remains the lifecycle owner. Read from the host client-state projection, use host navigation to open workspaces, and use the SDK archive primitive only after confirmation. Never shell out to Git, invent a parallel worktree registry, expose cross-host state, or archive running/attention/needs-input work. Preserve compact layout, empty/error states, keyboard focus and long-list usability.

## Direction contract

THESIS: Treat worktrees as an operations index: a narrow filter rail sets scope while a dense, ruled inventory keeps identity and state comparable. Refuse a dashboard of repeated cards or an unbounded list that pushes controls out of reach.

OWN-WORLD: Active Paseo theme, one quiet filter rail, an open inventory desk, compact semantic status marks, tabular change counts and hairline row separators. The signature move is a stable route line from project to branch to worktree path, making ownership legible without decorative chrome.

STORY: Confirm the selected host and inventory count, search or choose a lifecycle scope, scan project/branch/path and dirty evidence, open the workspace for action, then archive only a settled worktree through a focused warning.

FIRST VIEWPORT: The page header reports the selected host's worktree count. On wide screens a 280px filter rail stays beside a flexible inventory desk capped to a usable viewport; compact stacks filters above the naturally flowing list. Each row leads with workspace identity, follows with project → branch → path, then state/diff and familiar Open/Archive actions.

FORM: Worktree operations index, delegated product judgment following the established Manager workbench family from `seed:b8027556fdfdbbe4`.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
