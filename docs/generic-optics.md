# Generic optics defaults and the historical owner fit

Release-plan check 0B-B: no prediction may come from the owner's fitted optics unless the user's own
calibration supplies it.

## Generic defaults (derived), `app/src/lib/genericOptics.ts`

Used for every estimate without a user calibration (`modelSteps` in `filaments.ts`). Per-filament terms come
from the published hex and TD only (`muPrior`, albedo inversion).

| Term    | Value  | Derivation                                                                                                                                        |
| ------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ri`    | 0.5706 | Fresnel internal diffuse reflectance, `r_i = 1 - (1 - r_e) / n^2`, from `internalReflectance.ts` (computed, not hard-coded), for PLA n = 1.459    |
| `rback` | = `ri` | Light reaching the inner wall surface returns only by internal reflection; light crossing into the hollow interior is lost (a conservative bound) |
| `layer` | 0.2 mm | Layer height of the default process "0.20mm CMYK"                                                                                                 |
| `depth` | 1.2 mm | 3 wall loops x 0.4 mm line width                                                                                                                  |

Sources: PLA index n = 1.445 + 4892 / lambda^2 (nm), about 1.459 at 589 nm (Hutchinson et al. 2006, J Polym
Environ); Fresnel equations for unpolarised light, cosine-weighted (Egan and Hilgeman; Judd 1942). These are
the "E2c" clean arm of `project/test-prints/card-2026-12-13/predictions/README.md`.

`WHITE_LEVEL = 0.85` (hex colours are white-normalised to this linear level) stays as a historical convention.

## Automatic estimate and the built-in set (release plan 0B-C)

Every set, the built-in CMYKW included, starts from the generic estimate: hex and TD through `modelFromSet` with the
shared terms above, no calibration print. Custom sets compute it in the browser (`sets.ts`, `ensureEstimate`, started on
creation, edit and reload, reused after a reload while its `meta.estimateKey` still matches). Until it has finished the
quick linear mix is shown and the trust chip says "Provisional preview"; if it fails the chip says "Simplified estimate".
An export waits for it (`finishEstimate`) and solves the unlocked colours again. Each table records its prediction
source, solver, seed and photons (`Table.prediction`). The built-in set ships the same estimate pre-baked
(`app/src/assets/generic_table.json`, 4000 photons, seed 7; generator `tests/unit/genericTableGen.slow.test.ts`,
checked against the in-browser path by `tests/unit/genericTable.test.ts`). Its C, M, Y hexes are the app's typical
process-colour hexes (`NOMINAL_PROCESS_HEX`), not a Snapmaker value and not read from a fitted table.

## The owner fit as a calibration file

`project/calibrations/owner-p3c-2026-12-10.json` is the 2026-12-10 owner fit (model_cone.json + recipes.json) as an
ordinary calibration file for the built-in CMYKW (identity, printer P3C, provenance "historical owner fit, 2026-12-10").
Import it in the calibration dialog to use it. It is outside the app bundle.

## Historical owner fit, `app/src/assets/model_cone.json`

Fitted on the owner's P3C prints (rback 0.9349, ri 0.6, depth 1.2, layer 0.2, per-filament optics for the
shipped CMYKW, measured bases). Kept as historical data for tests and benchmarks that ask for it explicitly
(`src/lib/historical/ownerFit.ts`, never imported by app code). `lookupOptics` no longer returns it: with an empty library there is no fit.
