---
version: 1
slug: "plugin-client-cards-peer-pool-tsx"
primary_target: "plugin/client/cards/peer-pool.tsx"
related_targets: ["plugin/client/ui-kit.tsx","plugin/client/ManagerSurface.tsx"]
---

# SLP Peer Pool

Mode: Operate

Audience: A Human operator maintaining the user-scope Peer routing pool in Paseo.

Task: Understand pool health, maintain policy and quota fallback, scan seats, resolve conflicts, edit one seat without losing context, then save or reload the whole pool safely.

Constraints: Preserve CAS reload confirmation, legacy import and preset migration, package-token conflict recovery, catalog/manual fallbacks, copy behavior, loading and error states. Reduce nested cards and borders. Wide uses policy rail plus roster workbench; compact stacks policy above the roster and editor.

## Direction contract

THESIS: Keep routing rules beside the roster they govern. Refuse a long stack of seat cards where policy, state, and save controls disappear between editors.

OWN-WORLD: Active Paseo theme, open content surface, one quiet tinted policy rail, typography-led seat rows, foundry-blue selection/action, semantic warning colors, hairlines only between rows and major work areas.

STORY: Read pool counts and warnings, confirm policy and fallback, scan every seat, open one editor in place, resolve any conflict, then use one whole-pool save/reload bar.

FIRST VIEWPORT: Profiles shell and Peer Pool header lead into a compact status summary. On wide screens a narrow policy/quota rail sits left of a borderless roster with one expanded seat editor; on compact screens policy folds above a single-column roster. The shared save bar closes the work area.

FORM: Policy sidebar, grounded list position 4 and decision card 2, chosen from `seed:3d0b9b7c962e72c3`. Composition reference: `.impeccable/mocks/decision/peer-pool-policy-sidebar.html`.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
