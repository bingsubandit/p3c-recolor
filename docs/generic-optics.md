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

## Historical owner fit, `app/src/assets/model_cone.json`

Fitted on the owner's P3C prints (rback 0.9349, ri 0.6, depth 1.2, layer 0.2, per-filament optics for the
shipped CMYKW, measured bases). Kept as historical data for tests and benchmarks that ask for it explicitly
(`builtinModel()`). `lookupOptics` no longer returns it: with an empty library there is no fit.
