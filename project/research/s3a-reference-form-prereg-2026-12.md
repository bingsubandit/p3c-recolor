# Registration: does the rehearsal's calibrated 2.5 against 1.6 for the estimate matter? (Dec 29 2026)

Written and pushed before the run. Simulation only (`app/sims/s3a_reference.sim.ts`, GitHub); no photo is read, nothing is printed or frozen. The method and the pass thresholds of 3A.3 do not change whatever comes out. No "Closed questions" row is reopened: black and white extinction stay as they are; the question is the reference form (black and white held at the estimate).

## Stage

The 3A set and its printed calibration card. Per seed one capture set of 3 synthetic photos (the rehearsal's camera noise), read as the app reads it, fitted by the live `fitCard` (no table bake; the recipes scored are baked from the fitted model). Seeds 1 to 12, the same noise in every truth.

Scored recipes: the 28 unseen recipes of the plate (no black or white), and 20 mixes holding black or white drawn once (seed 20261229) from the set's recipe plan, none on the card. A user of this set does not mix black or white; the second group stands for sets that do.

Error: dE00 on the scorer's scale (relative to each side's own black and white). Parts: |dL*| and the a*b* distance. Also the dE00 without that normalisation. D = calibrated minus estimate, mean over a group's recipes, one value per seed; 95 % t interval over seeds.

## Truths

| Name           | Brown, Skin, Cyan                                      | Black, white                  |
| -------------- | ------------------------------------------------------ | ----------------------------- |
| `held`         | TD x 1.6 (as rehearsed)                                | exactly the estimate's optics |
| `moved`        | TD x 1.6                                               | TD x 1.6 (the rehearsal)      |
| `spread-held`  | the estimate's optics moved by an observed gap (below) | exactly the estimate's optics |
| `spread-moved` | the same draws                                         | TD x 1.6                      |

**The observed gap.** For cyan, magenta and yellow of job 1's `lmmap` fits (`data/benchmark/production/eval-2b/calibrations-3/`, pairs A and B, first seed; opened data) against the estimate of the same filaments from their published values: per channel the ratio of extinction and the difference of the albedo's logit. Each seed draws one of these six (filament, pair) vectors for each of Brown, Skin and Cyan. Cyan, magenta and yellow publish no colour, so this gap includes a stand-in's error and is likely larger than for a filament with a database colour.

## Rules

1. **Is the rehearsal's truth too close to the estimate to be a fair stage?** Yes if the estimate's median error in `moved` (28 recipes, pooled over seeds) is below 3.1, half of the estimate's median on job 1 (6.24).
2. **Does holding black and white cost accuracy when the real ones differ?** The cost is D(moved) minus D(held), and D(spread-moved) minus D(spread-held), per seed. There is a cost if the 95 % interval lies wholly above 0; its size is the mean.
3. **Does the calibrated prediction get worse for a real user in a realistic case?** Realistic: `spread-held` and `spread-moved`. Worse if the interval of D lies wholly above 0 in either recipe group.
4. **Stop and report** if holding black and white is the cause in a realistic case: D is worse in `spread-moved` and not in `spread-held`, or the cost of rule 2 is shown there and larger than the gain of calibrating.

## Amendment (Dec 29, after the four truths above were run and read)

The `spread` truths are not a realistic stage: the estimate's median error in them is about 22 dE00 against 6.24 on job 1 (6.64 to 7.8 on the older sets). Moving one filament's per-channel optics gap onto another colour gives spectra no filament has. They are reported as registered and not used for the answer on a realistic case. Replacement, written before its run:

**`hex-held`, `hex-moved`.** The gap is taken as a colour distance, not as optics. Six values: the dE00 (absolute, as the table predicts them) between the estimate's solid and job 1's `lmmap` solid of the same filament (cyan, magenta, yellow; pairs A and B; same models as above), computed in the sim and printed. Each seed draws for Brown, Skin and Cyan one of the six values and a uniform direction in Lab; the filament's published hex is moved that far (clipped to sRGB, the achieved distance saved), TD x 1.6 as rehearsed, and the truth is the estimate built from those values. Black and white held or moved as before. Seeds 1 to 12. Rules 2 to 4 as above, with these two in place of the `spread` pair.
