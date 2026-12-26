# DRAFT, not frozen: registration for 3A.3, the 3A set scored on mixes not used for calibration

Dec 26 2026. Nothing here binds until the lead answers the questions below and step 2.5 names the method; the plate, the recipe seed and the predictions are made after that.

## Question

After the card workflow, how close are predicted walls of eSUN Brown, Overture Matte Skin and Snapmaker Cyan mixes to the print, and does calibrating beat the estimate? Black and white (Overture Black, Bambu Jade White) are for calibration and reference strips only.

## What existing data answers

Nothing for this set: [`evidence-index.md`](../evidence-index.md), "Sets other than CMYKW, on our card: nothing", and the measurement ledger holds no eSUN Brown or Matte Skin reading. Black, white and cyan were measured as CMYKW card and print cells, never mixed with these two. So no cell below is a repeat of known data, and two prints are needed: the set's calibration card (never printed; planned by the app, 16 cells) and the evaluation plate. Both can follow job 1; neither replaces it.

## What is measured

- 28 unseen wall mixes of the three model filaments, every share at least 15 % (the sub-layer floor), dealt in turn over the four combinations, 7 each: Brown+Skin, Brown+Cyan, Skin+Cyan and all three. The count and the card format are job 1's (32 cells on two cards).
- None is used for calibration: the tools refuse a recipe that is a card cell. The three two-filament combinations are on no card cell at any ratio ("unfamiliar"); three-filament mixes are on the card at other ratios ("familiar"). Both are reported apart.
- 4 repeats: card mixes of model filaments printed again, scored apart (print-to-print).
- Recipes are drawn by `evalSet.evalRecipes` with a seed written here at the freeze, from the set's recipe plan and the printed card's saved plan.

## Steps

1. Print the calibration card; photograph it (below). Calibrate from the normal photos, starting clean.
2. Freeze: the method of 2.5 on each capture set with job 1's five fit seeds, the estimate, the two prior comparators, the Bambu, Prusa and refit formulas (`evalFreeze.freezeEval`). Commit, then draw nothing again.
3. Print the evaluation plate; photograph both cards.
4. Score once (`sims/eval_score.sim.ts`).

## What counts

The error of a recipe is its mean dE00 over capture sets and seeds, on job 1's frozen scoring (reference-relative, D1 primary). Over the 28 unseen recipes:

| Line                                                                    | From the plan                                 | Pass rule?          |
| ----------------------------------------------------------------------- | --------------------------------------------- | ------------------- |
| median at most 5 and p90 at most 8                                      | release gate "user calibration", stage 2 exit | yes (Q1)            |
| spread between calibrations (R, frozen before printing) at most 1.5     | release gate                                  | Q1                  |
| calibration beats the estimate: one-sided 95 % lower bound of B above R | acceptance checklist, S9 rule                 | Q1                  |
| visual agreement under matched light                                    | stage 2 exit                                  | Q2 (no rule stated) |
| check_3mf OK and the sliced recipes match                               | 3A exit, "verified export"                    | yes                 |

B is the median over recipes of (estimate error minus calibrated error), with job 1's two-stage bootstrap. A failed fit counts with the estimate's colours. A cell no photo can read means the card is photographed again. Results are reported for this set only: three model filaments, five slots, both references present; one set does not show arbitrary sets.

Power at n = 28 with 2 capture sets, job 1's formula and assumed spreads: detectable benefit about 3.0 dE00 above R.

## Photos (job 1's protocol, `test-prints/eval-2b-job1/PHOTO-INSTRUCTIONS.md`)

One card per photo, front (small tab) to the camera, white paper in front, dark matt cloth behind, light from in front, RAW, filters and HDR off, focus on a white strip and darken until it is not pure white. Mark A and B under the feet. Evaluation cards: 3 photos each. Calibration card: 2 sessions (camera and light set up again between them), 3 photos each (Q3).

## Size and time

- Evaluation plate: two cards of 123 mm (under 130 mm), 16 cells each. A rehearsal plate of this format with this set's five slots sliced on Dec 26 at 3 h 37 m, 43 g (command line, P3C template); check_3mf OK. The final recipes will differ somewhat.
- Calibration card: not sliced here; the app shows its time and weight.
- Photos: about 12.

## Questions for the lead

1. Which lines must hold for 3A to pass: only median and p90, or also the spread of 1.5 and a shown benefit? If the estimate is already within the limits, does a benefit still matter (the plan allows an explicit decision)?
2. Visual agreement: who judges, against what, and can it fail the step?
3. Capture sets of the calibration card: 2 (recommended; job 1 ran on 2) or 3?
4. Freeze only the method of 2.5 (recommended, 10 fits), or all three as report-only arms (30 fits)?
5. Add optimizer-chosen recipes for target colours, as job 1's four slots? Not in the tools now; recommended no.
6. The plan asks to withhold some materials from global selection: are Brown and Matte Skin to stay out of every fit and choice until the score (recommended yes)?
