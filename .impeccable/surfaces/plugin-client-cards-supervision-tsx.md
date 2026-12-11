---
version: 1
slug: "plugin-client-cards-supervision-tsx"
primary_target: "plugin/client/cards/supervision.tsx"
related_targets: ["plugin/client/ui-kit.tsx","plugin/client/ManagerSurface.tsx"]
---

# SLP Supervisor

Mode: Operate

Audience: A Human operator deciding which Lead–Peer work Jev monitors, how findings are handled, and whether recent evidence needs attention.

Task: Understand monitoring readiness and consent, choose Lead coverage, verify record-only handling, tune advanced thresholds, save safely, then review findings and coverage gaps. Saved notify recipients are legacy metadata, not a delivery promise. Paseo core owns heartbeats and completion wakes; finding delivery through core is not established by this surface.

Constraints: Preserve explicit consent and disclosure, Jev readiness gates, capability CAS, supervision-config CAS, migration restore, active-agent refresh, unverified identities, retry/error states, navigation to agents and technical details. Use React Native primitives and host theme colors. Wide uses a policy rail plus findings desk; compact stacks them while keeping consent and save semantics visible.

## Direction contract

THESIS: Treat supervision as a monitoring desk: policy is the control plane and findings are the evidence plane. Refuse a long accordion-heavy form that pushes recent findings below every setting.

OWN-WORLD: Active Paseo theme, open page field, one quiet `surface1` policy rail, a ruled findings desk, foundry-blue actions, semantic warning tints, and borderless Lead/Supervisor rows separated by hairlines.

STORY: Confirm whether monitoring can run and what leaves the host, set scope and response, save or recover the policy, then scan findings, clean checks, in-progress cases and unassessed coverage from the same viewport.

FIRST VIEWPORT: A status bar states the current monitoring outcome and consent gate. On wide screens coverage, response and advanced policy sit in a 400px left rail while recent findings and coverage evidence occupy a flexible right desk; compact stacks policy above evidence. One shared action bar closes the policy rail, and disclosure/technical details use inline expansion rather than nested cards.

FORM: Monitor desk, grounded list position 3 and dealt lead, selected by delegated product judgment from `seed:605c4ad6a866a68a`.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
