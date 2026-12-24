# Lateral light leakage on plate v3 (3D Monte Carlo study)

Dec 3, 2026. Scripts and result text: `lateral-leakage-scripts/`.

**Status (Dec 4, 2026):** the bleed coupon A result is in: the pre-registered test is INCONCLUSIVE (controls failed in every photo), and the exploratory analysis only weakly supports the box kernel on thin white pins (`data/measurements/README.md`, "Lateral-bleed coupon A"; `project/handoff-2026-12-04.md` section 8). Maia moved the box-geometry kernel to the BACKLOG as an optimisation. The study below is unchanged.

## Conclusion

Neighbour light transport is not negligible on plate v3, so the 1D, laterally infinite kernel must model it. W pins are the worst. 3 mm is not enough: 5-7 ΔE00 off next to C, M and K mixes, and about 12 mm would be needed. Vertical coupling (base below, tower above) is as large as the lateral part and does not shrink with width. The recommendation is patch-specific box geometry in the kernel, not a width rule or an edge correction.

## Method

A 3D MC on box geometry with the kernel physics: isotropic, Ri 0.6, a 19.47 deg entry cone, all escapes except the back face, paper r 0.9. It reproduces `tools/kernel_ref.py` at g=0: skin/K 0.2397 vs 0.2399, skin/W 0.3608 vs 0.3605. The row is periodic with the real v3 geometry, including 3-loop towers with cavities and the 0.2 mm roof staircase. Each patch is compared with the same physics on the infinite depth stack. Seed noise is about 0.1-0.2 ΔE00 for units and W pins, and up to about 1 for dark K windows.

## Results, normal set (model_cone.json), raw ΔE00 and main per-channel relative error

- W pins: 1.1 mm with 0.15 inset 10-17 (red -37 to -48% beside C or K mixes, green -32 to -40% beside M); 2.5 mm 5.8-7.5; 3.0 mm with 0.5 inset 5.2-7.3, or 2-3 beside Y; 5 mm 3.8-4.4.
- Opaque K pins are at or below the ≈1 noise floor at every width.
- Units:
  - skinK ≤ 0.5;
  - skinW 2.5-3.5 (red -16% for M and Y), about half of it from the K base 1 mm below (2.6 -> 1.3 with a W base);
  - wall 0.5-1.7, coupled to the cores and independent of width;
  - top 0.2-0.9.
- Separate defect: `topGeom` (`app/src/lib/calibration/v3/observations.ts`) assumed a 10 mm cavity, while the real column is a 6 mm cavity over the K|W cores. That alone costs 1.5-3.4. (Fixed in part, see "topGeom" below.)
- Unit readings after pin normalisation: 2.6-10 with 1.1 mm pins, 0.4-3.6 with 3 mm, 1-2.4 with 5 mm.
- Wedge: ≤ 1 for the 0.2-0.8 mm tiles, 1.3-1.8 at 1.6 mm.

## Results, clear sets

- TK: black pins 4-15 at 3 mm, up to 24 at 1.1 mm (pinKMid +30 to +200%); skinK 1.3-2.8.
- TT: skinK 4-7, skinW 3.5-3.9, top 1.5-2.6.
- Wedge with clear black: 1.6 mm tiles 4.4-4.7 raw, 6 after normalisation.

## Dimensions

- W pins below 0.5 need about 12 mm with a 2 mm inset, and only at mid height; the low and top windows level off at 1.6-2.2 whatever the width.
- K pins are fine at 1.1 mm.
- Widening the seam inset from 1 to 3 mm only takes skinW 2.6 -> 1.9.
- Clear sets: no practical width works, so they must be modelled.

## Model recommendation

A kernel mode with per-patch box (rectilinear) geometry: actual pin, neighbour, base and tower boxes plus the staircase.

