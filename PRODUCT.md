# Product

<!-- impeccable:product-schema 1 -->

## Platform

adaptive

## Users

The primary user is the Human operator, Lead or engineer responsible for an SLP-managed Paseo environment. On the Manager Overview they need to understand within roughly ten seconds whether SLP is healthy, what needs attention and where to investigate or configure it.

## Product Purpose

Paseo SLP supplies role policies, managed Supervisor/Lead/Peer formation and a repository Desk for assignment, review and evidence. Success means the operator can verify runtime and workflow health, preserve authority boundaries and move to the correct detailed surface without guessing or causing an unintended mutation.

## Positioning

SLP binds role policy, repository-scoped coordination and auditable evidence to Paseo agent lifecycles. The Manager is an operator surface over those verified plugin and Desk states, not a generic agent dashboard.

## Operating Context

Operators use SLP inside Paseo across wide desktop and compact/mobile layouts, often while diagnosing runtime bindings, provider readiness, Desk transport gaps, profile or pool configuration and incomplete tool-failure evidence. Overview is a frequent read-only triage surface; detailed configuration and mutation remain in their dedicated sections.

## Capabilities and Constraints

- Overview prioritizes overall health, attention items, runtime and binding state, tool reliability and workspace configuration in that order.
- Overview remains read-only. It may refresh observations and navigate to the appropriate Manager section, but activation, saving, repair and other mutations stay outside it.
- Host and daemon-home identity remain visible and target-bound. Data from one host or home must never repaint another.
- Tool telemetry remains bounded and redacted. Commands, paths, raw errors and agent, turn or call identifiers are never exposed.
- The plugin client uses React Native primitives, Paseo theme tokens and compact-layout behavior across desktop, browser, iOS and Android.
- Missing, stale, invalid and incomplete evidence must remain visibly distinct from healthy zero values.

## Brand Commitments

The product name is Paseo SLP. Its voice is factual, calm and operational. Safety, authority and evidence are stated plainly; the interface must not imply acceptance, recovery or success that the underlying evidence does not establish.

## Evidence on Hand

The repository contains the current Manager implementation, typed plugin RPC contracts, UI test fixtures, lifecycle and telemetry state definitions, and operational documentation. It has no approved standalone visual identity, customer proof or benchmark material; future design must not fabricate them.

## Product Principles

- Lead with current health and the next safe place to act.
- Distinguish verified state from missing or incomplete evidence.
- Keep read-only triage separate from mutation authority.
- Reveal technical detail progressively without hiding risk.
- Preserve cross-host, compact-layout and theme correctness.

## Accessibility & Inclusion

Every state must be understandable without color alone. Interactive controls require visible focus, accessible labels and adequate targets; layouts must remain usable in compact mode and across Paseo light and dark themes.
