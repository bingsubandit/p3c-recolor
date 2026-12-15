# Release plan, version 1.0 (agreed with Maia, Dec 12 2026)

**Historical.** Superseded by `project/release-plan-v2.md` on Dec 15 2026.

## Goal

Maia recolours one of her own models on the site, exports, prints, and the print matches the preview.
Version 1.0 is done when the release test below passes. Until then, no research prints and no model work.

## Frozen

- Colour model: the shipped v1 model (`app/src/lib/calibration/fit.ts`, `recipes.json`). The v2 model, the
  fair test (`project/research/v2-fair-test/`) and test print T2 are shelved. T2 is not printed.
- Evidence it is good enough (benchmark, held-out, calibrated): calibration check print median 3.7 dE00
  (goal <= 5; Bambu 13.3, Prusa refit 10.9), Prusa holdout 5.3 (Bambu 8.5, Prusa refit 7.4). Known weak
  spot: black mixed with a colour, about 8 (other tools 12-50).

## Work (no prints needed)

| #   | Item                                                                                                                                                                                                             | Size | Status                                                                                              |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- | --------------------------------------------------------------------------------------------------- |
| R1  | Remove the black-in-colours rule, its toggle and the opaque-dark role; direct opacity check for the notes; preview note on black+colour accuracy                                                                 | M    | in progress                                                                                         |
| R2  | New user calibration plate for the v1 fit: pieces <= 130 mm, each with its own K and W refs, minimal print time, any filament set; wire into the calibration dialog; hide the legacy note and old-plate checkbox | M    | done (Dec 12); replaced by the grid wall card, Dec 12 (docs/bambu-studio-notes.md)                  |
| R3  | One e2e test: fixture photo -> clicks -> fit (low photons) -> table applied -> preview changes                                                                                                                   | S    | done (Dec 12)                                                                                       |
| R4  | Swatch print photo -> corrections (`Corr.setFromMeasurement`) and re-solve, instead of the >= 10-nub refit                                                                                                       | M    | done (Dec 12): swatch is a grid card, same photo path as the user card (docs/bambu-studio-notes.md) |
| R5  | Switch slider and corrections re-solve on change (or say "applies on Re-optimize")                                                                                                                               | S    | after R1                                                                                            |
| R6  | At release: dev page and `data/dev-marking` out of the production build; `?debug` items gated consistently                                                                                                         | S    | last (Maia still uses the dev page)                                                                 |
| R7  | T1 used once as a fresh check of the frozen model: one click task on APC_0048 (rendered from the DNG), scored with the frozen code                                                                               | S    |                                                                                                     |

Not in 1.0: per-palette-colour transparency (per-part works), transparency-aware mixes, 3MF texture input,
plate v3, the v2 model.

## Release test (the only prints)

1. Maia prints the new calibration plate (R2) and calibrates through the site as a user would.
2. Maia recolours one of her own models, exports, opens it in Bambu Studio 2.9.2 (P3C preset shown), prints it,
   photographs it with paper in frame.
3. Pass: typical (median) dE00 between preview and print <= 5 on the model's mixes, and it looks right to Maia.
   Fail: fix the specific cause found, then repeat step 2 only.

## After 1.0

Model or calibration research only when a real print shows a specific error the model causes, with Maia's OK
before any new test print.
