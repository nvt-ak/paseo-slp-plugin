---
version: 1
slug: "plugin-client-runtime-overview-tsx"
primary_target: "plugin/client/runtime-overview.tsx"
related_targets: ["plugin/client/ManagerSurface.tsx","plugin/client/ui-kit.tsx"]
---

# SLP Maintenance

Mode: Operate

Audience: A Human operator verifying the selected Paseo daemon runtime and performing guarded activation, recovery or deactivation.

Task: Understand runtime state and binding identity, confirm exclusive mutation authority and daemon home, activate or update the runtime, inspect or finish interrupted operations, override executable paths only when necessary, and deactivate safely.

Constraints: Preserve fresh-status gating, two explicit authority confirmations, canonical daemon-home visibility, operation-id tracking, uncertain-outcome recovery, CAS-bound deactivation, reconcile validation, provider executable overrides and all existing notices. Use React Native primitives and host theme colors. Wide uses runtime evidence beside a guarded control rail; compact stacks evidence above controls.

## Direction contract

THESIS: Separate runtime evidence from dangerous runtime controls. Refuse a stack of equal-weight cards and accordions where binding truth, authority confirmation, recovery and deactivation compete for attention.

OWN-WORLD: Active Paseo theme, open page field, one quiet `surface1` control rail, a ruled runtime evidence dock, foundry-blue activation action, semantic recovery and danger states, and hairlines between facts.

STORY: Verify which daemon and candidate are active, establish the exclusive mutation window, perform the normal activation/update path, then disclose executable overrides or recovery/destructive tools only when the situation requires them.

FIRST VIEWPORT: One status bar states runtime and binding health. On wide screens a flexible left evidence dock shows canonical home, binding hashes and last verification while a 420px right rail presents authority confirmations and the primary activate/update action; Advanced and Recovery stay inline below. Compact stacks evidence above the guarded controls without changing confirmation or operation semantics.

FORM: Maintenance console, grounded list position 3 and dealt lead, selected by delegated product judgment from `seed:605c4ad6a866a68a`.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