- Rejected: a diffusion edge correction (invalid for 0.42 mm skins, clear materials with mfp 2.3 mm, and Fresnel cavities), and a 2.5D finite-width mode (misses the vertical coupling).
- Cost: per photon about equal to the slabs in numba, estimated 1.5-2x in JS. Predictions go from about 160 to about 230 (pins become neighbour-specific). The browser fit goes from about 2 min to about 4-5 min on 4 workers. Score-function gradients carry over.

## References

Under the current 1D model, the bare W unit is the far better reference (top 0.25, wall 0.44, against 5-7 for a 3 mm pin). With the 3D kernel, either works.

## Plan

1. Box-geometry kernel mode, tested against `mc3d.py`.
2. The observation builder emits per-patch geometry and `topGeom` is fixed.
3. A fit-time benchmark.
4. Rerun `plate_ident` on GitHub at 64k photons or more.
5. A fresh validation coupon (W pins 1.1/3/6/12 mm between C units, plus a TK strip) with pre-registered predictions.
6. Score the locked sets once at the end.

## Not checked

Roof patches, sub-layered (vs homogenised) mixes, psi ≠ 0, glare and blur, and neighbours with recipes different from the unit's own.

## topGeom (what was changed)

`topGeom` now uses the printed cavity: `gap = zTop - zW1 - 2 x 1.0 mm shell = 13 - 5 - 2 = 6 mm` (was `zTop - BASE_Z - 2 x shell = 10`), tied to `GEOM` in `plate.ts` by a test in `observations.test.ts`. `mesh.ts` builds the cores z 1-5, the face z 5-9 and the roof to z 13, the same constants; no other branch changes these heights (the `ws*` branches predate the 13 mm tower).

Finding while fixing it: in the laterally infinite 1D kernel the gap length has no effect (max shift 0.00 ΔE00 over the 18 units). What the old column got wrong is what lies below the floor: it had the K base only, where the print has a 4 mm core, half K and half W under the 6.5 mm wide window. A single 1D backing cannot hold two side-by-side columns, so the app's `topGeom` still ends in the K base; the box-geometry kernel (plan step 1) removes the limit. The regenerated flat-top predictions use the mean of the K-core and W-core columns in linear light: `project/calibration/P3C calibration plate v3 (draft) - predictions (wide pins, topGeom fix).md`. Median shift old vs new 0.07 ΔE00, max 4.26 (Y); dark mixes do not move.

## How to rerun

All scripts are Python 3 with numpy (numba is used by `mc3d.py` if present). They find the repo root from their own location (`Path(__file__).resolve().parents[3]`, override with the env var `REPO_ROOT`) and read `app/src/assets/model_cone.json`, `app/tests/fixtures/kernel_v2_ref.json` and `tools/kernel_ref.py` relative to it, so they run from any checkout.

- `mc3d.py`: the 3D MC (`Geo` painter of boxes, `run`). `plate.py`: the v3 row geometry (`row(P)` with pin width P), the filament sets `normal`, `TK`, `TT`, and the slab references.
- `validate.py`, `validate2.py`: reproduce `kernel_ref.py` at g=0 (the 0.2397/0.2399 and 0.3608/0.3605 check). `timing.py`: photons per second.
- `python3 study.py [N_per_rect=600000] [workers=4]` (env `NS` = photons of the slab references, default 200000): runs every set x recipe x pin width and writes `results/*.npz` (cached; delete a file to redo it). `noise/` holds the seed-noise reruns.
- `python3 analyze.py [pin_inset] [seam_inset] [edge_inset] [col_lo] [col_hi]`: window averages, raw and pin-normalised ΔE00 (`analysis_default.txt` is its default output; `study.log` the run log).
- `python3 scans.py`: W/K pin reading versus width and inset, unit windows versus seam inset and column. `python3 decomp.py`: vertical versus lateral split (W base, W base and W core variants).
- `python3 wedge.py [N=100000] [workers=4]`, then `python3 wedge_an.py [bin_lo=20 bin_hi=40]`: the wedge strip (`wedge.log`).
- `data/measurements/calv3_predict_topgeom.ts`: generator of the topGeom-fix predictions; header says how to run it (vitest, from `app/`).
