# Jev-assisted workflow and technical approval

- Status: Accepted
- Date: 2026-12-02
- Decided by: Human
- Source: Human request in this task: implement approval for workflow/technical decisions only
- Supersedes: none

## Context

Bounded decisions should not wait for Human when already explicitly delegated,
whether the request originates in DevKit or outside it.

## Decision

Add an off-by-default Jev capability and an on-demand Supervisor assessment.
An explicit task-bound Human grant remains mandatory; no business GAP, scope,
acceptance, tool or external-action authority is introduced. Unknown/high risk,
missing evidence or Jev failures escalate. Every ruling uses existing decision records.

## Consequences

Plugin-owned capability state gates provider transmission, which repository
protocol cannot gate at runtime; it does not authenticate or confer authority.
DevKit connectors/workflows remain harness-owned. No new DevKit workflow toggle
or background approval loop is added. Procedural grant verification and real
model calibration remain necessary; local tests are not live E2E acceptance.
