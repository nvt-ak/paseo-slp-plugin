---
version: 1
slug: "plugin-client-cards-jev-tsx"
primary_target: "plugin/client/cards/jev.tsx"
related_targets: ["plugin/client/ui-kit.tsx","plugin/client/ManagerSurface.tsx","plugin/client/cards/routing.tsx"]
---

# SLP Routing / Jev

Mode: Operate

Audience: A Human operator configuring the decision engine and verifying that bounded routing can run safely for the selected Paseo daemon.

Task: Distinguish saved state from the draft, configure provider/model/endpoint and routing capability, manage the write-only credential, test the saved connection, then inspect redacted routing evidence.

Constraints: Preserve target freshness, raw-file CAS, saved-versus-draft semantics, provider-specific defaults and validation, write-only credential behavior, fail-closed routing, retries, loading/error states and the separate routing-observability view. Use React Native primitives and host theme colors. Wide uses a control rail plus connection dock; compact stacks them without changing action order.

## Direction contract

THESIS: Put the live decision path beside the controls that arm it. Refuse a single long settings card where saved configuration, draft changes, key actions and routing evidence appear equally current.

OWN-WORLD: Active Paseo theme, open page field, one quiet `surface1` control rail, a ruled connection dock, foundry-blue primary action, semantic readiness states, and hairlines between operational facts.

STORY: Read whether Jev and routing are usable, compare the saved provider with the draft, apply connection settings, manage and test the credential against the saved provider, then read routing evidence without mistaking it for configuration.

FIRST VIEWPORT: The page header leads into one readiness bar. On wide screens provider and capability controls occupy a 380px left rail while saved connection, credential and test state occupy a flexible right dock; compact stacks controls above the connection dock. Redacted routing observations follow as a separate flat evidence plane.

FORM: Decision console, grounded list position 3 and dealt lead, selected by delegated product judgment from `seed:605c4ad6a866a68a`.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
