# P3C calibration plate v3 (draft, wide pins, topGeom fix): pre-registered flat-top predictions

- **Written before any photo of this print exists. Locked test set: nothing may be tuned or edited after the first photo is seen.**
- **Base commit:** `ca7e0e90540ba53de432dbb7568125dafd2db2fa` (the topGeom fix is in the working tree of the commit that adds this file). Date 2026-12-03. Generator `data/measurements/calv3_predict_topgeom.ts`.
- **What changed:** the flat-top observation (`topGeom`, app/src/lib/calibration/v3/observations.ts) assumed a 10 mm cavity from the K base up; the printed column is a 6 mm cavity (z 6 to 12) under the 1 mm top shell, over the 1 mm floor and the K|W cores (project/research/lateral-leakage.md). Everything else (face, roof, skin, wedge, references) is unchanged from `P3C calibration plate v3 (draft) - predictions (wide pins)`, whose numbers come from the v1 kernel and do not use topGeom; they stay valid as written. **This file gives the v2-kernel flat-top prediction (the one the plate fit scores) with the fix, next to the same prediction with the old 10 mm cavity.**
- **Model:** shipped model_cone.json as v2 (cavity interior, black patch), 20000 photons per channel, seed 7. Normalisation: lin / lin(W pin top, solid W 12 mm) x 0.85. The cavity gap itself has no effect in the laterally infinite 1D kernel (gap-only shift max 0 ΔE00); what the old geometry got wrong is what lies below the floor, so the prediction below uses the printed column: 4 mm K or W core, K base, paper, the mean of the two in linear light (the window straddles both halves equally). The app's single-column topGeom cannot express that; the box-geometry kernel of the lateral-leakage plan can.
- **Shift old vs new:** median ΔE00 0.07, min 0, max 4.26.

| Observation | flat top, printed column, Lab D65, hex | old (10 mm cavity, K base only) | ΔE00 |
| ----------- | -------------------------------------- | ------------------------------- | ---- |
| T:top:0     | 57.71 -1.93 -42.3 #408FD4              | 56.73 -4.99 -37.41 #408EC9      | 1.73 |
| T:top:1     | 20.01 1.09 -9.53 #2A303E               | 20.01 1.09 -9.53 #2A303E        | 0    |
| T:top:2     | 16.68 0.03 -1.79 #28292C               | 16.68 0.03 -1.79 #28292C        | 0    |
| T:top:3     | 47.17 51.25 -7.7 #B8477E               | 45.85 48.68 -9.69 #B0477E       | 1.84 |
| T:top:4     | 19.45 4.65 -7.31 #312D3A               | 19.45 4.65 -7.31 #312D3A        | 0    |
| T:top:5     | 16.69 0.06 -1.72 #28292C               | 16.69 0.06 -1.72 #28292C        | 0    |
| T:top:6     | 79.4 -4.72 63.57 #DEC447               | 76.11 -9.92 59.62 #CABE47       | 4.26 |
| T:top:7     | 21.75 -0.77 -0.44 #333435              | 21.75 -0.77 -0.44 #333435       | 0    |
| T:top:8     | 16.69 0.04 -1.68 #28292C               | 16.69 0.04 -1.68 #28292C        | 0    |
| T:top:9     | 65.23 0.98 -13.55 #939FB6              | 65.23 0.98 -13.55 #939FB6       | 0    |
| T:top:10    | 55.23 0.98 -14.19 #79859D              | 55.23 0.98 -14.19 #79859D       | 0    |
| T:top:11    | 48.11 0.8 -14 #66738A                  | 48.11 0.8 -14 #66738A           | 0    |
| T:top:12    | 70.18 23.71 4.89 #D89CA4               | 69.76 22.24 4.23 #D49CA4        | 0.91 |
| T:top:13    | 78.82 -23.35 20.67 #A4CE9C             | 78.6 -22.97 20.36 #A4CE9C       | 0.26 |
| T:top:14    | 86.44 11.25 -6.91 #E8D2E6              | 86.11 10.07 -7.28 #E5D2E5       | 1.13 |
| T:top:15    | 50.32 -3.02 28.02 #837848              | 50.25 -3.21 27.93 #827848       | 0.18 |
| T:top:16    | 42.43 17.24 14.63 #87594D              | 42.33 16.9 14.47 #86594D        | 0.23 |
| T:top:17    | 39.78 31.66 -25.51 #7C4B88             | 39.69 31.41 -25.45 #7C4B87      | 0.13 |

---

Note (Dec 3, added before any photo of the corrected print): the earlier 3MF of this print had flush_into_infill = 1 and 5% sparse infill in the cores, pins and blocks (hollow, filled with purge). The corrected 3MF has per-part 100% infill and flush_into_infill/objects/support = 0, so it matches the solid-core geometry these predictions assume. The predictions were not regenerated.
