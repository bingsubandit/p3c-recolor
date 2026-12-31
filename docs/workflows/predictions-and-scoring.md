# Pre-register predictions and score them (the Dec 13 card flow)

The order matters and is fixed: **predict, commit, only then read the photos, then score once.** The order holds for every new print. The inputs and commands below are those of the Dec 13 card only; a later print has its own registration and tools (3A.3: [`registration`](../../project/research/s3a-prereg-2026-12-29.md), `app/sims/eval_freeze.sim.ts`, `eval_score.sim.ts`).

## Inputs

- The design (`project/test-prints/card-2026-12-13/layout.json`) and the arms to predict. For the Dec 13 card, in `project/test-prints/card-2026-12-13/predictions/README.md`:
  - **E0** linear mix of the filament hexes;
  - **E2** the production estimate from hex and TD (carries disclosed owner-fit contamination);
  - **H** the owner's historical table (comparator only);
  - **E2c** the clean estimate (primary) and **E2c-rb1** (declared sensitivity arm).
- The scoring rule written in the same README ("Scoring, fixed before the photos are opened"): read each cell with the shipped pipeline, never replace an unreadable cell, combine photos with the pipeline's rule, report dE00 median, p90, worst, signed dL, da, db, for all cells and the groups solos, black mixes, others.

## Commands

From `app/`. Scratch outputs go to any scratch path you choose, inside or outside the repository; in the repository use `app/scratch/` (gitignored). The commands below write to `$SCRATCH`; set it first, for example `SCRATCH=scratch` (relative to `app/`; `mkdir -p scratch`).

1. Pre-register (before any photo colour is read). Run, then commit the file and its sha256 in the predictions README:

```bash
LAYOUT=../project/test-prints/card-2026-12-13/layout.json OUT=$SCRATCH/pred-clean.json PHOTONS=20000 \
  npx vitest run -c sims/vitest.sims.config.ts sims/card_predictions_clean.sim.ts   # about 2 min
# E0, E2 and H arms: sims/card_predictions.sim.ts, same variables
```

2. Intake the photos ([`card-intake.md`](card-intake.md)); open `sealed.json` only after step 1 is committed.
3. Re-measure on the E2c bases, then score:

```bash
PHOTOS=../data/photos/APC_0056.dng,../data/photos/APC_0060.dng CARD=../project/test-prints/card-2026-12-13 \
  npx vitest run -c sims/vitest.sims.config.ts sims/card_score_renorm.sim.ts
CARD=../project/test-prints/card-2026-12-13 OUT=$SCRATCH/score-out \
  npx vitest run -c sims/vitest.sims.config.ts sims/card_score.sim.ts          # about 1 s
```

Variables of the scorer (documented in its header): `MEASURED`, `RERUN`, `NAME`, `COMBOS`. The four-photo set of Dec 15 is:

```bash
MEASURED=intake/measured-dll.json RERUN=intake/measured-e2c-bases-dll.json NAME=scores-dll \
  COMBOS=APC_0056.dng+APC_0060.dng,APC_0057.dng+APC_0059.dng \
  CARD=../project/test-prints/card-2026-12-13 OUT=$SCRATCH/score-out \
  npx vitest run -c sims/vitest.sims.config.ts sims/card_score.sim.ts
```

## Outputs

- Predictions: a JSON per arm group with the layout hash. Committed ones: `project/test-prints/card-2026-12-13/predictions/predictions.json` (sha256 `423a2086b40bd19d1d5bc1b3d400029e4d2c319d362a24fa7b57c33f8428ef61`) and `predictions-clean.json` (sha256 `c31ea2cf609077da12114a614cba92ac8d14ef783d27ddacaf7eb22d0b444077`).
- Scores: `scores*.json` and tables (`.md`) per set. Committed: `project/test-prints/card-2026-12-13/score/` (`README.md` has the method and results; `scores-dll.json` is the four-photo set).
- Ledger rows in `data/measurements/` ([`card-intake.md`](card-intake.md)).

## Failure handling and honesty rules

