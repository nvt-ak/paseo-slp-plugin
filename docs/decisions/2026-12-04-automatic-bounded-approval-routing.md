# Automatically route explicitly delegated requests through Supervisor and Jev

- Status: Accepted
- Date: 2026-12-04
- Decided by: Human
- Source: Human requests in this conversation: automatic Jev routing, bounded GitLab/kz-project actions, TablePro read-only, and waiver of SLP process for this implementation session
- Supersedes: none; extends the 2026-12-02 bounded workflow/technical assessment decision

## Context

Repeated permission requests interrupt assigned reviews despite an unchanged Human delegation. Existing assessment rejects all tool/external requests and role policy does not require automatic routing. The current session's process waiver is not a permanent change to SLP review requirements.

## Decision

Lead automatically routes eligible bounded requests to its assigned Supervisor, which invokes the existing Jev assessment under a verified, unexpired task grant. Human handles exceptions, not repeated approvals of unchanged delegated scope. Updated MR candidates retain the grant but require current evidence and new assessment.

Extend assessment with optional exact operation descriptors and matching grant descriptors. The runtime allowlist admits review preparation, assigned GitLab reads/review publication/replies, assigned kz-project reads/comments/progress/status, and TablePro read-only inspection. Unknown tools, database writes, task reassignment/scope edits, MR creation/metadata/approval/closure/merge, push, deployment and host configuration are not included. The allowlist bounds assessment, not execution or authentic Human authority.

The plugin owns pre-transmission filtering and receipt binding because protocol prose cannot enforce them. Agent policy owns routing; the harness owns connector calls, actual permission checks, resource limits and execution. Add no background interceptor, state store, permission-prompt bypass or duplicate connector executor.

## Consequences

Reuse the existing capability and task/PR decision records. No configuration toggle grants authority and no receipt authenticates a caller's grant. Executors must compare real arguments and effects with the approved proposition and enforce bounded TablePro reads with `read_only=true` for SQL. Sensitive data must not be sent merely because it was readable. Deployment/reload and live E2E acceptance remain separate from local implementation checks.
