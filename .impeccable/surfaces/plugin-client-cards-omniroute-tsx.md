---
version: 1
slug: "plugin-client-cards-omniroute-tsx"
primary_target: "plugin/client/cards/omniroute.tsx"
related_targets: ["plugin/client/ui-kit.tsx","plugin/client/ManagerSurface.tsx"]
---

# SLP Custom Provider

Mode: Operate

Audience: A Human operator connecting an OpenAI-compatible provider to the selected Paseo daemon.

Task: Save the endpoint, store or remove the write-only credential, understand readiness, then refresh the model catalog used by Profiles and Peer Pool.

Constraints: Preserve target freshness, CAS endpoint writes, write-only credential behavior, permission errors, catalog refresh propagation, loading and disabled states. Use React Native primitives and host theme colors. Wide uses a connection rail plus catalog dock; compact stacks them.

## Direction contract

THESIS: Separate connection setup from the catalog it unlocks. Refuse a long card of equal-weight summary tiles and repeated bordered sections.

OWN-WORLD: Active Paseo theme, an open page field, one quiet `surface1` connection rail, hairline rules inside it, a spacious catalog dock, semantic readiness copy and foundry-blue primary actions.

STORY: The operator sees whether Custom is usable, completes endpoint and credential prerequisites in order, then refreshes models and understands where that catalog is consumed.

FIRST VIEWPORT: The page header leads into a compact readiness statement. On wide screens endpoint and credential occupy a 360–430px left rail; the right dock gives model count, catalog state, refresh action and prerequisite facts the dominant space. Compact stacks connection above catalog without hiding actions.

FORM: Catalog dock, grounded list position 5, selected from `seed:3c56342e1c40d388`. Composition reference: `.impeccable/mocks/decision/custom-catalog-dock.html`.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
