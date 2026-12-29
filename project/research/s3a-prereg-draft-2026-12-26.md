# DRAFT, not frozen: registration for 3A.3, the 3A set scored on mixes not used for calibration

Dec 26 2026, revised Dec 29 before any print or photo of this set. Nothing binds until the freeze. Step 2.5 named `lmmap` (provisionally), live for every set since Dec 29 (calibration stage `fit` 3). The print files and the recipe seed are fixed (below).

## Question

After the card workflow, how close are predicted walls of eSUN Brown, Overture Matte Skin and Snapmaker Cyan mixes to the print, and does calibrating beat the estimate? Black and white (Overture Black, Bambu Jade White) are for calibration and reference strips only.

## What existing data answers

Nothing for this set: [`evidence-index.md`](../evidence-index.md), "Sets other than CMYKW, on our card: nothing", and the measurement ledger holds no eSUN Brown or Matte Skin reading. Black, white and cyan were measured as CMYKW card and print cells, never mixed with these two. No row of "Closed questions" is reopened. So no cell below is a repeat of known data, and two prints are needed: the set's calibration card (never printed; planned by the app, 16 cells; the card design is unchanged, decision of Dec 29) and the evaluation plate. Both can follow job 1; neither replaces it.

## What is measured

- 28 unseen wall mixes of the three model filaments, every share at least 15 % (the sub-layer floor), dealt in turn over the four combinations, 7 each: Brown+Skin, Brown+Cyan, Skin+Cyan and all three. The count and the card format are job 1's (32 cells on two cards).
- None is used for calibration: the tools refuse a recipe that is a card cell. The three two-filament combinations are on no card cell at any ratio ("unfamiliar"); three-filament mixes are on the card at other ratios ("familiar"). Both are reported apart.
- 4 repeats: card mixes of model filaments printed again, scored apart (print-to-print).
- Recipes are drawn by `evalSet.evalRecipes` with **seed 20261229** (recipes and their places on the two cards), from the set's recipe plan and the card's plan. They are in [`recipes.json`](../test-prints/s3a/recipes.json).
- The set ([`evalSet3a.ts`](../../app/src/lib/benchmark/evalSet3a.ts)): slot 1 Snapmaker Cyan, 2 eSUN PLA+ Brown, 3 Overture Matte Skin (changed Dec 29 before any print, so that two spools change, not three), 4 Overture Black, 5 Bambu white; black and white calibration only. Brown and Matte Skin take their colour from the OpenPrintTag database, with no TD, as a user adding them in the app gets them.

## The method scored: the live calibration

`fitCard`, the function behind the app's dialog, with the dialog's reading of each photo ([`evalSet.captureCard`](../../app/src/lib/benchmark/evalSet.ts), [`evalLive.ts`](../../app/src/lib/benchmark/evalLive.ts)).

- It starts from the estimate. No saved calibration enters, so the rules on keeping and recalculating records play no part.
- Where the accepted colour cells determine Brown, Skin and Cyan, the fit takes the colour cells only and holds black and white at the estimate as references (the form job 1 scored); else it takes all readings, strips among them. Which form ran is reported. The form with the reference strips on the card is unscored so far; this test scores it.
- One fit per capture set, with the app's one seed. Job 1 averaged five seeds; a user gets one fit, so R (the spread between calibrations) has no seed averaging.
- 3 photos per capture set (job 1 scored pairs).

## Steps

1. Print the calibration card; photograph it (below). Calibrate from the normal photos, starting clean.
2. Freeze: the live calibration of each capture set, the estimate, the two prior comparators, the Bambu, Prusa and refit formulas (`evalFreeze.freezeEval`). Commit, then draw nothing again.
3. Photograph both evaluation cards. The plate may be printed at any time; it is photographed only after the freeze is committed.
4. Score once (`sims/eval_score.sim.ts`).

## What counts

The error of a recipe is its mean dE00 over capture sets, on job 1's frozen scoring (reference-relative, D1 primary, and its rule that a patch beside a too-bright black strip is not read). Over the 28 unseen recipes:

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

## Photos ([instructions](../test-prints/s3a/PHOTO-INSTRUCTIONS.md), job 1's protocol)

One card per photo, front (small tab) to the camera, white paper in front, dark matt cloth behind, light from in front, RAW, filters and HDR off, focus on a white strip and darken until it is not pure white. Mark A and B under the feet of the evaluation cards. Evaluation cards: 3 photos each. Calibration card: 2 sessions (camera and light set up again between them), 3 photos each.

## Print files, sizes, time

In [`test-prints/s3a`](../test-prints/s3a/), built by `app/sims/s3a_files.sim.ts`; hashes in [`files.json`](../test-prints/s3a/files.json). Both pass check_3mf; sliced with bambu-studio-cli on the P3C template, no support, every cell's tools and sub-layers as planned (`card_slice_check.py`, `gcode_check.py --cells`).

| File                       | Cards                    | Time          | Filament | Tool changes |
| -------------------------- | ------------------------ | ------------- | -------- | ------------ |
| `s3a-calibration-card.3mf` | 1, 16 cells, 123 mm      | 2 h 22 m 4 s | 26.5 g   | 450          |
| `s3a-evaluation.3mf`       | 2, 16 cells each, 123 mm | 3 h 42 m 9 s  | 42.9 g   | 499          |

Photos: 12.

## Freeze list

Made by `evalFreeze.freezeEval` after the calibration photos, committed before any photo of cards A and B; `manifest.json` and its `manifest.sha256`.

- **Fixed now:** the two 3MFs, the three card plans and the recipe list (sha256 in `files.json`; the manifest holds the plans' and the evaluation plate's), the set, the published hexes with their sources, seed 20261229.
- **At the freeze:** the commit; the calibration stages; `predictionConfigSha256`; sha256 of the reader and scorer files (`evalPins.ts`; scoring refuses when one differs); names and sha256 of the 6 calibration photos; one hashed prediction file for each live calibration (2), the estimate, the two prior comparators, Bambu, Prusa and Prusa refitted as references, and each other method (5 with the published hex, 5 with the measured colour per capture set: 15); R.

## Decisions (lead, Dec 26, before any photo of the evaluation print)

1. Pass needs all of: median at most 5 and p90 at most 8; spread between repeated calibrations at most 1.5; and either a shown benefit over the estimate (lower bound of B above R) or the estimate itself meeting the median and p90 limits, written down as such (release plan, acceptance table). If the benefit is neither shown nor needed, the result is "not decided", not a pass.
2. Visual agreement: Maia judges the printed cards beside the predicted colours under matched light. A "no" keeps the step open until it is explained; it changes no score.
3. Two capture sets of the calibration card.
4. Only the method chosen at 2.5 is frozen: the live calibration.
5. No optimizer-chosen recipes.
6. Brown and Matte Skin stay out of every fit, choice and constant until the score.
