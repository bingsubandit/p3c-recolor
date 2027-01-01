# Current handoff

The index of the single current handoff. State lives in the dated file below: update it (or write a new dated one and change the line below) whenever durable state changes or a task is interrupted, and link to ledgers and scorecards instead of copying scores. Older dated handoffs are historical, each with a link to its successor.

- Current state: [`handoff-2026-12-30.md`](handoff-2026-12-30.md)
- Plan of record: [`release-plan-v2.md`](release-plan-v2.md). Decisions: [`decisions.md`](decisions.md). Owner rules: [`../docs/standing-rules.md`](../docs/standing-rules.md). Procedures: [`../docs/workflows/README.md`](../docs/workflows/README.md).

The sections below are the required handoff fields; each names where the current text is. `tools/release_status.py` parses the dated file.

## Commit

"Commit" in the current state file; the last recorded build is in `release/registry.json` and `RELEASE_STATUS.md` (the site may be newer).

## Last verified result

"Last verified result" in the current state file.

## Open work and artifacts

"State" and "Open work and artifacts" in the current state file; step by step in [`tracker.md`](tracker.md).

## Next executable action

"Next executable action" in the current state file; each step's "done when" in [`tracker.md`](tracker.md).

## Expected output

"Expected output" in the current state file.

## Blocker

"Blocker" in the current state file, including what waits on Maia.

## Owner

"Owner" in the current state file.

## Physical state

Photos of the printed cards are restricted. The repository holds stripped copies of some in `data/photos/` (Git LFS); do not commit further DNGs or other photos. Record only safe identifiers (file names, sha256 prefixes of the originals, as in [the intake notes](test-prints/card-2026-12-13/intake/README.md)). Access: ask the owner; [`card-intake.md`](../docs/workflows/card-intake.md) cannot run without the photos, the prediction fixture does not need them.

## Stop condition

"Stop condition" in the current state file.
