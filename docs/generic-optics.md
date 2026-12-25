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

`WHITE_LEVEL = 0.85` (hex colours are white-normalised to this linear level) stays as a historical convention. Matching and the preview divide predictions by it
(`app/src/lib/optimizer.ts`, `displayHex`), so white is compared with white; tables, predictions and exports stay on the unscaled level.

## Automatic estimate and the built-in set (release plan 0B-C)

Every set, the built-in CMYKW included, starts from the generic estimate: hex and TD through `modelFromSet` with the
shared terms above, no calibration print. Custom sets compute it in the browser (`sets.ts`, `ensureEstimate`, started on
creation, edit and reload, reused after a reload while its `meta.estimateKey` still matches). Until it has finished the
quick linear mix is shown and the trust chip says "Provisional preview"; if it fails the chip says "Simplified estimate".
An export waits for the whole table (`finishEstimate`: it joins the running estimate or starts one), shows "Finishing the
colour estimate for your filaments: N %" with a cancel in the export wait dialog, and solves the unlocked colours again with
it. A partial bake (only the recipes the assignment uses, commit e064402) was tried and removed: its export differed from the
full-estimate solve for 70 % of colours (`project/research/partial-export-2026-12-15/README.md`). A table that arrives after
an export (calibration, an edit) never changes the exported colours silently (`exportGuard.ts`). Each table records its prediction
source, solver, seed and photons (`Table.prediction`). The built-in set ships the same estimate pre-baked
(`app/src/assets/generic_table.json`, 4000 photons, seed 7; generator `tests/unit/genericTableGen.slow.test.ts`,
checked against the in-browser path by `tests/unit/genericTable.test.ts`). Its C, M, Y hexes are the FOGRA39 process
solids (`FOGRA39_PROCESS_HEX`, next section), not a Snapmaker value and not read from a fitted table.

### C, M, Y stand-ins (FOGRA39)

Snapmaker publishes no hex or TD for its Cyan, Magenta and Yellow, so the built-in set uses the ISO 12647-2 (FOGRA39)
process solid primaries: Cyan `#0097DA`, Magenta `#D80B7B`, Yellow `#F7E000`, with no TD. They come from the D50 Lab of the
solids (C 55/-37/-50, M 48/74/-3, Y 89/-5/93), Bradford adaptation to D65, linear sRGB clamped to [0,1] (the cyan red is out of
gamut and clamps to 0), sRGB encoded; the values are those of `fogra39ProcessSolids` in
`project/test-prints/card-2026-12-13/predictions/predictions-clean.json` (not re-derived).

- Source: FOGRA39 characterisation data, https://registry.color.org/cmyk-registry/chardata/FOGRA39.txt, sha256
  `b615b1d5ff43e123e71c212467ce44ff83975cf5f87175a544c62766544de350`.
- Disclosure: these are printing-ink stand-ins, not measured Snapmaker PLA. The filament will differ.
- Honest evaluation: the Dec 13 card was scored with these values in the pre-registered arm E2c, so that card is not a clean
  test of this choice. The choice is made because FOGRA39 is a sourced standard and matches the pre-registered arm, not
  because of any score.
- The CMY preset (`filaments.ts`) and the Bambu project template keep their own nominal hexes (`#0086D6`, `#EC008C`,
  `#F4EE2A`); only the built-in set's C, M, Y and its pre-baked table changed.

## The owner fit as a calibration file

`project/calibrations/owner-p3c-2026-12-10.json` is the 2026-12-10 owner fit (model_cone.json + recipes.json) as an
ordinary calibration file for the built-in CMYKW (identity, printer P3C, provenance "historical owner fit, 2026-12-10").
Import it in the calibration dialog to use it. It is outside the app bundle.

## Historical owner fit, `app/tests/fixtures/historical/model_cone.json`

Fitted on the owner's P3C prints (rback 0.9349, ri 0.6, depth 1.2, layer 0.2, per-filament optics for the
shipped CMYKW, measured bases). Kept as historical data for tests and benchmarks that ask for it explicitly
(`app/tests/fixtures/historical/ownerFit.ts`, never imported by app code). `lookupOptics` no longer returns it: with an empty library there is no fit.

## From prediction to pixel

| Step           | What happens                                                                                                                                                                                                                               | Method                                                                                                                                |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Prediction  | Linear reflectance in sRGB primaries of the mix at the face's angle (flat-top column below 30 degrees)                                                                                                                                     | the light model                                                                                                                       |
| 2. White scale | Divided by the white level (`displayWhiteLevel`), one factor for all channels and sets, so the tint of a white filament stays                                                                                                              | colorimetry relative to a reference white (the media-relative idea of ICC, ISO 15076-1, but with one neutral factor, not per channel) |
| 3. Range       | Clipped at 1: a screen cannot show more than its white. Matching and the match word use the unclipped value                                                                                                                                | gamut clipping                                                                                                                        |
| 4. Light       | Lambert surface, white lights, no tone mapping. Default for Model and Print: ambient 1/2 and a headlight 1/2, so a face toward the camera shows its swatch and other faces are darker by one factor for all channels (`viewerLighting.ts`) | Lambert's cosine law                                                                                                                  |
| 5. Pixel       | sRGB encoding, once                                                                                                                                                                                                                        | IEC 61966-2-1                                                                                                                         |

Not part of the chain: rows that are not selected are faded while a colour is selected or hovered, and a see-through mix is drawn with transmission.
