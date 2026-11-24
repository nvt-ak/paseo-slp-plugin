# Workspace-scoped Desk membership

- Status: Accepted
- Date: 2026-11-17
- Decided by: Human
- Source: Human approval in the implementation conversation
- Supersedes: none

## Context

Paseo directory workspaces commonly contain several Git repositories. Requiring
the workspace root itself to be a Git checkout withheld `slp_desk`, automatic
Peer routing and Jev from otherwise valid managed Supervisor sessions.

## Decision

Desk seat resolution prefers the canonical Git common directory when present.
An existing non-Git cwd instead receives a disjoint workspace scope identified
by its canonical root and `local-workspace` host kind. Routing and coordination
may use that scope; repository-targeted effects must still qualify their own Git
checkout and cannot inherit authority merely from containment.

## Consequences

Multi-repository directory workspaces can use managed Desk transport without a
synthetic Git repository. Workspace and repository ledgers remain collision-free.
Revisit when Paseo exposes a stable workspace identity to `agent.create`, or when
cross-host workspace scopes require an identity stronger than local realpath.
