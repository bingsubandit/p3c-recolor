# project/

Files imported on Dec 3 2026 from the old shared project-files folder, so the repo is self-contained. Start with `handoff.md` (current); dated handoffs are historical.

## Map

- Research docs cite `app/sims/*`, `app/scripts/*` and fit-engine paths (`calibration/fitv2`, `lightmodel/v2/gpu`, ...) that were removed in the consolidation; they are in `main`'s history at commit 91152c9 (`git show 91152c9:PATH`).

- `handoff.md`: current state (the entrance). `tracker.md`: open steps and what each waits for (`tracker-done.md`: finished steps). `decisions.md`: decision ledger. `release-plan-v2.md`: plan of record. Dated `handoff-*.md` and `release-plan-v1.md` are historical.
- `community-research.md`, `spoolmix-deep-dive.md`: prior art.
- `research/`: reports (`*.md`) and their script folders (`*-scripts/`, `joint-fit/`, `flat-surfaces/`).
- `research/plate-ablation/`: plate v3 information-loss diagnostic logs and `*.diag.ts` scripts (large Jacobian JSONs skipped, regenerable).
- `calibration/`: plates (banded, v3 draft with pre-registered predictions), top-down wedge, translucent black tests, `generators/`, `wedge-results/`.
- `test-prints/`: earlier P3C test prints (.3mf) with their legends.
- `measurements/overlays/`: photo overlay images for the ledger (the ledger itself is `data/measurements/`).
- `prototypes/`: early Python model and test-print generators (hard-coded paths were rewritten to `project/...`; run from the repo root). Dead ones were removed on Dec 4, see `cleanup-2026-12-04.md`.
- `site/`: UI screenshots by date.
- `cleanup-2026-12-04.md`: list of deleted files and how to restore them.
- `sudsy-bugs/`: minimal repros of sudsy bugs.

## Already in the repo (repo copy is the source of truth)

- `docs/goals.md`, `docs/bambu-studio-notes.md`: the repo copies are newer (honest-evaluation principle, opacity-key disclosure, 130 mm checker note, unverified assumptions). Nothing to merge from project files.
- `data/measurements/` (README.md, measurements.json, scripts): identical to the project copy; the repo also holds the calv3 predictions. Only `overlays/` was missing, now in `project/measurements/`.
- `data/benchmark/results.md`: the repo is newer (more photons, thresholds, Prusa data).
- App: `app/` already holds the source; the old build and snapshot were not imported.

## Skipped

- `__pycache__`, `.pyc`.
- Jacobian caches `jac_v1.pkl`, `jac_S.pkl`, `jac_TK.pkl`, `sat.pkl` (1.4 MB or less each, regenerable by the scripts beside them).
- Whole `app/` folder: the built HTML, `source.tgz` (old snapshot), and the sea slug 3MF and preview. The slug is third-party and was scrubbed from git history; it must stay out of the public repo.
- Nothing over 5 MB existed.

## Path notes

References to `/mnt/project-files/full-spectrum/` in scripts and docs now point to `project/...`. Left unchanged: photo uploads in `/mnt/project-files/uploads/hearth/` (not imported; the original phone photos) and provenance strings inside `data/measurements/measurements.json`.
