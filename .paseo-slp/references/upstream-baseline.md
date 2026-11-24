# Paseo upstream baseline

Operational facts for the `paseo-slp-upstream-sync` skill
(`.agents/skills/paseo-slp-upstream-sync/SKILL.md`). Each sync reads this file
to start from the last assessed release and updates it at handback, including
a "no plugin change" outcome.

- **Pinned**: the version this checkout builds against (lockfile, or the host
  runtime for unpinned packages). Compatibility is judged against it.
- **Assessed**: the newest release whose delta from Pinned was classified.
  The next sync diffs and reads release notes from Assessed to its target.

| Package | Pinned | Assessed | Coverage | Date | Outcome |
|---|---|---|---|---|---|
| `@getpaseo/plugin` | 0.17.3 | 0.17.3 | Consumed lifecycle/open/create declarations, compilePlugin, targeted tests, live plugin reload; broader public diff unresolved | 2026-11-24 | Adapted timeline-free turn hooks plus 0.17 agent/create/open metadata; legacy `on`/`before` retained |
| `@getpaseo/client` | 0.17.3 | 0.17.3 | Typecheck and installed declarations; SLP has no direct client import; broader public diff unresolved | 2026-11-24 | Pin aligned with the live daemon; no client API adopted |
| `@getpaseo/protocol` | 0.17.3 | 0.17.3 | Consumed agent/profile types, typecheck and targeted tests; generated outbound validators not exhaustive | 2026-11-24 | Root and plugin runtime pins aligned; profile settings retain their persisted `options`/legacy `featureValues` representation |
| `@getpaseo/server` | unpinned host; live daemon 0.17.3; CI/container parity 0.15.2 | 0.17.3 (consumed config/profile surface only) | Live status/reload plus persisted profile compatibility; no full host diff or container parity bump | 2026-11-24 | Daemon 0.17.3 qualified only for the repaired plugin load and profile transaction surface; broader host remains partial |
| `@getpaseo/cli` | unpinned host; PATH binary 0.15.2; CI/container 0.15.2 | 0.15.2 | Version/status observation only | 2026-11-24 | Local CLI remains older than daemon and cannot invoke plugin RPCs; no CLI update in this change |

`requirements.paseo` in `plugin/paseo-plugin.json` is `>=0.11.0` for native
screen/sidebar support on daemon and app. Keep the field present. That current
API floor does not extend the assessed runtime evidence in the table above.
Updating SDK dependencies or documentation never proves live compatibility.

## Coverage and unresolved differences

The assessments remain partial. The 2026-11-06 follow-up covers 0.15.1 (Windows terminal-worker startup fix) and 0.15.2 (project-suggestions RPC, first-run setup UI); both are additive with no consumed-surface change. The 2026-11-04 sync covers 0.15.0-beta.1 and stable 0.15.0 deltas from 0.14.0; CI and container host parity now run against 0.15.2 instead of the 0.11.2 floor, so the floor itself is no longer exercised by CI. The 2026-11-02 sync covers changed consumed surfaces through stable 0.14.0; historical unreviewed internals and generated validators remain open. The 2026-10-22 sync covered 0.11.3, 0.11.4,
0.12.0-beta.1 through beta.3 and stable, including stable tarball rechecks. Generated protocol validators and
unconsumed host internals remain unassessed; subsequent syncs start at 0.10.0
for those surfaces. No live 0.11.2, 0.12.0 or 0.14.0 daemon/plugin cutover was performed.
Supervision fixtures were recorded on host 0.9.1 and have not been re-recorded.

The 2026-11-24 sync is deliberately limited to consumed 0.17.3 surfaces. It
does not claim a full 0.15.2→0.17.3 public diff, a CLI upgrade, container parity,
or E2E acceptance. The full local suite has unrelated/baseline failures in Desk
placement/task-execution and macOS `/tmp` realpath expectations; focused SDK,
transaction, turn-history, supervision and entrypoint checks pass.

`plugin/server/config-view.ts` parses config without stripping a UTF-8 BOM,
which daemon 0.9.2 accepts. Mirroring that behavior remains undecided; a docs
refresh does not authorize a production parser change.

## Evidence provenance

The 2026-11-04 stable 0.15.0 report, tarballs, diffs and check receipts are machine-local at `.local-checks/skill-upstream-sync/0.15.0/` (`impact.md`, `receipts/`); the 0.15.2 delta and receipts are under `.local-checks/skill-upstream-sync/0.15.2/`. Human approved the SDK bump, config compatibility and raising CI/container host parity to the latest assessed host (0.15.2) while retaining `>=0.11.0`. No independent review, live install/reload or container run was performed.

The 2026-11-02 stable 0.14.0 sync report and package diffs are machine-local at
`.local-checks/skill-upstream-sync/0.14.0/impact.md`. Human approved SDK pins,
empty-hook history adaptation and config compatibility while retaining the
manifest floor. The report records exact candidate/check/review evidence and
remaining limits; these table rows record source/package assessment, not live
qualification. Published dates, intermediate 0.13/0.14 release notes and all
five package tarballs were inspected. Optional tools/MCP/translation/host APIs
were not adopted. Empty hooks use one bounded 500-entry history read; missing
turn IDs, incomplete boundaries or failed reads remain unverified.


The 2026-10-22 impact report is console-only in the Human conversation; no
scratch report was granted. Sources: [stable release](https://github.com/getpaseo/paseo/releases/tag/v0.12.0),
intermediate beta release notes, and published npm tarballs for all five
packages. The implementation adds source-derived projection controls and a
fake native-stream adapter test, with source/license details in
[Antigravity support](../../docs/antigravity.md). These are local proof, not a
live compatibility result. `ws-outbound*` generated validators and unrelated
host internals remain unreviewed. The Human subsequently granted isolated Antigravity CLI probes under
`.local-checks/skill-upstream-sync/0.12.0/`. SLP adds per-open stdio/HTTP MCP
relays and role reassertion on every prompt; fake-service probes do not prove
live desk/fleet acceptance or model compliance. Supervision shapes remain
unverified. Native agy 1.4.4 is the qualified minimum for this new family.

The 2026-10-11 tarball/diff assessment used the published
[Paseo v0.11.2 source](https://github.com/getpaseo/paseo/blob/v0.11.2/CHANGELOG.md).
Its raw artifacts were machine-local; the table records the tracked coverage,
not a new test receipt. Earlier host-parity checks used the extracted 0.10.0
server with `PASEO_CLI_MODULES`; their results qualify that earlier target only.

The source-first follow-up preserves episode labels and handles Desk delivery
IDs across legacy inputs and semantic agent-message projections. Public client
0.11.0/0.11.2 drop the additive source/background fields; client 0.12.0 enforces
host capabilities before requests. Mixed clients/hosts may refuse safely; no
plain-send fallback or retry is added. The external analyzer still needs its
implementation migrated to the updated episode input contract.
