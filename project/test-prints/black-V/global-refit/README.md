# Global P3C v2 refit (G1 form, black's optics free): stopped at the synthetic recovery check (2026-12-10)

**Result: the real fit was NOT run.** The step-1 stop rule fired: with K free, the engine's ratio-form likelihood does not recover K's albedo (and biases d) on synthetic data with noise at the stated sigma. No parameters JSON, profile interval or V1+V2 residual table exists. Data sets: V1 (skins, tiles), V2 (T-frame tiles), wedge (Dec 3, `p1..p3_res.json`) only; no locked set was touched.

Script: `app/sims/black_v_global_refit.sim.ts`, `app/sims/globalRefitLib.ts` (branch `claude/sharp-curie-aaub56`, also on main). Deterministic route only (checked: every row routes to `ad` or `cell`, no Monte Carlo): adding-doubling for pins, bare halves, tiles and the wedge, the 2D cell solver for the 6 K10W90 skins (CELL_COARSE in stage 1 at 4000 photons, CELL_FAST in stage 2 at 40000). 126 ratio rows + 24 single-point reference rows (see 2).

## Setup choices (all before any fit)

1. **Tile windows as 1D stacks.** The V tile and bare windows are kernel windows over a K|W split base (not 1D, so neither AD nor the cell solver can take them). They are replaced by the 1D stack over the window's own half base. Cost, against the window kernel (400 000 photons, shipped model, `edge/edge-check.json`): median |rel diff| about 0.5 %, K-containing mixes (units 3 to 5) <= 1.2 %, bare W +1.35 %, but Y tiles over W 3 to 8 % (unit 1, red channel). Caveat of any fit that uses it; not corrected.
2. **Single-point K/W reference rows.** First attempt (ratio rows only) collapsed: with K free the optimum made K as bright as W (K alb 0.995, d at its bound 0.05, data chi2 6 of 378), because `q = (S-K)/(W-K)` puts the data on the model's own K and W footing: when W-K shrinks every residual vanishes. Fix kept: the K and W pins (F photo) and bare halves (T photos, wedge) also enter as single-point rows (engine fallback `ref: null`, Lab of `gain*h(R+sheen)+offset` against the raw reading scaled once per photo by WHITE_LEVEL / mean raw of its W references). Run 48651628876 (first, degenerate attempt).
3. **Wedge** as one pseudo photo `B0`: per tile and half the mean over the 3 photos of q against the row's bare halves, sigma = pooled between-photo sd of the Lab coordinates (2.50), gamma free (JPEG).
4. Synthetic truth: shipped optics with C, M, Y, W mut x1.25, K mut x1.6 and K alb x0.6 (0.163, 0.166, 0.182), d = 0.008; noise: Gaussian Lab at each row's sigma. Starts: prior, two Latin hypercube points (seed 20261210).

## Recovery (`synthetic-recovery.json`; z = (fit - truth) / posterior sd)

| data                            | K mut z (r, g, b) | K alb z (r, g, b)    | d fit (truth 0.008), z     |
| ------------------------------- | ----------------- | -------------------- | -------------------------- |
| noise-free, 3 starts            | -0.3 -0.3 -0.3    | +0.2 +0.2 +0.2       | 0.0098, +0.4               |
| noise seed 1, 3 starts          | 0.0 +0.1 +0.6     | +7.0 +6.9 +7.3       | 0.0177, +1.5               |
| seeds 2, 3, 4, 5 (prior start)  | within -0.6..+1.1 | +5.1 .. +6.8 (all 4) | 0.018, 0.009, 0.020, 0.022 |
| noise on single-point rows only | -0.2 -0.3 -0.3    | +0.4 +0.3 +0.2       | 0.0100, +0.4               |
| noise on ratio rows only        | 0.0 +0.2 +0.6     | +6.3 +6.3 +6.8       | 0.0172, +1.5               |

All 3 starts of a variant end in the same optimum (cost within 0.1). Noise-free: exact up to the prior pull. With noise: K mut is recovered; K alb ends at 0.47 to 0.55 (truth 0.16) in all 5 seeds and d is high in 4 of 5 (+0.01), with the nuisance sheen at about -0.05 (prior sd 0.02). Data chi2 at the optimum is 278 against 458 at the truth (about 65 parameters), far more than noise fitting explains.

