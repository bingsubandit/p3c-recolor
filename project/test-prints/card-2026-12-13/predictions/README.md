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
