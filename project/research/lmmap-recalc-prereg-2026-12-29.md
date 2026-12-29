# Recalculation under lmmap: two checks, registered before the first run (Dec 29 2026)

Script: `app/sims/lmmap_recalc.sim.ts`. Synthetic, 8 seeds each. Differences are paired over seeds, with a 95 % t
interval. "Really worse" means the whole interval lies above 0.

## 1. Released calibrations with black and white fitted

Rule proposed (lead): recalculate them with lmmap on every reading (`CardFitInput.everyReading`), so black and white
are fitted again and no saved value becomes a reference. That form was never scored.

- Cases `refit-builtin`, `refit-main3a`. Truth: per filament mu_t scaled by exp(0.3 z), per channel exp(0.1 z), albedo
  shifted 0.05 z. Two photos' readings from the model with standard errors drawn from those of job 1's reader.
- Saved fit: today's method (`lmmap` off), which stands for what released builds saved. Again: lmmap on the same
  readings.
- Error: mean dE00 to the truth over about 60 recipes off the card. a = again, b = saved.
- Use the rule if neither case is really worse. Else stop and report; the released-build test stays as it is.

## 2. The comparison of `recalculate.slow.test.ts`

The test asks that a recalculation has a lower error than the calibration saved from a reader 1.2 times too bright.
With one noise-free card and a truth 1.3 times more opaque in every filament it was 4.07 against 3.61. The suspected
cause (not verified): black and white are held at the estimate.

- Cases `reader-all` (the test's truth, every filament) and `reader-colours` (only the three colours scaled).
- The test's card rendered with noise of 2 levels, a seed per run. a = lmmap on the true readings (the recalculation),
  b = lmmap on the biased ones. Error: the test's (median dE00 over the true colour-cell readings).
- If `reader-all` is not really worse, the test's one-card comparison may be replaced by this one over seeds. If it is,
  stop and report: a limit of holding black and white. `AUTO_RECALCULATE` stays false either way.

## Results (added after the runs; 8 seeds, mean difference a - b in dE00 [95 % interval])

- `refit-builtin` -0.81 [-1.60, -0.03]; `refit-main3a` -0.94 [-2.38, 0.50]. Neither really worse: the rule is used.
- `reader-all` -1.56 [-1.76, -1.36]; `reader-colours` -1.48 [-1.65, -1.31]. Recalculation is better in both: the
  one-card comparison of the slow test is replaced by this one. The cause of its one noise-free case is not found.
