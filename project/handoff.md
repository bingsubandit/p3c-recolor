# Current handoff

This is the index of the single current handoff. The state lives in the dated file below; update that file (or write a new dated one and change the line below) whenever durable state changes or a task is interrupted, and link to ledgers and scorecards instead of copying scores. Older dated handoffs (`handoff-2026-12-*.md`) are historical evidence, each with a link to its successor.

- Current state: [`handoff-2026-12-30.md`](handoff-2026-12-30.md)
- Plan of record: [`release-plan-v2.md`](release-plan-v2.md) (adopted by Maia on Dec 15 2026). Decisions: [`decisions.md`](decisions.md). Owner rules: [`../docs/standing-rules.md`](../docs/standing-rules.md). Procedures: [`../docs/workflows/README.md`](../docs/workflows/README.md).
- Last updated: Dec 30 2026.

The sections below are the required handoff fields; each names where the current text is. `tools/release_status.py` reads the dated file named above.

## Commit

`main` commit and what is live: "Commit" in the current state file; the last smoke-checked build is in `release/registry.json` and `RELEASE_STATUS.md`.

## Last verified result

"Last verified result" in the current state file.

## Open work and artifacts

Steps, next action and what waits on whom: [`tracker.md`](tracker.md).

State and open items: "State" and "Open work and artifacts" in the current state file.

## Next executable action

Steps, next action and what waits on whom: [`tracker.md`](tracker.md).

"Next executable action" in the current state file.

## Expected output

"Expected output" in the current state file: a release-readiness report with the file that proves each fact, and the fixture result.

## Blocker

Steps, next action and what waits on whom: [`tracker.md`](tracker.md).

"Blocker" in the current state file, including what waits on Maia.

## Owner

"Owner" in the current state file (lead, sealed set, print budget).

## Physical state

Photos of the printed cards are restricted. The repository holds stripped copies of some in `data/photos/` (Git LFS) from before the restriction was recorded; do not commit further DNGs or other photos. Record only safe identifiers (file names, sha256 prefixes of the originals, as in [`the intake notes`](test-prints/card-2026-12-13/intake/README.md)). Access: ask the owner; [`card-intake.md`](../docs/workflows/card-intake.md) cannot run without the photos, and the prediction fixture does not need them.

## Stop condition

"Stop condition" in the current state file.
