# v2 interior: the enclosure interior against the mirror and the cavity (2026-12-11)

In-sample diagnostic on the fit data, never a score; no locked set touched, no site default changed. Question: does the physically derived enclosure interior (`lightmodel/v2/enclosure.ts`, `adEnclosure`, no free parameter) fix the loss that the cavity interior causes at the like-for-like level (A0, `../v2-like-for-like/`) and at the bridge's L4 level (`../v2-bridge/`)?

## What "cavity" and "enclosure" mean here

- Cavity (harness, `likeForLikeLib.ts` `wallGeom`): the print-1 nub as a hollow slab: viewed wall of depth D, free gap `8 - 2 D` mm, far wall of the same recipe and depth D, then escape; solved 2D by the cell solver (exact for the laminate wall). No sides, no infill.
- Enclosure: the viewed wall (depth D) over a Lambert terminal whose reflectance is the net-radiation solution of a closed box under it (aperture, far wall, four side faces, view factors), with 5 % infill as a random-sheet medium. 1D, adding-doubling only (an enclosure backing has no Monte Carlo or cell route).
- Plug-in (no redesign, `ENC` in `likeForLikeLib.ts`): height = the cavity's gap `8 - 2 D` (nub 8 mm deep), square footprint 10.5 mm (nub pitch 11.2 mm less the gap, `calibration-print-design.md`; the nub height is not recorded, so a cube-like footprint, an assumption), infill 5 % of 0.42 mm lines (default colour process), wall depth and far-wall depth D (3 loops = 1.2 mm; the one-loop items are over a solid core, where the interior does not enter), all four side faces take the wall optics (shell faces too; one wall type in the model). One small code change: optional `bottomFace` on the enclosure backing (types.ts, ad.ts) so the far face is optically a wall seen edge-on (laminate homogenised) instead of a top shell; default unchanged. Extra windows of E4 (V1, V2, wedge 2/3, IMG_2768) keep their own geometry exactly as in L5; only the print-1 walls and the albedo inversion take the interior.
- Mixed walls through adding-doubling use the homogenised laminate (note "laminate perpendicular to the face homogenised"), not the exact laminate of the Monte Carlo and cell routes. Control M0ad = A0 with the mirror rows sent through adding-doubling the same way.

## Result (table.md; in-sample dE00 median / p90 of 24 mixes, 8 singles, 60 wedge tiles; hi-fi rescore of Monte Carlo rows at 200k photons)

| fit                                     | mixes                      | singles                    | wedge                      | obj76        | cost       | ri / rback                           |
| --------------------------------------- | -------------------------- | -------------------------- | -------------------------- | ------------ | ---------- | ------------------------------------ |
| A0 (mirror)                             | 2.49 / 6.16                | 3.58 / 5.61                | 3.23 / 7.81                | 11.31        | -          | 0.6 / 0.959                          |
| M0ad (A0, mirror via AD)                | 2.63 / 6.37                | 2.58 / 5.85                | 3.16 / 8.73                | 11.38        | -          | 0.6 / 0.959                          |
| A1 / A2 (cavity, ri 0.6 / free)         | 2.70 / 5.45, 2.19 / 5.34   | 3.49, 3.63                 | 4.01, 4.39                 | 13.35, 12.89 | -          | 0.6, 0.757                           |
| E0 (enclosure, ri 0.6)                  | 2.49 / 6.51                | 3.90 / 6.52                | 3.93 / 10.87               | 14.20        | -          | 0.6                                  |
| E0r (ri start 0.6 / 0.75)               | 2.45 / 5.81, 2.39 / 5.62   | 4.55 / 4.94, 4.38 / 5.46   | 3.81 / 10.76, 3.69 / 10.84 | 13.80, 13.69 | -          | 0.715, 0.750                         |
| C0r (cavity, ri start 0.6 / 0.75)       | 2.26 / 6.14, 2.27 / 5.22   | 3.69 / 5.94, 3.92 / 6.48   | 4.03 / 9.48, 4.00 / 9.74   | 13.20, 12.90 | -          | 0.682, 0.757                         |
| L4 (bridge, mirror)                     | 2.94 / 9.41                | 4.20 / 11.85               | 3.22 / 6.62                | -            | 1821       | 0.6 / 0.967                          |
| M4r (L4, ri start 0.6 / 0.75)           | 2.94 / 9.41, 3.01 / 9.46   | 4.20 / 11.85, 4.82 / 12.47 | 3.22 / 6.62, 2.97 / 6.71   | -            | 1821, 1833 | 0.6 (not moved), 0.75 / 0.967, 0.980 |
| L5 (bridge, cavity, ri stuck 0.6)       | 4.25 / 8.37                | 4.28 / 8.89                | 4.08 / 9.15                | -            | 1813       | 0.6 / 0.935                          |
| E4 (L4, enclosure, ri start 0.6 / 0.75) | 3.51 / 10.85, 3.52 / 10.61 | 5.12 / 9.32, 4.98 / 9.40   | 3.85 / 10.26, 3.82 / 10.13 | -            | 1838, 1815 | 0.6 (not moved), 0.75                |

