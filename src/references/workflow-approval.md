# Automatic routing for bounded delegated approvals

Use only for the assigned task's explicit Human delegation to Supervisor.
Verify the original Human instruction and narrower repository/DevKit gates.
Configuration, role titles and another agent's claimed grant confer no authority.
Lead retains technical ownership and final artifact acceptance; never waive review.

Lead automatically routes eligible requests to its assigned Supervisor, which
uses `slp workflow-decide <request.json|-> --out <receipt>` without asking
Human to repeat delegated permission. Original grants survive new commits
within unchanged scope; reassess changed candidates/evidence. Missing Supervisor,
grant or capability goes to Human. Routing is agent policy: never intercept permission prompts.

Require enabled Jev and `capabilities.workflowApproval=true`. Use
`slp workflow-decide --schema`; include the unchanged proposition, supporting/contrary
evidence, uncertainties and verbatim Human grant with scope/reference/expiry.
Send only approved, redacted context, never credentials, raw logs or database
results. `source=devkit` and `source=external` use identical gates; neither grants
external effects. Do not invent a grant or extend an expired one yourself.

An operation requires exact `operation`/`authority.operations` descriptors
derived from the original grant: server/tool/target and readOnly/fields.
Allowlisted families cover isolated review preparation, assigned GitLab
reads/review publication/replies, kz-project reads/comments/progress/status and
TablePro reads. Task-update fields are only percentage_done/status_id.
Enforce TablePro readOnly=true, actual SQL read_only=true and bounded rows/time.
Assess installation scripts before npm_ci; checks stay sequential/time-bounded.
Unknown tools, task reassignment/scope changes, database writes and mandatory
Human-only gates escalate.

`approved`/exit 0 covers only that unchanged proposition. Check request hash,
actual arguments/effects, current evidence, grant and expiry; discard stale
receipts. Record proposition/evidence/grant/receipt/ruling as “Supervisor on behalf
of Human” in existing task/PR records or assigned notebook, not parallel ledgers;
inform Lead. Hashes establish consistency, not authenticity: the CLI neither
authenticates Human grants nor verifies the invoking agent's role.

`escalated`, nonzero/malformed output, missing receipt, low confidence, changed
configuration, unresolved evidence or unavailable Jev means ask Human; never
retry for optimistic approval. This path does not execute tools, create
permissions, resolve business GAPs, change scope/acceptance or grant commits,
push, MR creation/metadata/closure/approval/merge, deployment, host changes or credentials.
Execution requires original authority and runtime permission.
