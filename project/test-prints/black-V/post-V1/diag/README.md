# V1 diagnostics D1, D2, D3 (pre-registration 2026-12-09c)

Outputs of `data/measurements/scripts/black_v/diag/run_diag.py` on the selected V1 optima (resid, grid, profile pass 1 and 2, reeval jobs of `app/sims/black_v_diag.sim.ts`). Summaries: `diag-<v>.txt`, `diag-<v>.json`; per-point profile and re-evaluation files in `<v>/`.
Runs: resid, grid and optimum re-evaluation 48474538163 (G1), 48474559165 (G2) and 48491724313 (G1 reeval), 48491747074 (G2 reeval); pass 1 48490252664 (G1), 48495723794 (G2); pass 2 48495747577 (G1), 48512441442 (G2); 2M reruns 48512532195 (G1), 48539676732 (G2).
D1 unsupported (nu_hat 0); D4 not run (not built in the sim; see report).

## Exploratory: mean scaled residual per unit and channel (behind the significant D2 unit block)

Exploratory, computed after D1-D3 from `resid-<v>.json` (no new runs); not a registered test. Unit = print unit (recipe label), columns = L*, a*, b*. SE = cluster-robust (clusters = the 12 windows of the unit, one value per window and channel, sd/sqrt(12)). Prior rows excluded.

G1 (n=48 windows; mean scaled residual +- cluster-robust SE, clusters = windows; channels L*, a*, b*, residual = Lab difference / sigma)
| C | 12 | +0.13 +- 0.32 | -0.09 +- 0.40 | +0.53 +- 0.39 |
| Y | 12 | +1.05 +- 0.54 | -0.13 +- 0.41 | -0.22 +- 0.89 |
| W | 12 | -0.24 +- 0.46 | -0.37 +- 0.42 | +0.83 +- 0.28 |
| K10W90 | 12 | +0.04 +- 0.66 | +0.58 +- 0.18 | -0.49 +- 0.20 |
G2 (n=48 windows; mean scaled residual +- cluster-robust SE, clusters = windows; channels L*, a*, b*, residual = Lab difference / sigma)
| C | 12 | +0.02 +- 0.46 | +0.01 +- 0.43 | +0.45 +- 0.41 |
| Y | 12 | +0.44 +- 0.49 | -0.22 +- 0.38 | -0.38 +- 0.69 |
| W | 12 | -0.42 +- 0.49 | -0.50 +- 0.35 | +0.88 +- 0.24 |
| K10W90 | 12 | +0.12 +- 0.73 | +0.78 +- 0.22 | -0.47 +- 0.21 |

D4: not built. The 09c text (post-V1 README) says only "D4 (bootstrap) is deferred: it runs only if D1's result is unsupported or borderline"; it gives no resampling unit, statistic or criterion, and "B=19" appears nowhere in the repo. Reported to the lead instead of improvised.

Lead decision 2026-12-10: D4 was never specified in the registration (only "deferred, runs if D1 is unsupported"); it is not built. D1 stays unsupported: no registered verdict on lack of fit. Birge ratios 1.74 (G1) and 1.69 (G2) are reported as descriptive only.