Per-item dE00 of the four worst cavity items (A0 / L4 / L5 / E0r(0.75) / C0r(0.75) / E4(0.75) / M4r(0.6)): C over white core 2.9 / 2.8 / 7.0 / 3.6 / 4.4 / 5.8 / 2.8; Y+W 50/50 2.5 / 2.4 / 6.4 / 5.5 / 4.6 / 6.9 / 2.4; K+W 5%K 1.6 / 1.5 / 5.3 / 3.1 / 1.9 / 3.7 / 1.7; M over white core 2.0 / 1.4 / 4.5 / 4.1 / 3.5 / 4.9 / 1.7. All 32 items in `table.md`.

## Findings

- Like-for-like: the enclosure keeps the mixes median (E0 2.49, E0r 2.39 to 2.45, as A0 2.49 and the cavity 2.2 to 2.7) but is worse than the cavity on the shared objective (obj76 13.7 to 14.2 vs 12.9 to 13.4; the mirror 11.3) and on the wedge tail (p90 10.8 vs 9.5 to 9.7 vs 7.8). The stop condition "E0 worse than the cavity" is met on obj76; C0r was run as asked (converged-ri cavity control: ri 0.68 to 0.76, the same as A2, so the bridge's unmoved ri in L5 was a search artefact that costs about 0.4 obj76, not the cause). Mirror via adding-doubling (M0ad) equals A0 within 0.15 on the mixes: the homogenised laminate is not what separates E0 from A0.
- Why the enclosure is worse: it is darker than the cavity or the mirror (pure W wall at the v1 optics 0.767, cavity 0.809, mirror 0.846 vs the 0.85 target), so the albedo inversion of the pure 1.2 mm walls hits its upper bound (0.999999 for 5 to 6 of the 12 colour-channel albedos of C, M, Y, W; cavity 4, mirror 0) and mut for Y blue and W run to 20 to 29 (E4: Y blue 28.9, W blue 20.6). The interior supplies too little light for the pure walls and the fit compensates in the optics. The enclosure has no parameter to relax this; adding one is outside the brief.
- Bridge level: E4 puts the mixes median at 3.5 (L4 2.94, L5 4.25), p90 10.6 to 10.9 (L4 9.4, L5 8.4), singles 5.0 (4.2, 4.3), wedge 3.8 (3.2, 4.1). The four worst cavity items improve only in part (C over white core 7.0 to 5.8, K+W 5%K 5.3 to 3.7, M over white core 4.5 to 4.9, Y+W 50/50 6.4 to 6.9). Joint costs 1815 to 1838 (L4 1821, L5 1813): the joint cost still cannot tell the interiors apart (a 1 percent spread). ri did not move from 0.6 in the ri-start-0.6 fits of E4 and M4r (coordinate search, one factor step at a time); with the 0.75 start E4 is at 0.75 with a lower cost (1815 vs 1838), M4r is worse at 0.75 (1833 vs 1821, so the mirror prefers 0.6).
- Absolute error of E4 (start 0.75, vs identity-normalised readings): walls 3.7, wedge1 3.8, V1 5.2, V2 4.4, wedge 2/3 4.7, IMG_2768 3.8.

## Verdict

No: the first-principles enclosure interior does not match the fitted mirror. At the like-for-like level it keeps the mixes median but is worse than the cavity on the shared objective; at L4 it recovers about half of the cavity's loss on the mixes median (3.5 vs 4.25, mirror 2.94) with a worse tail than either, because it is too dark and the albedo inversion saturates.

## Caveats

Single fit per ri start (coordinate search, spread of starts about 0.2 on the mixes median per the bridge README, 0.1 to 0.7 in obj76), so differences below 0.3 on the mixes median are noise; the nub footprint (10.5 mm square) is an assumption of the plug-in and was not varied; side faces use the wall optics; mixed walls in the enclosure rows use the homogenised laminate; the extra windows of E4 are not on the enclosure.

## Files

`app/sims/interior.sim.ts` (levels E0, E0r, C0r, M0ad, E4, M4r; env `LEVEL`, `RI_STARTS`), `app/sims/likeForLikeLib.ts` (`ENC`, `FORCE_AD`, third interior), `results/*.json`, `scripts/merge.py`, `table.md`. Run 48723723363 (branch `sim-interior`, 6 jobs: fit times E0 2 min, E0r 4+4, M0ad 2, E4 10+11, C0r 23+26, M4r 57+83 min; about 3.7 h of Actions in total). Branch commit ed0079a.
