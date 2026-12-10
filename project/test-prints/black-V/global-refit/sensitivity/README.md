# Sensitivity of the real joint fit (2026-12-10; nothing adopted, no site default changed)

Same joint-likelihood script (`app/sims/black_v_joint_refit.sim.ts`), deterministic route, starts g1, prior, lhs0, lhs1 plus a restart from the committed optimum (`../real/parameters.json`, tag opt). Runs 48663956411 (A), 48663970632 (B), 48663984519 (C), 48665137823 (opt restarts), 48666073189 (profile A), 48666088865 (profile C). Per-variant optimum: `selected-A.json`, `-B`, `-C`; table `sens_table.json`; d profiles `profile-d-A.json`, `profile-d-C.json`. Residuals are in-sample dE00 of the joint diagnostic colours.

|                                                             | real (all data)                                | A: no wedge                                    | B: all data, d fixed 0.0041                    | C: statRel 0.02                                |
| ----------------------------------------------------------- | ---------------------------------------------- | ---------------------------------------------- | ---------------------------------------------- | ---------------------------------------------- |
| cost (n windows)                                            | 1762.41 (300)                                  | 356.08 (90)                                    | 1767.54 (+5.13, 2 x delta 10.3)                | 1605.18 (300)                                  |
| confirmed by                                                | prof0.03, prof0.012                            | prior only (starts 356 to 376: multimodal)     | g1, opt                                        | opt, g1                                        |
| d                                                           | 0.0229 +- 0.0074; profile 0.0075 to 0.041      | 0.0040 +- 0.0042; profile 0.0024 to 0.0045     | fixed                                          | 0.0176 +- 0.0070; profile 0.013 to 0.040       |
| K mut r, g, b                                               | 37.4 +- 6.2, 21.3 +- 4.0, 18.0 +- 3.3          | 44.4 +- 7.7, 28.1 +- 5.4, 34.0 +- 7.1          | 45.9 +- 7.4, 30.3 +- 5.5, 25.9 +- 4.9          | 40.2 +- 7.1, 23.1 +- 4.5, 19.2 +- 3.7          |
| K alb r, g, b                                               | 0.708 +- 0.065, 0.170 +- 0.179, 0.334 +- 0.158 | 0.724 +- 0.089, 0.136 +- 0.171, 0.598 +- 0.121 | 0.690 +- 0.070, 0.162 +- 0.173, 0.340 +- 0.162 | 0.712 +- 0.066, 0.174 +- 0.182, 0.330 +- 0.158 |
| thin 0.4 mm over W, dE00: K10W90 / C90K10 / Y90K10 / C10W90 | 0.34 / 3.81 / 3.27 / 1.40                      | 0.39 / 3.46 / 1.06 / 0.75                      | 0.40 / 3.37 / 1.77 / 0.85                      | 0.38 / 3.81 / 3.05 / 1.38                      |
| wedge median dE00                                           | 2.38                                           | n/a                                            | 2.38                                           | 2.30                                           |

Frozen K for reference: mut 21.3, 24.5, 17.0; alb 0.271, 0.277, 0.303.

**Stable across A to C:** K alb red 0.69 to 0.72 (sd 0.07 to 0.09; frozen 0.27), K mut red 37 to 46 (sd 6 to 8; frozen 21), K alb green (0.14 to 0.17, sd 0.17: not informed), the C and W optics, ri 0.56 to 0.70, the C90K10 thin-tile residual (3.4 to 3.8, not helped by any variant), K10W90 thin residual (0.3 to 0.4). The red shift is therefore NOT caused by the wedge JPEGs (it persists without them), by d (it persists at d = 0.0041) or by the window sd (doubling it changes nothing).
**Not stable:** d (0.004 without the wedge, 0.018 to 0.023 with it; the profiles are rugged, e.g. C reaches a lower cost at d 0.03 than at its optimum); K mut blue (18 to 34), K alb blue (0.33 to 0.60); Y blue mut (5.6 with the wedge, 18.6 without); the thin Y90K10 residual (1.1 to 3.3). B costs 5.1 more than the optimum (2 x delta 10.3): fixing d at the ratio-form value is disfavoured by the full data but not by the V-only data (A fits d = 0.0040 with sd 0.004).
**Selection and interval under C:** same optimum (the restart from the real optimum wins; d 0.0176 against 0.0229, inside the sd), interval 0.013 to 0.040 against 0.0075 to 0.041: unchanged in practice.

