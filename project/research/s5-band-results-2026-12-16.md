# S5 results: 20-seed check of the coverage decision (Dec 16 2026)

Run as declared in `s5-band-prereg-2026-12-16.md`: Actions run 49784045992 on branch `s5-band` at cde88f9, 10 jobs plus merge, all success. Seeds 7001 + 1009 k, k = 0..19; stage 'accepted', all cells accepted, MAX_GROWTH 1. Merged JSON: `s5-band/s5band_result.json`. Synthetic, nothing scored on measurements.

- Pass rule met: 0 flips (no parameter with both fit and keep) on CMYKW and on EIGHT.
- CMYKW: fit/borderline mixtures in 13 of 15 parameters, keep/borderline 0, 3 distinct calibrated sets, 70 s per seed. Black is borderline in all channels (fit 0, 1, 0 of 20). The others are fit in 8 to 14 of 20 seed sets and borderline otherwise.
- EIGHT: 4 fit/borderline and 3 keep/borderline mixtures, 2 distinct calibrated sets, 60 s per seed. Stable fits: Red R, Orange R and G, Yellow R and G, Green G, Blue B, Violet R and B, Snow White all channels. Stable keeps: Orange B, Green R, Blue R, Jet Black R.
- Reading: no flip, so the band does its job, but on the standard CMYKW card the decision is borderline in 30 to 70% of seed sets for most channels, so a fully calibrated filament is not stable there (calibrated set varies over 3 values). That is the price of eps = 0.01 with t about 5.8 and one growth doubling; a second doubling decides more at 4 to 12 times the cost. This is an open decision for the lead, not tuned here.
- Open: closure under the band (fragile, see prereg), per-pair free in the dialog and fit, x16 geometry pairs, S6.