- **Scoring reveals the holdout.** Score each test set once per change, at the end, and report what comes out. Once a test set influenced a decision, say so and stop calling it held out (`docs/standing-rules.md`, "Evaluation protocol"). After the card is used to calibrate, its cells are fit data: a calibrated fit must be scored on recipes that are not on the card.
- A predictions file that does not match its recorded hash: compare values, not bytes. The committed JSON is re-indented by the formatter, so a fresh output differs in bytes; parse both and compare with `python3 tools/json_equal.py A.json B.json` (prints True or False; exit 0 if equal, 1 if not). If the values differ, stop: either the code changed since the pre-registration (see below) or the pre-registration is not the file you think.
- **The scoring rule is frozen.** The scorer (`app/sims/lib/cardScore.ts`, run by `app/sims/card_score.sim.ts`) combines the photos by the rule in force at registration, copied unchanged from commit 08a8e24 into `app/sims/lib/combineRegistered2026-12-13.ts` (the median of the accepted photos of a cell, so the mean of two; a single-photo cell from that photo), not by the app's `combine.ts`, which changed later (688880f, a67162f: log-space Huber, pooled sigma, back-light set-aside). The committed `scores.json` and `scores-dll.json` therefore reproduce at every commit, as parsed JSON (the committed files are re-indented) except for one recorded input hash in `scores-dll.json`, that of `measured-e2c-bases-dll.json` before it was re-indented; a vitest, `app/tests/unit/cardScoreReproduces.test.ts`, checks both in about a second. Do not edit the frozen module. `CURRENT=1` on the scorer writes a separate `*-current` report under the app's present rule, labelled "current pipeline (not the registered rule)"; it is information, not the registered score.
- Never tune a prediction, model constant or detector after seeing the scores.

## Checks

- The prediction commit precedes the intake commit in `git log`.
- The scoring header's hashes match the files used.
- Report n as read over total; unreadable cells are never substituted.

## Verified runs

Dec 15 2026, c962426 (clean clone, LFS pulled for APC_0056 and APC_0060):

- `card_predictions_clean.sim.ts` at 20000 photons took 2 min 9 s; parsed JSON equals `predictions-clean.json` exactly (only the byte hash differs, formatting).
- `card_score.sim.ts` default set ran in 1 s; at that time it did not equal the committed `scores.json` (E0 solos median 10.612 against 10.601; key `nub0LastPhoto` against `nub0APC_0060`). Fixed by the frozen scorer (eee632d); see the Dec 15 entry below.
- `card_score.sim.ts` with the four-photo variables ran in 1 s; with `combine.ts` checked out from 08a8e24 the output equals `scores-dll.json` exactly (the one difference is the recorded sha256 of an input file, formatting); at that main it differed as described above (fixed by eee632d).
- Not run: `card_predictions.sim.ts` (E0, E2, H arms) and `card_score_renorm.sim.ts`.

Dec 21 2026, f1a1c03 (clean clone, 0P rehearsal, `project/rehearsals/0P-2026-12-21.md`): `card_predictions_clean.sim.ts` at 20000 photons took 73 s and exited 0; `python3 tools/json_equal.py` against `predictions-clean.json` printed False. Header fields (layout, layoutSha256, photons, seed, angle, whiteLevel, plaIndex589nm, ri, filaments, fogra39ProcessSolids, scoringBases) are equal; the arms E2c and E2c-rb1 and their 16 cells differ (largest estimate-optics albedo difference 0.034, largest cell Lab b* difference about 2). Cause found Dec 21 by bisection (c962426 good, 2fe4b66 first bad): S1 made the engine kernel the default of the estimate inversion (`project/decisions.md` "S1 done", an intended change). The output is deterministic (fixed photons and seed; it reproduced exactly at c962426 and, with the pin below, at main). The sim now pins `kernel: 'v1'`, the record's kernel; the record is unchanged, no tolerance was added. Reproduction on main is tested by `app/tests/unit/cardPredictionsClean.slow.test.ts`.

Dec 15 2026, 74d4dd4 (clean clone, no LFS pulled; the test reads only JSON): `cd app && npx vitest run tests/unit/cardScoreReproduces.test.ts` printed "Test Files 1 passed (1)", "Tests 2 passed (2)" in 418 ms. The committed `scores.json` and `scores-dll.json` reproduce at this commit through the frozen scorer `app/sims/lib/combineRegistered2026-12-13.ts`.
