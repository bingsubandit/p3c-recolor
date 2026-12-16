# S1 results: estimate Monte Carlo precision and the kernel discrepancy (Dec 16 2026)

Pre-declaration: `s1-estimate-mc-prereg-2026-12-16.md` (tolerance 1.1, committed at aa30095 before the run). Synthetic fixtures only; no measurement was read. Run: GitHub Actions 49726275117 (`sims/s1_estimate_mc.sim.ts`, 16 jobs, from main at 998772a). Tables below are `sims/s1_analyze.ts` over the 16 JSON files.

Reading: the "3.5-5.9 dE00 median at 4000 photons" of `photonBudget.ts` is an sd (rms dE00 over seeds), not an error against a reference. Measured here, v1 at 4000 photons: median entry sd per fixture 1.8 to 5.0 (cmykw 3.71, dark 4.78, hightd 4.97). The bias against the 200k reference is small on both kernels (the noise is mostly variance).

Findings:

- Kernel discrepancy at converged photons: pooled median 0.15, p90 0.29, max 0.73, per-fixture medians 0.09 to 0.23. Against the declared tolerance 1.1: within, a precision change (N) under L2. The solo walls agree (they are inverted to the same target), the albedos differ by 0.0004 to 0.0014 (median absolute).
- The engine at 2000 photons has lower sd (1.23) than v1 at 6000 (2.43). Planned to 1.1 the pooled median sd is 0.94 (per fixture 0.76 to 1.08); solo inversion bias 0.17 median, 0.35 max.
- Cost: the planned engine 90 degree column costs about 77 cpu-s for the 1905 CMYKW recipes (v1 at 4000 photons: about 107). The 3 v1 slope columns cost about 222 cpu-s at 4000 photons and 114 at 2000, and dominate the table.

