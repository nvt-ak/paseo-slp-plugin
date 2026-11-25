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
  card:
    rounded: "{rounded.container}"
    padding: "16px"
---

# Design System: Paseo SLP Manager

## Overview

**Creative North Star: "The Evidence Specimen"**

The Manager presents operational evidence as a carefully typeset specimen: one qualified conclusion leads, supporting measurements align to a strict rhythm, and detailed records remain available without competing for first attention. It is dense enough for engineers but ordered so a Human or Lead can understand health and the next place to inspect within seconds.

The surface is adaptive rather than palette-owning. It inherits Paseo's active light or dark theme and assigns semantic host tokens consistently. Large type is reserved for evidence-qualified system conclusions; routine configuration and metadata use compact workhorse typography.

**Key Characteristics:**

- Evidence-qualified hierarchy instead of equal-weight KPI cards.
- Flat tonal planes, fine dividers and restrained geometry.
- Text and structure carry state in addition to semantic color.
- Progressive detail: conclusion, primary facts, attention, then raw evidence.
- Read-only Overview actions refresh observations or navigate to the responsible section.

## Colors

The plugin owns color roles, not color values. Every value comes from the active Paseo `PluginTheme`; no fixed light or dark palette is shipped.

### Primary

- **Host Accent:** `accent` marks focus, active navigation and primary actions; `accentForeground` supplies readable content on accent fills.

### Neutral

- **Host Foreground:** `foreground` carries conclusions and primary facts; `foregroundMuted` carries explanations and metadata.
- **Host Surfaces:** `surface0` is the application field, with `surface1` and `surface2` providing restrained tonal separation.
- **Host Border:** `border` defines containers, metric rails and evidence rows without shadow.

### Secondary

- **Semantic Status:** `statusSuccess`, `statusWarning` and `statusDanger` retain their host meanings. They never communicate state without adjacent text.

**The Host Palette Rule.** Never hardcode brand or status colors inside the plugin; inherit the host theme and preserve its contrast behavior.

**The Evidence Is More Than Color Rule.** Every warning, failure and success needs a textual label or structural marker.

## Typography

**Display Font:** Host system sans-serif  
**Body Font:** Host system sans-serif  
**Label/Mono Font:** Platform monospace for paths and immutable identifiers only

**Character:** Direct, compact and technical without becoming terminal-like. Weight and scale establish confidence; tracked uppercase labels are not used as decorative eyebrows.

### Hierarchy

- **Display** (800, 38px/43px; compact 29px/34px): one system-level conclusion in the Overview first viewport.
- **Headline** (700, 24px/30px): page titles.
- **Title** (600–700, 16–18px/21–23px): cards, attention groups and evidence sections.
- **Body** (400–600, 14–15px/21–22px): explanations, instructions and controls.
- **Label** (600–700, 11–13px/15–19px): metrics, badges and field labels.

**The Qualified Display Rule.** Display scale is earned by a current state plus its evidence qualification; ordinary settings never use it.

## Layout

Manager content is capped at 1180px and pairs a 168px navigation rail with a flexible page column on wide layouts. The standard vertical rhythm is 14–16px. Overview begins with a statement/evidence split, a contiguous four-cell metric rail, then an attention/configuration pair.

Compact layouts replace the rail with the host section selector, stack the statement and evidence blocks, turn the evidence divider horizontal, and stack the two Overview columns. Lists and metric rails wrap naturally rather than relying on hover-only disclosure.

**The Ten-Second Order Rule.** Overall health comes first, followed by attention, runtime and binding, tool reliability, then workspace configuration.

## Elevation & Depth

The system uses no shadows. Depth comes from host surface levels, one-pixel borders and spacing. Modal elevation remains owned by Paseo rather than simulated inside plugin content.

**The Flat Evidence Rule.** Operational records remain on flat planes; never use glow, glass or decorative gradients to imply importance.

## Shapes

Controls use gently curved 10px corners, general cards use 12px, compact navigation and select containers use 7px, and badges use a full pill. The Overview statement, metric rail and evidence lists deliberately use square, ruled geometry to distinguish evidence from editable settings. Small circular state marks may accompany—never replace—text status.

## Components

### Buttons

- **Shape:** Gently curved controls with a 42px minimum height and 10px radius.
- **Primary:** Host accent fill with `accentForeground`; reserve it for the dominant action in an editable section.
- **Hover / Focus:** Ghost controls shift to the secondary surface; focus uses a 3px host-accent outline with 2px offset; pressed state reduces opacity.
- **Ghost / Danger:** Ghost uses host surface and border roles. Danger stays outlined with semantic danger text.

### Chips

- **Style:** One-pixel semantic border, host secondary surface and compact label type.
- **State:** Selected or status meaning is always written in the label and accessibility state.

### Cards / Containers

- **Corner Style:** 12px for standard settings cards; square ruled containers for evidence-led Overview regions.
- **Background:** Host `surface1`, with `surface2` for interactive or selected subregions.
- **Shadow Strategy:** None.
- **Border:** One-pixel host border or semantic status border where meaning requires it.
- **Internal Padding:** 16px standard; 20–24px for Overview regions with stronger hierarchy.

### Inputs / Fields

- **Style:** One-pixel host border, 10px radius, 44px minimum height and 14px input text.
- **Focus:** The shared 3px host-accent focus ring.
- **Error / Disabled:** Semantic text plus explicit copy; disabled controls reduce opacity but retain labels.

### Navigation

Wide navigation is a compact vertical rail with a two-pixel accent edge and a tonal active fill. Compact navigation uses the host settings selector. Screen parameters remain the source of truth for direct links and browser history.

### Evidence Statement

The signature Overview component pairs a large health sentence with an explicit Evidence weight. It must distinguish verified zero, pending reads, missing records, incomplete coverage and unavailable telemetry before making a reliability claim.

## Do's and Don'ts

### Do:

- **Do** lead Overview with one evidence-qualified conclusion and one next-step hierarchy.
- **Do** preserve exact distinctions between zero, unknown, unavailable, pending and incomplete.
- **Do** use standard pressables and buttons for navigation, with visible focus and descriptive accessibility labels.
- **Do** keep mutation controls in their dedicated configuration or maintenance sections.
- **Do** render timestamps in the viewer's local date, time and timezone while preserving the exact ISO value for accessibility and audit.

### Don't:

- **Don't** hardcode palette values or assume a light background.
- **Don't** turn every fact into an equal-weight rounded card.
- **Don't** nest cards inside cards or use decorative side stripes to manufacture hierarchy.
- **Don't** claim evidence is verified while its bounded read is pending, missing or incomplete.
- **Don't** expose commands, paths, raw error text or agent identifiers in reliability telemetry.
