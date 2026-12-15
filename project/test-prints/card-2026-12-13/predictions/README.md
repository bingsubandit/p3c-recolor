# Pre-registered predictions for the Dec 13 card

These were written on Dec 15 2026, before any photo of the printed card had been transferred or read.

- File: `predictions.json`, sha256 `423a2086b40bd19d1d5bc1b3d400029e4d2c319d362a24fa7b57c33f8428ef61`.
- Code: main at f034295 plus `app/sims/card_predictions.sim.ts`.
- Settings: 20000 photons, seed 7, 90°.
- Re-run with:

```bash
cd app && LAYOUT=../project/test-prints/card-2026-12-13/layout.json OUT=<out.json> PHOTONS=20000 \
  npx vitest run -c sims/vitest.sims.config.ts sims/card_predictions.sim.ts
```

## Arms

Each cell gives linear RGB, Lab and hex for the following arms.

- **E0: linear mix of the filament hexes, by deposited fraction.** This is the colour the quick preview shows.
- **E2: the current production estimate from hex + TD.** It uses `modelFromSet` on an id-less, optics-free copy of the default set and the v1 kernel.
  - The black (#0d110e, TD 0.7) and white (#ffffff, TD 5) values are published.
  - **Disclosed contamination:** the C, M and Y hexes come from the historical baked table, not from a published source, and they have no TD. The shared terms come from the owner's fitted `model_cone.json`: back reflector 0.935, ri 0.6, depth 1.2 mm, layer 0.2 mm.
  - So E2 is not yet a clean estimate as plan v2 (stage 0B) defines one.
  - A clean estimate made after the 0B fixes must be saved here as a new arm, also before any photo is read.
- **H: the historical owner table** (`app/src/assets/recipes.json`, 90° column). It is a comparator only, not a shipping estimate.

## Scoring, fixed before the photos are opened

1. **Binding:** confirm that the printed card matches this design and slot mapping. If it does not, these predictions apply only to the cells whose recipe matches.
2. **Measurement:** read each cell with the shipped card pipeline and its guards, against the cell's assigned K and W strips only.
   - An unreadable cell is reported as unreadable, never replaced.
   - With several photos, combine them per cell with the pipeline's rule. Report a disagreement flag but drop no photo.
3. **Metric:** ΔE00 per cell, between each arm's Lab and the measured Lab.
   - Report per-cell values, median, p90 and worst, for all 16 cells and separately for:
     - the 3 solos;
     - the 6 mixes that contain black;
     - the 7 other mixes.
   - Report signed ΔL, Δa and Δb.
4. **These numbers test the estimates (E0, E2) only.** Once the card is used to calibrate, its cells are fit data. A calibrated fit must be scored on recipes that are not on the card.

## Clean arm (E2c), saved before the photos were read

Added on Dec 15 2026, after the arms above and before any photo colour was opened (the sealed photo colours were not read).
`predictions.json` is unchanged. New file: `predictions-clean.json`, sha256 `c31ea2cf609077da12114a614cba92ac8d14ef783d27ddacaf7eb22d0b444077`.
Code: `app/sims/card_predictions_clean.sim.ts` and `app/src/lib/internalReflectance.ts` (with a unit test). Settings: 20000 photons, seed 7, 90°, the same 16 recipes. Two runs gave identical output.
Re-run: `cd app && LAYOUT=../project/test-prints/card-2026-12-13/layout.json OUT=<out.json> PHOTONS=20000 npx vitest run -c sims/vitest.sims.config.ts sims/card_predictions_clean.sim.ts`

**E2c is the designated primary clean arm. E2c-rb1 is a declared sensitivity arm, reported alongside and never chosen after the fact.** Neither uses any owner-fitted input (no `model_cone.json` shared terms, no baked-table hexes, no calibrated optics).

### Inputs

- K (slot 4): Overture opaque black, published #0d110e, TD 0.7. W (slot 5): Bambu Jade White, published #ffffff, TD 5 (`BUILTIN_PUBLISHED`).
- C, M, Y: Snapmaker publishes no hex or TD (https://www.snapmaker.com/blog/four-filaments-a-full-spectrum-of-color/ shows none), so the ISO 12647-2 process solids of FOGRA39 are used, with no TD (D50 Lab: C 55/-37/-50, M 48/74/-3, Y 89/-5/93; confirmed against the file). Lab to XYZ (D50 white 0.96422, 1, 0.82521), Bradford D50 to D65 (Lindbloom matrix), standard linear sRGB matrix, clamp to [0,1], sRGB encode:
  - Cyan **#0097DA** (unclamped linear sRGB -0.1594, 0.3100, 0.7012: red is out of the sRGB gamut and clamps to 0, the model then floors it at 0.02)
  - Magenta **#D80B7B** (unclamped 0.6900, 0.0035, 0.1964)
  - Yellow **#F7E000** (unclamped 0.9339, 0.7465, -0.0212: blue clamps to 0)
    These are printing-ink colours, not the measured colour of Snapmaker PLA; they are a declared stand-in.
- Shared optics (`modelFromSet` `shared` override):
  - layer 0.2 mm: the process setting. depth 1.2 mm: 3 walls × 0.4 mm line width.
  - ri = 1 − (1 − r_e)/n², with r_e = ∫₀^{π/2} R(θ)·2 sinθ cosθ dθ the unpolarised Fresnel reflectance averaged cosine-weighted over the hemisphere from outside, and n = 1.445 + 4892 nm²/λ² at 589 nm = 1.45910 (PLA, Hutchinson et al. 2006, J Polym Environ; https://link.springer.com/journal/10924). Computed numerically (Simpson, 2000 steps): **ri = 0.57056**. Check: n = 1.5 gives 0.596 (unit test).
  - In `mc.ts`, `ri` is the probability that a photon reaching the outer surface from inside is reflected back (line 152), and `rback` the probability that a photon passing the plane at the wall depth is folded back (line 185). These match the derivations below.
  - **rback, E2c (primary) = ri.** Light reaching the inner wall surface returns only by internal reflection there; light crossing into the hollow interior counts as lost. A conservative lower bound.
  - **rback, E2c-rb1 (sensitivity) = 1.** Everything beyond the wall depth returns: the upper bound.
- WHITE_LEVEL 0.85 (`filaments.ts`) is kept: it is a historical convention of the app, not derived.

### Scoring bases (declared now)

Card cells are normalised as cell = (raw − K)/(W − K)·(bW − bK) + bK, in linear RGB. The intake used the builtin model's `measuredBase`[4]/[3], which is owner-fitted (`model_cone.json`).

- E0, E2, H keep the intake bases: bW = 0.85, 0.85, 0.85; bK = 0.02213, 0.02226, 0.02546.
- E2c and E2c-rb1 use their own clean model's `measuredBase`[4]/[3] (white and black hex in linear RGB × WHITE_LEVEL, floored at 0.02): bW = 0.85, 0.85, 0.85; bK = 0.02, 0.02, 0.02 (the published black #0d110e × 0.85 is below the floor in all channels).
- All bases are saved per arm in `scoringBases` of `predictions-clean.json`. The scoring rules above (metric, groups, cells, honesty about fit data) apply to the clean arms unchanged.

### Sources

- FOGRA39 characterisation data: https://registry.color.org/cmyk-registry/chardata/FOGRA39.txt, sha256 `b615b1d5ff43e123e71c212467ce44ff83975cf5f87175a544c62766544de350`.
- Hutchinson et al. 2006, J Polym Environ (PLA refractive index, Cauchy fit).
- Snapmaker blog (no published hex or TD): https://www.snapmaker.com/blog/four-filaments-a-full-spectrum-of-color/