**Most likely cause of the K-red shift (all untested):**

1. Evidence against a data feature of the K pins: the measured K/W pin ratios are flat or slightly BLUE-high (F pins 0.043 to 0.055 red, 0.043 to 0.055 green, 0.053 to 0.064 blue; T bare halves likewise), not red-high. A red albedo of 0.7 for the K filament is therefore not read off the pins; it comes from the mixes.
2. Hypothesis: K's red optics absorb a misspecification of the cyan red channel. C90K10 and the C tiles have a very dark red channel (cyan absorbs red), where K at 10 % is a small perturbation of a small number; the C90K10 thin tile stays 3.4 to 3.8 dE00 off in every variant, which is the signature of a missing mechanism (not noise). A test: refit with the red channel of the C-bearing rows dropped, or K frozen with C red free.
3. Hypothesis: the flat d valley and the K mut/alb pair trade off along the same direction (low-dose extinction against floor); A shows the same K red with d at 0.004, so d alone does not explain it.
4. Not tested: layer-boundary/sublayer effects of the 10 % K dose (the prior V diagnostics D1 to D3 did not decide), the 1D replacement of the tile windows (up to 8 % for Y over W), and the true Overture black spectrum.

Caveats unchanged: pixel statistics not saved (statRel assumed), wedge treated as linear raw, tile windows replaced by 1D stacks, V2 now fitting data.

## Hypothesis 2 test: K red against cyan red (runs 48667542730 D, 48667557340 E; same route, starts g1, prior, lhs0, lhs1, opt)

Opt-in code: `JointWindow.dropChannels` (default none, unit tests unchanged) and sim knobs `FREE_K=0`, `DROP_RED_CYAN=1`. Files `selected-D.json`, `selected-E.json`.

|                                                | real (K free, all data)   | D: K frozen at shipped                                | E: K free, red of cyan-containing rows dropped                           |
| ---------------------------------------------- | ------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------ |
| cost                                           | 1762.41                   | 1766.45 (+4.04, 2 x delta 8.1 for 6 fewer parameters) | 1206.14 (fewer data, not comparable)                                     |
| d                                              | 0.0229 +- 0.0074          | 0.0208 +- 0.0023                                      | 0.045 +- 0.013                                                           |
| K mut r/g/b                                    | 37.4/21.3/18.0            | frozen 21.3/24.5/17.0                                 | 17.1 +- 3.9 / 15.5 +- 3.0 / 13.5 +- 2.4                                  |
| K alb r/g/b                                    | 0.708/0.170/0.334         | frozen 0.271/0.277/0.303                              | 0.227 +- 0.227 / 0.282 +- 0.208 / 0.377 +- 0.169                         |
| C mut r/g/b                                    | 3.12 / 1.27 / 1.71        | 2.26 +- 0.07 / 1.26 / 1.44                            | 1.88 +- 1.32 / 1.41 / 1.76                                               |
| C alb r/g/b                                    | 0.764 / 0.874 / 0.985     | 0.467 +- 0.014 / 0.844 / 0.978                        | 0.460 +- 0.373 / 0.887 / 0.985                                           |
| thin over W, K10W90 / C90K10 / Y90K10 / C10W90 | 0.34 / 3.81 / 3.27 / 1.40 | 0.55 / 6.65 / 1.92 / 1.77                             | 0.32 / 3.09 / 5.06 / 10.71 (red of C rows unconstrained: not meaningful) |

D: freezing K at its shipped values costs only 4.0 cost units (about 1.5 sd for 6 parameters) but C's red optics then move a lot (alb 0.76 to 0.47, mut 3.1 to 2.3) and the C90K10 thin tile worsens (3.8 to 6.7). E: with the cyan red channel removed, K red alb falls to 0.23 +- 0.23 (near the frozen 0.27; 0.7 is 2 sd away) and K mut red to 17 (frozen 21). Caveats: only the restart from the earlier optimum reaches the best cost in both D and E (the other starts end 2 to 190 units higher: the cost surface is multimodal and the best is not confirmed by a second start); in E K red is poorly determined (sd 0.23) and C red is not identified.
**Verdict on hypothesis 2: supported (moderately).** K red and cyan red trade off: the red shift of K is carried by the cyan-bearing rows, and K frozen is nearly as good if cyan red moves instead. Not proved: it is equally consistent with a cyan red-channel misspecification and with K red being real but weakly constrained.