**Cause (shown by the last two rows):** noise on the ratio rows alone reproduces the bias; noise on the single-point rows alone does not. In `obsResidual` the measured sample is `v_meas = RK + q_meas (RW - RK)` with the MODEL's K and W, so the residual noise scales with the model's own contrast `RW - RK`; the fit lowers its cost by lowering the contrast (brighter K, larger d, negative sheen). It is a bias of the likelihood, not of the optimiser (starts agree) and not of the cell/AD solvers. Any fit with K free in this engine carries it; K frozen (all previous print V fits) hides it.

## Open (a design decision, not taken here)

A q-space likelihood for the ratio rows: residual `(q_pred - q_meas) / sigma_q` per channel with `sigma_q` from the data's own contrast (or the joint photometric likelihood of `fitv2/joint.ts`, which estimates the field and black level together), instead of Lab differences on the model's own footing. Then repeat step 1 (noise-free and 5 noise seeds must give |z| < 2 on K mut, K alb and d), then the real fit. The scripts here already run every mode (`start`, `select`, `profile`, `profmerge`, `truth`, `edge`) on the deterministic route, ~4 min per fit on a runner.

Runs (`sim.yml`, branch `claude/sharp-curie-aaub56`): 48651628876 (first attempt, collapse; edge check), 48654296204 (noise-free and seed 1, 3 starts each), 48655393742 (seeds 2 to 5), 48656223456 (noise only on ratio / single rows).

## Update: joint photometric likelihood (fitv2/joint.ts), same truth (run 48658353612)

Script `app/sims/black_v_joint_refit.sim.ts` (modes start, frozen, select, profile, profmerge; also on branch `claude/grefit-joint`). Windows: V1 (F, T), V2 (T) and the 3 wedge photos as raw linear readings of samples, K and W references with per-photo field, sheen and black level (Student-t, model-error scales estimated), deterministic route, K and d free, bleed off, statRel 0.01 assumed (no pixel statistics saved). Synthetic readings: y = g_p (1 + 0.15 u) R + 0.002 + noise sd 0.02 max(y, 0.1 scale). 3 starts per dataset (prior, lhs0, lhs1); all end within about 1 cost unit. Files: `joint-synthetic/`, `joint-synthetic-summary.json`.

z = (fit - truth) / posterior sd, best start:

| data       | K mut z (r, g, b)  | K alb z (r, g, b)  | d fit (truth 0.008), z |
| ---------- | ------------------ | ------------------ | ---------------------- |
| noise-free | -0.1 0.0 +0.1      | +0.2 +0.2 +0.2     | 0.0082, +0.1           |
| seed 1     | -0.9 -1.0 +0.5     | -0.4 -0.1 +0.8     | 0.0098, +0.8           |
| seed 2     | **-3.1** -1.2 -1.8 | -0.4 +1.1 0.0      | 0.0157, **+2.5**       |
| seed 3     | +0.4 -0.1 +0.2     | 0.0 +0.6 0.0       | 0.0075, -0.2           |
| seed 4     | +1.2 +0.2 +1.0     | **+2.1** -0.2 +0.2 | 0.0056, -1.1           |
| seed 5     | +0.9 -1.3 -0.7     | +0.4 +0.4 -0.4     | 0.0102, +0.9           |

The ratio-form bias is gone: signs are mixed, the rms z over the 35 noisy values is 1.05 (the posterior sd is about calibrated). But the pass criterion (|z| < 2 on K mut, K alb and d in every seed) is NOT met: 3 of 35 values exceed 2 (seed 2 K mut r -3.1 and d +2.5, seed 4 K alb r +2.1). Stopped here as briefed; the real fit was not run.

K frozen at the truth, ratio-form engine (ratio rows only, d free, same 5 noise seeds; `joint-synthetic/start-ratiofrozen-prior-n*.json`): d = 0.0127, 0.0097, 0.0089, 0.0142, 0.0147 (truth 0.008; z +2.4, +1.0, +0.6, +3.0, +3.2; mean 0.0120). So the ratio form is biased in d (about +50 %, +0.004) even with K known: the earlier print V G1 value d = 0.0041 (K frozen) may be an overestimate by a similar amount; that comparison is only indicative (different data and noise level).
