---
name: Paseo SLP Manager
description: Evidence-first operational surfaces that inherit the active Paseo theme.
typography:
  display:
    fontSize: "38px"
    fontWeight: 800
    lineHeight: 1.13
    letterSpacing: "-1.1px"
  headline:
    fontSize: "24px"
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: "-0.35px"
  title:
    fontSize: "18px"
    fontWeight: 700
    lineHeight: 1.28
  body:
    fontSize: "14px"
    lineHeight: 1.5
  label:
    fontSize: "12px"
    fontWeight: 600
    lineHeight: 1.33
rounded:
  control: "10px"
  container: "12px"
  compact: "7px"
  pill: "999px"
spacing:
  xs: "5px"
  sm: "8px"
  md: "14px"
  lg: "20px"
  xl: "24px"
components:
  button:
    typography: "{typography.body}"
    rounded: "{rounded.control}"
    padding: "8px 14px"
    height: "42px"
  input:
    typography: "{typography.body}"
    rounded: "{rounded.control}"
    padding: "9px 12px"
    height: "44px"
  card:
    rounded: "{rounded.container}"
    padding: "16px"
  badge:
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    padding: "3px 9px"
---

# Design System: Paseo SLP Manager

<!-- impeccable:design-map -->
Name: Paseo SLP Manager
Spacing: xs 5px, sm 8px, md 14px, lg 20px, xl 24px
Radius: control 10px, container 12px, compact 7px, pill 999px
North Star: "The Evidence Specimen"
Rules:
- The Host Palette Rule. Never hardcode brand or status colors inside the plugin; inherit the host theme and preserve its contrast behavior.
- The Evidence Is More Than Color Rule. Every warning, failure and success needs a textual label or structural marker.
- The Qualified Display Rule. Display scale is earned by a current state plus its evidence qualification; ordinary settings never use it.
- The Ten-Second Order Rule. Overall health comes first, followed by attention, runtime and binding, tool reliability, then workspace configuration.
- The Flat Evidence Rule. Operational records remain on flat planes; never use glow, glass or decorative gradients to imply importance.
Don't:
- Don't hardcode palette values or assume a light background.
- Don't turn every fact into an equal-weight rounded card.
- Don't nest cards inside cards or use decorative side stripes to manufacture hierarchy.
- Don't claim evidence is verified while its bounded read is pending, missing or incomplete.
- Don't expose commands, paths, raw error text or agent identifiers in reliability telemetry.
Do:
- Do lead Overview with one evidence-qualified conclusion and one next-step hierarchy.
- Do preserve exact distinctions between zero, unknown, unavailable, pending and incomplete.
- Do show the exact effect and safety boundary before a Human-gated mutation.
- Do use standard pressables and buttons for navigation, with visible focus and descriptive accessibility labels.
- Do keep mutation controls in their dedicated configuration or maintenance sections.
- Do render timestamps in the viewer's local date, time and timezone while preserving the exact ISO value for accessibility and audit.
Full: .impeccable/design-full.md (read a section when you need its detail)
