# S4a sweep results (Dec 16 2026, development data, synthetic)

Pre-declaration and amendment: `s4a-td-continuity-prereg-2026-12-16.md`. Script: `app/sims/s4a_td_sweep.sim.ts` (one process per variant). Output lines as printed (dE00 of the 90 degree wall, entries solo, 50/50 and 25/75 with white, max over entries; 8 paired seeds 1-8, unpaired null from seeds 9-16):

```
mid fine 9.9-10.1: max adjacent jump 0.094 dE00; null noise p95 0.187 max 0.187; pass true
dark fine 9.9-10.1: max adjacent jump 0.000 dE00; null noise p95 0.000 max 0.000; pass true
mid coarse 7.5-13 (13 pts): max adjacent jump 1.451 dE00 (null p95 0.355, max 0.355); L* monotone violation per entry 0.000/0.000/0.000 vs null L* 0.141; pass true
mid mu at 7.5, 8, 10, 12.5, 13: 4.0302 3.9275 2.2425 1.1200 1.0769
dark coarse 7.5-13 (13 pts): max adjacent jump 0.001 dE00 (null p95 0.001, max 0.001); L* monotone violation per entry 0.001/0.001/0.001 vs null L* 0.001; pass true
dark mu at 7.5, 8, 10, 12.5, 13: 1.9613 1.9113 1.5644 1.1200 1.0769
L sweep TD 8: L* 23.97,24.42,25.32,26.21; mu 1.9369,1.9379,1.9401,1.9423; adjacent jumps 0.301,0.605,0.607 dE00 (the 24.5 to 25.5 step crosses the boundary; the greys also differ in colour); null 0.000,0.001,0.001,0.001
L sweep TD 10: L* 23.97,24.42,25.32,26.21; mu 1.5748,1.5753,1.5761,1.5770; adjacent jumps 0.301,0.605,0.607 dE00 (the 24.5 to 25.5 step crosses the boundary; the greys also differ in colour); null 0.001,0.001,0.000,0.002
L sweep TD 12.5: L* 23.97,24.42,25.32,26.21; mu 1.1200,1.1200,1.1200,1.1200; adjacent jumps 0.301,0.605,0.607 dE00 (the 24.5 to 25.5 step crosses the boundary; the greys also differ in colour); null 0.001,0.001,0.000,0.001
```

Reading. Fine sweep 9.9-10.1 (the old switch's place): largest adjacent jump 0.094 (mid) and 0.000 (dark) against a null p95 of 0.187 and 0.000: pass. Coarse sweep: the mid filament's adjacent jumps (0.18 to 1.45 dE00 per ln-TD step of 0.045) follow the per-step change of ln mu (0.02 to 0.15) with no outlier; they are the real gradient, larger than the null by design and not a discontinuity. The old hard switch is a step of -0.47 in ln mu at TD 10 for this filament (2.24 to 1.4), several times the largest per-step change here. L* monotone: pass for both filaments. The dark filament's colour barely depends on mu (all jumps and nulls <= 0.001). Dark-L boundary: at TD 8, 10, 12.5 mu is continuous across L* 25 (the floor 14/TD is below the prior there) and the 24.5 to 25.5 jump (0.605) equals its neighbours (0.301, 0.607), the spacing of the greys. Below TD about 7.9 the floor binds and the L* < 25 rule still jumps in mu; S4a leaves it unchanged (outside the interval), noted as open in `decisions.md`.
