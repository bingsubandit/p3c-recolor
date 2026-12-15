# Pre-register predictions and score them (the Dec 13 card flow)

The order matters and is fixed: **predict, commit, only then read the photos, then score once.** The Dec 13 card follows it; use the same flow for every new print.

## Inputs

- The design (`project/test-prints/card-2026-12-13/layout.json`) and the arms to predict. For the Dec 13 card, in `project/test-prints/card-2026-12-13/predictions/README.md`:
  - **E0** linear mix of the filament hexes;
  - **E2** the production estimate from hex and TD (carries disclosed owner-fit contamination);
  - **H** the owner's historical table (comparator only);
  - **E2c** the clean estimate (primary) and **E2c-rb1** (declared sensitivity arm).
- The scoring rule written in the same README ("Scoring, fixed before the photos are opened"): read each cell with the shipped pipeline, never replace an unreadable cell, combine photos with the pipeline's rule, report dE00 median, p90, worst, signed dL, da, db, for all cells and the groups solos, black mixes, others.

## Commands

From `app/`. Scratch outputs go outside the repository.

1. Pre-register (before any photo colour is read). Run, then commit the file and its sha256 in the predictions README:

```bash
LAYOUT=../project/test-prints/card-2026-12-13/layout.json OUT=/tmp/pred-clean.json PHOTONS=20000 \
  npx vitest run -c sims/vitest.sims.config.ts sims/card_predictions_clean.sim.ts   # about 2 min
# E0, E2 and H arms: sims/card_predictions.sim.ts, same variables
```

2. Intake the photos ([`card-intake.md`](card-intake.md)); open `sealed.json` only after step 1 is committed.
3. Re-measure on the E2c bases, then score:

```bash
PHOTOS=../data/photos/APC_0056.dng,../data/photos/APC_0060.dng CARD=../project/test-prints/card-2026-12-13 \
  npx vitest run -c sims/vitest.sims.config.ts sims/card_score_renorm.sim.ts
CARD=../project/test-prints/card-2026-12-13 OUT=/tmp/score-out \
  npx vitest run -c sims/vitest.sims.config.ts sims/card_score.sim.ts          # about 1 s
```

Variables of the scorer (documented in its header): `MEASURED`, `RERUN`, `NAME`, `COMBOS`. The four-photo set of Dec 15 is:

```bash
MEASURED=intake/measured-dll.json RERUN=intake/measured-e2c-bases-dll.json NAME=scores-dll \
  COMBOS=APC_0056.dng+APC_0060.dng,APC_0057.dng+APC_0059.dng \
  CARD=../project/test-prints/card-2026-12-13 OUT=/tmp/score-out \
  npx vitest run -c sims/vitest.sims.config.ts sims/card_score.sim.ts
```

## Outputs

- Predictions: a JSON per arm group with the layout hash. Committed ones: `project/test-prints/card-2026-12-13/predictions/predictions.json` (sha256 423a2086...ef61) and `predictions-clean.json` (sha256 c31ea2cf...4077).
- Scores: `scores*.json` and tables (`.md`) per set. Committed: `project/test-prints/card-2026-12-13/score/` (`README.md` has the method and results; `scores-dll.json` is the four-photo set).
- Ledger rows in `data/measurements/` ([`card-intake.md`](card-intake.md)).

## Failure handling and honesty rules

- **Scoring reveals the holdout.** Score each test set once per change, at the end, and report what comes out. Once a test set influenced a decision, say so and stop calling it held out (`docs/standing-rules.md`, "Evaluation protocol"). After the card is used to calibrate, its cells are fit data: a calibrated fit must be scored on recipes that are not on the card.
- A predictions file that does not match its recorded hash: compare values, not bytes. The committed JSON is re-indented by the formatter, so a fresh output differs in bytes; parse both and compare. If the values differ, stop: either the code changed since the pre-registration (see below) or the pre-registration is not the file you think.
- **Scores depend on `app/src/lib/calibration/combine.ts`.** Commit 688880f (log-space robust combination) changed it after the Dec 13 card was scored. A scoring run at current `main` therefore differs from the committed tables by about 0.01 to 0.1 dE00 per statistic (for example E0 solos median 10.61 against 10.60). With `combine.ts` as of commit 08a8e24 the `scores-dll.json` values reproduce exactly. A difference of this kind is not a failure; record which combine version a table used.
- Never tune a prediction, model constant or detector after seeing the scores.

## Checks

- The prediction commit precedes the intake commit in `git log`.
- The scoring header's hashes match the files used.
- Report n as read over total; unreadable cells are never substituted.

## Verified runs

Dec 15 2026, c962426 (clean clone, LFS pulled for APC_0056 and APC_0060):

- `card_predictions_clean.sim.ts` at 20000 photons took 2 min 9 s; parsed JSON equals `predictions-clean.json` exactly (only the byte hash differs, formatting).
- `card_score.sim.ts` default set ran in 1 s; it does not equal the committed `scores.json` (E0 solos median 10.612 against 10.601; key `nub0LastPhoto` against `nub0APC_0060`).
- `card_score.sim.ts` with the four-photo variables ran in 1 s; with `combine.ts` checked out from 08a8e24 the output equals `scores-dll.json` exactly (the one difference is the recorded sha256 of an input file, formatting); at current main it differs as described above.
- Not run: `card_predictions.sim.ts` (E0, E2, H arms) and `card_score_renorm.sim.ts`.
