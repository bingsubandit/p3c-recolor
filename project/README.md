# project/

Research, calibration prints, generators and the state of the work. Start with `handoff.md`.

## Map

- `handoff.md`: current state (the entrance). `tracker.md`: open steps and what each waits for (`tracker-done.md`: finished steps). `decisions.md`: decision ledger. `release-plan-v2.md`: plan of record. Dated `handoff-*.md` and `release-plan-v1.md` are historical.
- `print-queue.md`: costed print jobs. `evidence-index.md`: read before proposing a print or photos.
- `community-research.md`, `spoolmix-deep-dive.md`: prior art.
- `research/`: reports (`*.md`) and their script folders (`*-scripts/`, `joint-fit/`, `flat-surfaces/`).
- `research/plate-ablation/`: plate v3 information-loss diagnostic logs and `*.diag.ts` scripts.
- `calibration/`: plates (banded, v3 draft with pre-registered predictions), top-down wedge, translucent black tests, `generators/`, `wedge-results/`.
- `test-prints/`: P3C test prints (.3mf) with their legends.
- `measurements/overlays/`: photo overlay images for the ledger (the ledger itself is `data/measurements/`).
- `prototypes/`: early Python model and test-print generators; run from the repo root.
- `site/`: UI screenshots by date.
- `cleanup-2026-12-04.md`: list of deleted files and how to restore them.
- `sudsy-bugs/`: minimal repros of sudsy bugs.

## Old paths

- Research docs cite `app/sims/*`, `app/scripts/*` and fit-engine paths (`calibration/fitv2`, `lightmodel/v2/gpu`, ...) that have been removed; they are in `main`'s history at commit 91152c9 (`git show 91152c9:PATH`).
- `/mnt/project-files/uploads/hearth/` (the original phone photos) is not in the repository.
