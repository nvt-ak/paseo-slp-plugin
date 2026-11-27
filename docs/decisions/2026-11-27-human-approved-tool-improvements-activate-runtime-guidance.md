# Human-approved tool improvements activate runtime guidance

- Status: Accepted
- Date: 2026-11-27
- Decided by: Human
- Source: Human request in the current Tool reliability task
- Supersedes: none

## Context

Tool reliability analysis produced durable candidates, but approval only changed
a status and therefore could not improve later tool calls. Automatically editing
source or accepting arbitrary model text would exceed the approval boundary.

## Decision

Approving a fresh proposed candidate atomically marks it implemented and makes
its packaged, allowlisted instruction available to managed SLP role delivery.
Only implemented or verified candidates can affect prompts. Stored model text is
never injected, and the overlay grants no authority, scope, retry budget or
acceptance claim. The Manager disables activation while the active binding is an
older runtime candidate. Legacy approved candidates require explicit activation.

## Consequences

Managed SLP sessions receive the latest active bounded guidance at role render;
unmanaged agents and proposed, dismissed or ineffective candidates do not.
Changing the instruction catalog remains a reviewed source change with tests.
