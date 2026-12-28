# Registration: the other methods with the same calibration data (Dec 28 2026)

Written and committed before any variant below was scored on job 1. Asked for by the owner: "Score us fairly against the other methods". Code: [`tools/bench/fair_comparison.py`](../../tools/bench/fair_comparison.py); its `card` stage never opens job 1.

**Post hoc.** Job 1 is opened: its results per method, and where lmmap is wrong, were known when this was written. So the variants are fixed by rule, all are reported, and none is picked by its job 1 score.

**Home ground.** Our prints influenced our model; Prusa's fitting set tuned Prusa's formula, and its holdout is the same lab, printer and measuring method. Neither decides who is better. The neutral tests are 3A.3 and the sealed Bambu set (last section).

## Formulas

Bambu FilamentMixer; Prusa ColorMix as published; Prusa refitted (11 constants, Prusa's fitting set only); and the two baselines of [`baselines-prereg.md`](../../data/benchmark/baselines-prereg.md): PaintPort Yule-Nielsen n = 2 and ImageMap with its registered mapping.

## 1. Without calibration

Everyone gets the hexes and TDs our estimate gets. Cyan, magenta and yellow publish neither: their hexes are the FOGRA39 stand-ins, and only black and white have a TD. ImageMap uses its own fallback where no TD is published. Ours: `estimate`.

## 2. With the same calibration data

Input: the frozen Dec 13 targets (targets-v4), pairs A and B, the same 16 cells and centre as lmmap, relative to black and white. Errors in every fit are on the scorer's scale (D1 primary). Black and white keep their hexes, as they are held for lmmap: the card has them only as references, so it cannot give their colour. Ours: `lmmap`; `lmeb` and `coord` are listed because lmmap was selected on job 1.

| Variant   | What changes                                                                                                                                                                                                        | For                     |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| (a)       | measured colours of the pure cyan, magenta and yellow cells instead of the hexes (clipped to the screen range, 8 bits: what the tools accept)                                                                       | all five                |
| (b)       | (a), and the 11 constants refitted on the card's 13 mixes with the existing refit (mean dE00), from the published and from the fitting-set constants; the start is chosen by leave-one-out on the card; both listed | Prusa                   |
| (c)       | free colours of cyan, magenta and yellow (9 numbers), least sum of squared dE00 over the 16 cells: lmmap's data term. No prior (lmmap has one)                                                                      | all five                |
| (c-mixes) | (c) on the 13 mixes only, so the solids do not hold the colours back: the most favourable case for a formula used for mixes                                                                                         | all five, a sensitivity |

(b) is for Prusa only: the others have no constants of their own that a card can fit. The colour search starts from the hexes and from (a) and keeps the lower card loss. A global search (differential evolution, card only, pair A) found at most 0.3 % less loss.

## Scoring

Job 1's readings, scale and recipes, as scored on Dec 27. The error of a recipe is the mean over the two pairs (ours also over five fit seeds). Primary: the 24 seeded recipes. All 28 are listed too, but 4 of them are card cells, so every calibrated method saw them. Reported: mean, median, p90, worst, number under 5, recipes where ours is nearer, and ours minus theirs with a paired bootstrap over recipes (10,000, seed 20261228, percentile 95 %).

**Words.** Ahead: the whole interval is below 0. Behind: the whole interval is above 0. Otherwise a tie. Against a formula with several variants we are ahead only if we are ahead of every one.

Control: the script must reproduce the registered per-recipe scores of the three frozen comparators to 0.001, or it stops.

## The neutral tests: arms fixed now

3A.3 and the sealed Bambu set score every formula above without calibration **and** with the same calibration card, in every variant above, on the same capture sets as ours. `fair_comparison.py set JOB OUT` makes these predictions for any filament set from hexes, TDs and card readings; black and white are the set's reference filaments, all others are free, and a filament without a solid cell on the card keeps its hex in (a). They are frozen with our predictions, before any photo of the evaluation print. All are reported with the words and intervals above; no pass rule of ours depends on them.

Bambu's mixer is described publicly as a polynomial trained on Mixbox (paint) data ([Prusa's ColorMix post](https://blog.prusa3d.com/de/drucken-mit-dutzenden-von-farben-unser-neues-open-source-programm-colormix-fuer-easyprint-und-prusaslicer_136079/)). Whether Bambu also tuned it on Bambu filaments is unknown, so the Bambu set may be its home ground.
