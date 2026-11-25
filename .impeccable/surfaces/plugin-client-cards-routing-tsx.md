---
version: 1
slug: "plugin-client-cards-routing-tsx"
primary_target: "plugin/client/cards/routing.tsx"
related_targets: ["plugin/client/ui-kit.tsx","plugin/client/ManagerSurface.tsx"]
---

# SLP role profiles

Mode: Operate

Audience: A Human operator configuring the next SLP Supervisor and Lead launches from the Paseo plugin.

Task: Compare the two role drafts, edit essential provider and model choices in context, reveal advanced provider settings only when needed, and save/apply with confidence.

Constraints: Preserve target isolation, catalog/manual fallback, read/loading/error states, save/apply confirmation, and compact behavior. Provider and Model remain visible. Wide layout shows both roles; compact layout provides a role switcher. Do not add nested cards, redundant borders, or decorative containers.

## Direction contract

THESIS: Compare before edit. The profile screen is a calm configuration workbench, not a stack of two competing settings cards.

OWN-WORLD: Use the active Paseo theme, open surface, foundry-blue selection/action, one flat comparison rail, typography-led sections, whitespace, and at most a hairline divider between role workbenches. State is communicated by copy and color, not extra boxes.

STORY: Scan provider, model, and change state for Supervisor and Lead; edit the essential choices in parallel; disclose Mode, features, and thinking per role; review one shared dirty/save bar.

FIRST VIEWPORT: Under the Profiles page header, show a concise comparison rail, then two borderless role workbenches side by side on wide screens. Compact screens show a Supervisor/Lead switcher and one workbench. End with one shared action area carrying save/apply state and action.

FORM: Chosen direction is `compare-then-edit`, list position 2, from `seed:543e553ac9f53aa7`. Composition reference: `.impeccable/mocks/decision/profiles-compare-edit.html`.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
