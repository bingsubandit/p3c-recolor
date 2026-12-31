# P3C Recolor: project goals

Agreed with Maia on Dec 3, 2026. This is the overall target. Specific decisions (the P3C, Bambu Studio, the switch-count slider) are steps toward it, not the goal itself.

## What we're building

A public, in-browser tool that recolours multicolour models (painted 3mf files and textured models) with mixed filaments. It predicts how each mix will really look and exports a 3mf ready to slice.

## The overall target

1. **Generalize to any filaments.** Any combination of filaments, of any colour and any transparency. This is why we use a physical light model (extinction and albedo per filament and channel) rather than the simpler hex-colour mixers.
2. **Handle transparency, including extreme cases.** For example, CMYK plus a clear filament, or CMYK sets where the colours themselves are very see-through.
   - Not every filament has to be useful in mixes. A clear filament may rarely help as a mix component.
   - Models with transparent parts must still be supported and predicted correctly.
3. **Be accurate across many different filaments.**
   - **Before calibration:** a best-effort prediction from published data only (the hex colour and the TD, or transmission distance).
   - **After calibration:** this is where the accuracy really shines.
4. **Beat the existing methods on accuracy.** These are Bambu's FilamentMixer, Prusa ColorMix, FullSpectrum and similar tools. Comparisons use the same swatches and the same scoring (median and p90 ΔE00 on held-out mixes).
5. **Guided, dynamic, well-designed calibration.**
   - Optimize accuracy against print time and filament cost.
   - Guide the user through it and adapt to their conditions: lighting, phone camera, print quality.
   - Design the print and the photo process to cancel or measure those conditions, rather than assuming ideal ones.

## Principle: no band-aids

Non-physical overrides exist only to cover a model limitation. If the limitation can be fixed properly, fix it and remove the override (Maia, Dec 3). Current band-aids, each to be removed once the physical model doesn't need it:

- **The black patch**: REMOVED Dec 10 (Maia) from the v1 model the site used then. It simulated black 3× stronger in a coloured mix, with a 5% floor. The v2 model keeps it only as the historical `blackModel: 'patch'` variant (`lightmodel/v2/materials.ts`).
- **The black-in-colours rule**: REMOVED Dec 12 (Maia) from `app/src/lib/optimizer.ts` (`blackInColors`, `maxBlack`, the "Allow black in colored mixes" toggle). Black is an ordinary filament in the optimiser; the trust popover says black+colour mixes are the least accurate (median about 8 dE00 against about 3). Evidence: `project/research/black-bandaids-2026-12.md`.
- **The "opaque dark" filament role**: REMOVED Dec 12 (Maia): no user flag (`opaqueDark`) and no debug override. "Has an opaque dark filament" is a direct property check of the set (`opaqueDarkIndex` in `app/src/lib/filaments.ts`) used by the set note and the calibration plate shape.

The opaque-dark check is keyed to opacity (`lightmodel/v2/opacity.ts`): a 1.2 mm wall whose colour over a black and over a white backing differs by 2 DE00 or more is translucent, so a translucent black never got the patch. Before calibration the TD stands in (dark and TD above 2.5 mm counts as translucent). The v2 model keeps the patch behind `blackModel: 'patch' | 'physical'` (default `'patch'`).

**Disclosure (Dec 3):** the translucent black prints (the TK blind test) motivated the opacity key. They are therefore no longer held out for the question "should the patch apply to a translucent black". They stay in use for everything else they were not used to decide.

The benchmark reports scores with each band-aid on and off, so it's clear when one can go. User by-eye corrections (`corrections.ts`) are a feature, not a band-aid: they record what the user actually saw.

## Principle: honest evaluation

Never score a change on data used to fit it or to choose it (Maia, Dec 3). Fitting and selection, including model family, constants, thresholds and hand rules, use Prusa's fitting set only, with cross-validation inside it (the `prusa-fitting` folds of `app/sims/enginefit/locked.json` are row-disjoint, not filament-disjoint: every filament of a test row also occurs in training; material-disjoint folds of that set do not exist, corrected Dec 16). The locked test sets are the Prusa holdout, our calibration check print and the translucent black prints (the model test print was retired from the locked sets by Maia, Dec 11 2026: it was already used to fit v1 and v2). They are scored once per change, at the end, and reported as they come out. Predictions for a new print are written down before its photos arrive. If a test set has influenced a decision, say so and stop calling it held out.

## Transparency input

- **In scope:** transparency per part or per palette colour, either clear or tinted, with an attenuation. It prints through the part's whole volume.
- **In scope, later:** 3MF Volumetric fields, and creating parts from surface-only models.
- **Out of scope (Maia, Dec 3):** surface colour alpha (texture or colour-group alpha). It says nothing about thickness or what's inside, and has no good use case.

## Success

The predicted preview is one the user can trust. Concretely:

- After calibration, median ΔE00 of 5 or less on mixes the model wasn't fitted to.
- A clear margin over the existing methods on the same data.
- A sensible prediction before calibration from published data alone.

## Current scope (version 1)

- Maia's Bambu P3C with Bambu Studio 2.9.2. The code already supports other printers and filament sets.
- Calibration from phone photos, with no colorimeter.
- Two kinds of print are planned:
  - a general calibration plate, for first-time setup;
  - a project-specific swatch print of the model's own mixes, to preview them and adjust by eye.

Related: `docs/bambu-studio-notes.md` (slicer quirks), `data/measurements/` (every measured swatch).
