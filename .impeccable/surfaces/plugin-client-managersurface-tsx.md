---
version: 1
slug: "plugin-client-managersurface-tsx"
primary_target: "plugin/client/ManagerSurface.tsx"
related_targets: ["plugin/client/overview-dashboard.tsx", "plugin/client/cards/tool-failure-telemetry.tsx"]
---

# SLP Manager Overview

Mode: Operate

Audience: Human operators, Leads and engineers triaging one selected Paseo host and daemon home.

Task: Determine within roughly ten seconds whether SLP is healthy, what evidence is incomplete and which dedicated section should be inspected next. Overview remains read-only apart from refreshing observations.

Constraints: Preserve target isolation, existing Manager navigation, compact/mobile layouts, Paseo themes, progressive technical detail and the distinction between verified zero, missing evidence and read failure. No activation, save, repair or other mutation belongs here.

## Direction contract

THESIS: Evidence has visible weight. The Overview refuses the equal-weight KPI-card grid where healthy, unknown and actionable states all compete equally; one evidence-qualified system statement leads and every supporting fact earns its scale.

OWN-WORLD: Near-paper surfaces, ink-like foreground, a precise foundry-blue accent and semantic warning/danger/success tokens. A strict baseline grid, fine dividers, compact monospace-style metadata and large workhorse type create hierarchy without ornamental chrome. State always has text and structure in addition to colour.

STORY: The operator reads the overall state, sees why confidence is limited, scans four primary facts, then chooses the single attention item or configuration section worth opening. Healthy runtime details remain available but subordinate.

FIRST VIEWPORT: Preserve the Manager rail and target ContextBar. Use one compact summary with a 24px health statement (21px on compact layouts), an inline evidence badge and timestamp, and four facts in the same surface. Runtime and Binding open Maintenance directly. Put the full Needs attention list beside Configuration facts on desktop and stack them on compact layouts. Do not truncate runtime conflicts or saved configuration summaries. Refresh remains a read-only action; missing telemetry must never imply verified health or zero failures.

FORM: Chosen challenger `variable-font-specimen`, translated to a standard cross-platform product shell. The signature move is typographic evidence weight: verified state is heavier and larger, while incomplete evidence stays explicitly labelled and structurally separated. Chosen sketch: `.impeccable/mocks/decision/variable-evidence.html`. List position 6; seed:1749d9e5592f330f.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
