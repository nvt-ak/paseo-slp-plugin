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
| `@getpaseo/plugin` | 0.17.4 | 0.17.4 | Consumed lifecycle/open/create declarations, compilePlugin and targeted tests; broader public diff and live reload unresolved | 2026-11-25 | No announced consumed lifecycle contract change; legacy `on`/`before` retained for the `>=0.11.0` floor |
| `@getpaseo/client` | 0.17.4 | 0.17.4 | Typecheck and installed declarations; SLP has no direct client import; broader public diff unresolved | 2026-11-25 | Pin aligned with the installed CLI/daemon release; no client API adopted |
| `@getpaseo/protocol` | 0.17.4 | 0.17.4 | Consumed agent/profile/timeline types, typecheck and targeted tests; generated outbound validators not exhaustive | 2026-11-25 | Root and plugin runtime pins aligned; no persisted schema change adopted |
| `@getpaseo/server` | unpinned host; observed daemon 0.17.4; CI/container parity 0.15.2 | 0.17.4 (release-note and consumed-surface assessment only) | Version observation, release notes and local SDK checks; no live plugin reload, full host diff or container parity bump | 2026-11-25 | 0.17.4 notes announce UI/shell/OpenCode fixes and no consumed plugin lifecycle change; live compatibility remains unverified |
| `@getpaseo/cli` | unpinned host; PATH binary 0.17.4; CI/container 0.15.2 | 0.17.4 | Installed version and release-note observation only | 2026-11-25 | Local CLI upgraded to 0.17.4; repository CI/container parity remains 0.15.2 |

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

The 2026-11-25 follow-up aligns the local SDK pins and CLI with 0.17.4. Release
notes announce Android list, directory capitalization, archived-agent steer,
Hermes shell-row truncation and OpenCode usage fixes; no consumed plugin
lifecycle contract change is announced. It does not claim a complete package
tarball diff, live plugin reload, container parity or E2E acceptance. Those
limitations remain explicit. After the code-side macOS path-alias and
OmniRoute capability-inventory fixes, the full local suite reported 2559
passes and 336 failures (2895 tests): 39 failures fixed and no new failure
against the previous 375-failure receipt. Remaining failures are concentrated
in stale Desk formation/placement and task-execution evidence fixtures; the 15
remaining formation-bridge cases now pass bridge startup and fail later on
non-canonical fixture workspace cwd (`ROUTE_DRIFT`). Focused SDK, entrypoint,
turn-history, tool-telemetry, enforcement and desk-bridge tests pass.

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
