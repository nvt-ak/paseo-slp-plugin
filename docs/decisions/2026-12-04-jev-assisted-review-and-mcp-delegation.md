# Jev-assisted review preparation and bounded MCP actions

- Status: Accepted
- Date: 2026-12-04
- Decided by: Human
- Source: Human conversation in this task, approving Jev routing and the proposed GitLab, kz-project and TablePro boundaries
- Supersedes: none

## Context

Repeated permission requests for review preparation and updated MR commits interrupt assigned reviews. Human approved the existing Supervisor/Jev path and bounded MCP actions, not blanket server access.

## Decision

Apply this delegation to the assigned review/task only, including the discussed `jwcsr-web !173` review; it expires at assignment completion or earlier Human revocation. Unrelated assignments need their own scope and grant reference.
Supervisor verifies the original Human grant and uses the existing `slp workflow-decide` path with `workflowApproval` enabled; Jev assesses, Supervisor rules on behalf of Human, and Lead retains technical ownership and acceptance.
Review preparation includes fetching the candidate, an isolated review worktree, CodeGraph initialization and scoped, sequential, time-bounded checks. Assess dependency installation scripts and their effects before permitting `npm ci`; no host configuration changes are included.
New commits within the same assignment do not require renewal of the unchanged grant. Reassess changed propositions/evidence; never reuse stale Jev receipts or claim old checks cover new candidates.
GitLab MCP may read review evidence and publish review findings, including review comments and discussion replies, for the assigned MR. Independent review and applicable publication gates remain binding; no unsolicited Draft MR creation or metadata changes are granted.
kz-project MCP may read task evidence, add progress comments and update progress/status on the assigned work package to reflect verified work. No reassignment, scope change or unsupported completion claim is granted; existing bug-field authority remains separate.
TablePro MCP is read-only: inspect schema and necessary task data using bounded reads. No data/schema mutation is granted. Reading does not authorize exporting raw database data to Jev; transmit only approved, minimized, redacted context.
No source edits, commits, pushes, MR approval/closure/merge, deletion, deployment, credentials or host changes are granted here. Preserve narrower mandatory Human-only gates and runtime permission checks. Missing capability, uncertain impact, conflicting rules or failed/escalated Jev assessment returns to Human.

## Consequences

Use existing task/PR decision records for the grant, proposition, evidence, receipt and ruling; create no parallel ledger. This is a procedural delegation, not a tool permission bypass or proof of live configuration. External connectors and execution stay harness-owned; no new plugin state, gate or workflow is introduced.
