# DRAFT, not frozen: registration for 3A.3, the 3A set scored on mixes not used for calibration

Dec 26 2026. Nothing here binds until step 2.5 names the method; the plate, the recipe seed and the predictions are made after that.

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

| Line                                                                    | From the plan                                 | Pass rule?                            |
| ----------------------------------------------------------------------- | --------------------------------------------- | ------------------------------------- |
| median at most 5 and p90 at most 8                                      | release gate "user calibration", stage 2 exit | yes                                   |
| spread between calibrations (R, frozen before printing) at most 1.5     | release gate                                  | yes                                   |
| calibration beats the estimate: one-sided 95 % lower bound of B above R | acceptance checklist, S9 rule                 | yes                                   |
| visual agreement under matched light                                    | stage 2 exit                                  | Maia judges; a no keeps the step open |
| check_3mf OK and the sliced recipes match                               | 3A exit, "verified export"                    | yes                                   |

B is the median over recipes of (estimate error minus calibrated error), with job 1's two-stage bootstrap. A failed fit counts with the estimate's colours. A cell no photo can read means the card is photographed again. Results are reported for this set only: three model filaments, five slots, both references present; one set does not show arbitrary sets.

Power at n = 28 with 2 capture sets, job 1's formula and assumed spreads: detectable benefit about 3.0 dE00 above R.

## The other methods (added Dec 28, before any data)

Every other method (Bambu, Prusa published and refitted, PaintPort, ImageMap) is scored with the published hex and with the measured colour of the pure filament from **the same calibration card**, on the same capture sets as ours. All are frozen in step 2 with our predictions and all are reported, with paired 95 % intervals (ours minus theirs, over the 28 unseen recipes). No pass rule depends on them. This set is nobody's home ground except for black, white and cyan, which our development prints used.

**Change of Dec 28, made after job 1 was scored but before any 3A.3 or sealed-set photo.** Owner: "Best fitting colors is not a fair comparison, its working backwards. The actual user flow for their models is just inputting the correct color based on the filament color." The rival arms are each formula as shipped with a colour typed in, and no other: (1) the filament's published hex, (2) the measured colour of the pure filament (variant a). The registration's fitted variants (b, c, c-mixes) are removed. Both arms are reported; the better of the two is never presented as the method. Verdicts: Bambu, Prusa as published, PaintPort, ImageMap, each with both arms.

**Prusa refitted: no verdict (Dec 28, before any photo).** Prusa with constants we refitted on its own fitting set is one extra entry marked **not as shipped**: no user has those constants, and the owner's rule is the tool as shipped with a colour typed in. It was scored on job 1 before this decision; both its arms stay frozen and reported, so nothing is hidden.

**A filament with no published colour (Dec 28, before any photo).** Snapmaker publishes none for Cyan. The published-hex arm then types in the FOGRA39 stand-in; it is reported, marked **no published colour; stand-in**, and carries no verdict. For a set with such a filament the measured colour carries the verdict. The freeze refuses if the calibration card gives no measured colour for that filament.

**Published hex.** Each filament's real one, with its source, goes into the freeze configuration (`publishedHex`, required for every slot): the maker's, else the OpenPrintTag database's ([`openprinttag.json`](../../app/src/assets/openprinttag.json), database commit 040fd69b).

- Brown: eSUN PLA+ Brown (sold as PLA+ / Pro, basic finish), the database entry "PLA+ Brown". The database has no separate PLA Pro brown entry; "PLA+HS Brown" and "PLA Basic Brown" are other product lines.
- Matte Skin: the database entry Overture "Matte PLA Skin".
- Black and white: the values of `publishedFilaments.ts`.
- Cyan: none (above).

**Tools (built Dec 28, nothing frozen with them yet).** `evalFreeze.freezeEval` calls `fair_comparison.py set` with the calibration card readings that our own fits use, and writes one hashed file per arm without calibration and one per arm and capture set with it (`evalRivals.ts`). A registered arm that is missing, unlisted or changed makes the scoring fail.

**Numbers (`evalScore.analyseRivals`).** Over the 28 unseen recipes. An arm's error of a recipe is its mean over capture sets, as ours is (ours also over the fit seeds). Per arm: mean, median, p90, worst, number under 5, recipes where ours is nearer, and ours minus theirs, mean over recipes, with a paired percentile 95 % bootstrap over recipes (10,000, seed 20261228). Three comparisons with words:

1. the estimate against the published hex;
2. the shipped calibrated method against the measured colour;
3. the shipped calibrated method against the published hex.

**Words, fixed now.** For one arm: **ahead** if the whole interval is below 0, **behind** if the whole interval is above 0, otherwise a **tie**. For a formula as a whole, calibrated (comparisons 2 and 3): **ahead** only if ahead of both its arms that carry a verdict, **behind** if behind at least one, otherwise a **tie**.

## Photos (job 1's protocol, `test-prints/eval-2b-job1/PHOTO-INSTRUCTIONS.md`)

One card per photo, front (small tab) to the camera, white paper in front, dark matt cloth behind, light from in front, RAW, filters and HDR off, focus on a white strip and darken until it is not pure white. Mark A and B under the feet. Evaluation cards: 3 photos each. Calibration card: 2 sessions (camera and light set up again between them), 3 photos each.

## Size and time

- Evaluation plate: two cards of 123 mm (under 130 mm), 16 cells each. A rehearsal plate of this format with this set's five slots sliced on Dec 26 at 3 h 37 m, 43 g (command line, P3C template); check_3mf OK. The final recipes will differ somewhat.
- Calibration card: not sliced here; the app shows its time and weight.
- Photos: about 12.

## Decisions (lead, Dec 26, before any photo of the evaluation print)

1. Pass needs all of: median at most 5 and p90 at most 8; spread between repeated calibrations at most 1.5; and either a shown benefit over the estimate (lower bound of B above R) or the estimate itself meeting the median and p90 limits, written down as such (release plan, acceptance table). If the benefit is neither shown nor needed, the result is "not decided", not a pass.
2. Visual agreement: Maia judges the printed cards beside the predicted colours under matched light. A "no" keeps the step open until it is explained; it changes no score.
3. Two capture sets of the calibration card.
4. Only the method chosen at 2.5 is frozen.
5. No optimizer-chosen recipes.
6. Brown and Matte Skin stay out of every fit, choice and constant until the score.