Cold bake time of the built-in CMYKW table (`sims/s1_bake_time.sim.ts`, branch `s1-switch`, GitHub runners, chunks of 24 dealt round robin over WORKERS processes that run the browser worker's job; `taskset -c 0,1` for 2 cores). The inversion is serial (main thread in the browser).

| cores | workers                 | optics inversion (s) | bake (s) | total (s) | table sha256 (first 12) |
| ----- | ----------------------- | -------------------- | -------- | --------- | ----------------------- |
| 2     | 1 (the app's hw-1 rule) | 2.5                  | 332      | 335       | acad679126eb            |
| 2     | 2                       | 1.9                  | 178      | 180       | acad679126eb            |
| 4     | 3 (the app's hw-1 rule) | 2.9                  | 172      | 175       | acad679126eb            |
| 4     | 4                       | 2.5                  | 120      | 123       | acad679126eb            |

The table is byte-identical for 1, 2, 3 and 4 workers (acceptance (a) in the process-parallel path; `estimateWorkers.test.ts` covers 1, 3, 7). The static round robin is less balanced than the browser's dynamic queue (3 workers took 172 s, not 112 s). The repo's stated wall target is `DEFAULT_PHOTONS_RULE.targetWallSeconds` = 90 s; with the slope columns at a fixed 4000 photons it is exceeded on 2 cores. The old rule reached its 2000 photon floor on 1 and 2 workers, about 190 cpu-s.

Entries pooled over fixtures: sd = per-entry rms dE00 about the seed mean (8 seeds); bias raw = dE00(seed mean, reference), corrected = sqrt(max(0, raw^2 - sd^2/8 - sdref^2/3)).

| kernel | photons | median sd | p90 sd | median bias raw | median bias corr | p90 bias corr | median solo inv bias | max solo inv bias |
| ------ | ------- | --------- | ------ | --------------- | ---------------- | ------------- | -------------------- | ----------------- |
| v1     | 2000    | 4.03      | 8.73   | 0.84            | 0.00             | 0.64          | 1.02                 | 2.53              |
| v1     | 3000    | 3.22      | 7.49   | 0.68            | 0.00             | 0.52          | 0.56                 | 2.27              |
| v1     | 4000    | 2.83      | 6.46   | 0.63            | 0.00             | 0.41          | 0.62                 | 1.98              |
| v1     | 6000    | 2.43      | 5.34   | 0.62            | 0.00             | 0.68          | 0.67                 | 1.51              |
| engine | 2000    | 1.23      | 2.48   | 0.25            | 0.00             | 0.21          | 0.19                 | 0.36              |
| engine | 3000    | 1.00      | 2.27   | 0.19            | 0.00             | 0.19          | 0.16                 | 0.39              |
| engine | 4000    | 0.85      | 1.81   | 0.18            | 0.00             | 0.22          | 0.19                 | 0.36              |
| engine | 6000    | 0.68      | 1.39   | 0.16            | 0.00             | 0.16          | 0.19                 | 0.33              |
| engine | planned | 0.94      | 1.44   | 0.23            | 0.00             | 0.26          | 0.17                 | 0.35              |

Median entry sd per fixture:

| config          | cmykw | dark | eight | hightd | prusa1 | prusa2 | prusa3 | prusa4 |
| --------------- | ----- | ---- | ----- | ------ | ------ | ------ | ------ | ------ |
| v1/N2000        | 6.15  | 6.98 | 3.29  | 6.79   | 2.80   | 3.65   | 2.59   | 2.75   |
| v1/N3000        | 4.22  | 6.59 | 2.81  | 5.46   | 2.12   | 3.14   | 1.99   | 1.97   |
| v1/N4000        | 3.71  | 4.78 | 2.62  | 4.97   | 2.08   | 2.60   | 1.80   | 2.00   |
| v1/N6000        | 3.15  | 3.89 | 2.29  | 3.81   | 1.56   | 2.38   | 1.69   | 1.65   |
| engine/N2000    | 1.62  | 1.81 | 0.93  | 1.57   | 0.81   | 1.17   | 0.82   | 0.90   |
| engine/N3000    | 1.39  | 1.96 | 0.86  | 1.30   | 0.77   | 0.98   | 0.70   | 0.59   |
| engine/N4000    | 1.00  | 1.43 | 0.75  | 1.11   | 0.68   | 0.88   | 0.53   | 0.51   |
| engine/N6000    | 0.78  | 1.14 | 0.58  | 0.91   | 0.53   | 0.77   | 0.46   | 0.52   |
| engine/Nplanned | 1.02  | 1.05 | 0.95  | 1.08   | 0.94   | 0.88   | 0.76   | 0.80   |

## Kernel discrepancy at converged photons (whole pipeline, each kernel its own inversion)

Tolerance (declared): pooled median and every fixture median at most 1.1.

| fixture | entries | median D | p90 D | max D | median D corrected | median solo D | median albedo diff (abs) |
| ------- | ------- | -------- | ----- | ----- | ------------------ | ------------- | ------------------------ |
| cmykw   | 45      | 0.23     | 0.37  | 0.53  | 0.00               | 0.01          | 0.0005                   |
| dark    | 45      | 0.15     | 0.26  | 0.34  | 0.00               | 0.00          | 0.0014                   |
| eight   | 48      | 0.14     | 0.29  | 0.51  | 0.00               | 0.00          | 0.0004                   |
| hightd  | 45      | 0.21     | 0.39  | 0.73  | 0.00               | 0.16          | 0.0000                   |
| prusa1  | 37      | 0.13     | 0.22  | 0.27  | 0.00               | 0.00          | 0.0004                   |
| prusa2  | 49      | 0.11     | 0.34  | 0.41  | 0.00               | 0.01          | 0.0010                   |
| prusa3  | 32      | 0.09     | 0.18  | 0.22  | 0.00               | 0.00          | 0.0009                   |
| prusa4  | 27      | 0.09     | 0.17  | 0.24  | 0.00               | 0.01          | 0.0006                   |
| pooled  | 328     | 0.15     | 0.29  | 0.73  | 0.00               |               |                          |

VERDICT: within the declared tolerance -> precision change (N).

## Time (single thread, s per pipeline run: inversion + entries of the sample)

| config          | cmykw | dark | eight | hightd | prusa1 | prusa2 | prusa3 | prusa4 |
| --------------- | ----- | ---- | ----- | ------ | ------ | ------ | ------ | ------ |
| v1/N2000        | 3.2   | 1.3  | 7.3   | 5.6    | 3.7    | 7.3    | 4.0    | 2.6    |
| v1/N3000        | 4.7   | 1.9  | 11.0  | 8.4    | 5.5    | 10.9   | 5.9    | 3.8    |
| v1/N4000        | 6.3   | 2.6  | 14.6  | 11.1   | 7.3    | 14.3   | 7.9    | 5.1    |
| v1/N6000        | 9.4   | 3.9  | 21.9  | 16.7   | 11.0   | 21.6   | 11.8   | 7.7    |
| engine/N2000    | 3.4   | 1.6  | 4.1   | 5.8    | 2.8    | 4.0    | 2.2    | 2.1    |
| engine/N3000    | 5.1   | 2.4  | 6.1   | 8.7    | 4.2    | 6.0    | 3.3    | 3.1    |
| engine/N4000    | 6.8   | 3.2  | 8.1   | 11.6   | 5.7    | 8.0    | 4.3    | 4.1    |
| engine/N6000    | 10.2  | 4.7  | 12.1  | 17.4   | 8.4    | 12.0   | 6.4    | 6.2    |
| engine/Nplanned | 5.5   | 4.9  | 5.1   | 14.9   | 4.1    | 8.1    | 3.0    | 2.6    |

## Open items

- Stage 3: planned slope photons. Cost split (cpu-s, full CMYKW table): engine 90 degrees planned about 77, v1 slopes about 222 at 4000 photons and 114 at 2000.
- S5 (coverage step 6): root-MSE of `duDtheta`, Fieller downstream, and the x16 bias pairs (filament 1 channel 0, filament 3 channel 1).

## Calibration of the pure-wall rule (50 seeds, none the test's, x1 photons; nominal two-sided 0.0027)

| case                            | pairs x seeds | old rule (normal 3 se, delta se) rejects | new rule (Fieller, t7) rejects |
| ------------------------------- | ------------- | ---------------------------------------- | ------------------------------ |
| default (excluding f1c0, f3c1)  | 650           | 14 (2.15%)                               | 1 (0.15%)                      |
| default, f1c0 and f3c1 only     | 100           | 2                                        | 0                              |
| alb0.99 (excluding f1c0, f3c1)  | 150           | 2 (1.33%)                                | 0 (0.00%)                      |
| alb0.995 (excluding f1c0, f3c1) | 150           | 1 (0.67%)                                | 0 (0.00%)                      |
| alb0.998 (excluding f1c0, f3c1) | 150           | 1 (0.67%)                                | 0 (0.00%)                      |

High albedo pooled: 450 pair-seeds, new rule 0 rejections (limit set at 5x nominal = 1.35%); the old rule rejected 4 (0.89%). Default case: new rule 0.15% against nominal 0.27%, old rule 2.15% (8 times nominal). The engine fixture's filament 0 channel 2 at the test's seed passes the new rule.

### Re-run of the calibration with the full Fieller set (review fix, Actions run 49746094670, commit 7225d28)

The first calibration (above) treated an unbounded Fieller set as a pass (`null`). The review found that when A < 0 and D > 0 the set is two rays with a finite excluded gap, so a value in the gap must fail. `fiellerRatio` now returns the whole set (interval, two rays, half line, whole line, empty) and `fiellerContains` tests membership. Same sim, same 50 seeds (11 + 1000 (k + 1), none the test's), x1 photons, nominal 0.0027, run on GitHub Actions from main. Artifact with provenance: `project/research/s1-fieller-calibration-data/s1_fieller_run49746094670.json`. Development data, it chooses nothing.

| case                            | pairs x seeds | old rule rejects | new rule (Fieller set, t7) rejects |
| ------------------------------- | ------------- | ---------------- | ---------------------------------- |
| default (excluding f1c0, f3c1)  | 650           | 14 (2.15%)       | 1 (0.15%)                          |
| default, f1c0 and f3c1 only     | 100           | 2                | 0                                  |
| alb0.99 (excluding f1c0, f3c1)  | 150           | 2 (1.33%)        | 0 (0.00%)                          |
| alb0.995 (excluding f1c0, f3c1) | 150           | 1 (0.67%)        | 0 (0.00%)                          |
| alb0.998 (excluding f1c0, f3c1) | 150           | 1 (0.67%)        | 0 (0.00%)                          |

Sets that were not a bounded interval: 0 of 1200 pair-seeds (rays 0, whole line 0), so the rejection counts equal those of the first calibration and the rule change does not move them. The rule is unchanged in the cases the data produce; the fix matters where the denominator is not significant (unit tests cover the three set shapes).
