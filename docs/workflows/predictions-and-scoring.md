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

The clean arms (E2c, E2c-rb1) are the [smallest prediction fixture](README.md#smallest-prediction-fixture): run that block. E0, E2 and H arms: `sims/card_predictions.sim.ts`, same variables.

2. Intake the photos ([`card-intake.md`](card-intake.md)); open `sealed.json` only after step 1 is committed.
3. Re-measure on the E2c bases, then score:

```bash
PHOTOS=../data/photos/APC_0056.dng,../data/photos/APC_0060.dng CARD=../project/test-prints/card-2026-12-13 \
  npx vitest run -c sims/vitest.sims.config.ts sims/card_score_renorm.sim.ts
CARD=../project/test-prints/card-2026-12-13 OUT=$SCRATCH/score-out \
  npx vitest run -c sims/vitest.sims.config.ts sims/card_score.sim.ts
```

Variables of the scorer (documented in its header): `MEASURED`, `RERUN`, `NAME`, `COMBOS`. The four-photo set is:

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
- **The scoring rule is frozen.** The scorer (`app/sims/lib/cardScore.ts`, run by `app/sims/card_score.sim.ts`) combines the photos by the rule in force at registration, copied unchanged into `app/sims/lib/combineRegistered2026-12-13.ts` (the median of the accepted photos of a cell, so the mean of two; a single-photo cell from that photo), not by the app's `combine.ts`, which has changed since. The committed `scores.json` and `scores-dll.json` therefore reproduce at every commit, as parsed JSON (the committed files are re-indented) except for one recorded input hash in `scores-dll.json`, that of `measured-e2c-bases-dll.json` before it was re-indented; a vitest, `app/tests/unit/cardScoreReproduces.test.ts`, checks both. Do not edit the frozen module. `CURRENT=1` on the scorer writes a separate `*-current` report under the app's present rule, labelled "current pipeline (not the registered rule)"; it is information, not the registered score.
- Never tune a prediction, model constant or detector after seeing the scores.

## Checks

- The prediction commit precedes the intake commit in `git log`.
- The scoring header's hashes match the files used.
- Report n as read over total; unreadable cells are never substituted.
