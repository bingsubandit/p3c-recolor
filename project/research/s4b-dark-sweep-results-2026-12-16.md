# S4b sweep results (Dec 16 2026, development data, synthetic)

Pre-declaration: `s4b-dark-l-continuity-prereg-2026-12-16.md`. Script: `app/sims/s4b_dark_sweep.sim.ts` (one process per TD, run locally in parallel, about 13 minutes each, slightly over the 10 minute target). Output as printed (dE00 of the 90 degree wall, max over entries solo, 50/50, 25/75 with white; 8 paired seeds 1-8, unpaired null from seeds 9-16 at every second point). No setting of the pre-declaration was changed.

```
TD 0.3: 26 greys, L* 19.40..30.59
L* 19.4,19.9,20.3,20.8,21.2,21.7,22.2,22.6,23.1,23.5,24.0,24.4,24.9,25.3,25.8,26.2,26.7,27.1,27.5,28.0,28.4,28.9,29.3,29.7,30.2,30.6
mu 46.667,46.667,43.892,40.268,36.955,33.925,31.153,28.615,26.293,24.166,22.218,20.432,18.796,17.295,15.919,14.656,13.497,12.433,11.457,10.560,9.735,8.978,8.281,7.641,7.265,7.270
jumps 0.297,0.298,0.296,0.299,0.298,0.298,0.299,0.301,0.299,0.301,0.301,0.301,0.303,0.302,0.304,0.304,0.305,0.305,0.306,0.307,0.308,0.307,0.308,0.310,0.311
classes out,in,in,in,in,in,in,in,in,in,in,in,straddle,in,in,in,in,in,in,in,in,in,in,in,out
max jump: inside 0.310, straddling 25 0.303, outside (control) 0.311 dE00; null p95 0.003 max 0.003; pass true
entry L* monotone violation 0.000/0.000/0.000 vs null L* 0.002
TD 2.15: 26 greys, L* 19.40..30.59
L* 19.4,19.9,20.3,20.8,21.2,21.7,22.2,22.6,23.1,23.5,24.0,24.4,24.9,25.3,25.8,26.2,26.7,27.1,27.5,28.0,28.4,28.9,29.3,29.7,30.2,30.6
mu 6.512,6.512,6.366,6.167,5.975,5.790,5.611,5.439,5.272,5.112,4.957,4.807,4.663,4.523,4.389,4.259,4.133,4.011,3.894,3.781,3.671,3.566,3.463,3.364,3.304,3.307
jumps 0.297,0.297,0.298,0.298,0.298,0.298,0.300,0.300,0.299,0.302,0.301,0.301,0.303,0.303,0.303,0.304,0.305,0.305,0.306,0.307,0.308,0.307,0.309,0.310,0.310
classes out,in,in,in,in,in,in,in,in,in,in,in,straddle,in,in,in,in,in,in,in,in,in,in,in,out
max jump: inside 0.310, straddling 25 0.303, outside (control) 0.310 dE00; null p95 0.002 max 0.002; pass true
entry L* monotone violation 0.000/0.000/0.000 vs null L* 0.002
```

Reading. The pass condition declared (the pair straddling L* 25 is not larger than the largest pair wholly outside the interval) holds at both TDs: 0.303 against 0.311 (TD 0.3) and 0.303 against 0.310 (TD 2.15), with a null p95 of 0.003 and 0.002. Every adjacent jump (0.296 to 0.311) is the spacing of the 8-bit greys themselves: the jumps are the same inside and outside the interval, rising slowly with L*, so the filaments' colour, which for a dark filament hardly depends on mu (as in S4a), shows no step. Weaker than it sounds: the sweep cannot show that mu matters for the entries, only that the transition adds no jump above the spacing and the noise. The mu column shows the step the old rule had (at TD 0.3: 46.7 below L* 25, 7.3 above) replaced by a smooth ramp from 46.7 at L* 20 to 7.3 at L* 30; its last two values (7.265, 7.270) rise with the prior's own dependence on t_max. Entry L* is monotone in the filament L* (violation 0.000 against a null L* of 0.002).

Benchmark (`benchmark:latest`, development data that chooses nothing; the card's dark cells use no filament with L* inside 20 to 30): the estimate arm is unchanged, all 16 cells median 9.23, p90 18.59, dark cells median 16.50; predictions files unchanged. The prediction configuration hash changes (54243395... to df3ca58d...) because of the new constant and form string.
