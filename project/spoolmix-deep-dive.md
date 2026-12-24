# spoolmix deep dive (read from the repo, 2026-12-02)

Repo: https://github.com/lombarke/spoolmix (MIT). Read: README, docs/how-it-works.md, src/spoolmix/{model,color,calibrate,design}.py. I did not run it.

## What it is

A Python/Docker web app you self-host (server-side, not client-side). Target is Snapmaker U1 + Snapmaker Orca (file formats are Orca's mixed-filament definitions). It plans WHICH of your owned spools to load and what mix ratios to use for a multicolor 3mf, and writes a print-ready 3mf. Its core question is inventory planning ("which spools, which mixes"), not "make mixes print the color you intend".

## Maturity

v0.2.1 (4 Nov 2026), last commit 16 Nov 2026 (Dockerfile). Git history is only 2 commits (probably squashed), one author. Has a test suite (about 20 test files) and docs. Early and solo; no accuracy results published anywhere in the repo.

## Color model

- Prediction = Snapmaker Orca's own preview: FilamentMixer polynomial (degree-4 lerp on sRGB hex, trained on Mixbox pigment mixing), pairwise in slot order. It reimplements the slicer's math exactly. It states the slicer preview ignores translucency.
- Extension: "TDModel" scales each filament's weight by TD^-alpha (opaque filaments show more than their layer share). With calibration, one fitted "strength" per filament replaces that.
- Opacity enters only as a separate "banding score" = weighted RMS color difference times exp(-TD/3). Black PLA is flagged "likely stripes", but the score does not change the predicted color.
- No light transport, no per-channel absorption, no layer order within a layer, no wall/core depth, no surface slope. Pure scalar strength on top of a hex-color polynomial.

## Calibration

Grid of 12 mm blocks (pure, pairs at 30-70%, triples), printed on Orca, photographed on the SIDE WALLS beside white paper, click-pick block locations (or enter colorimeter hex). Fit = per-filament printed color from pure blocks + one strength per filament, minimized by Nelder-Mead on delta E. Reports mean delta E of slicer preview vs fitted model. Per-template calibration. This is the same idea as our swatch + photo plan, and like our "strength" model (our model test 2: strength per-channel 9.5 median dE vs simulation 6.5). Ratios tested are 30-70%, so the 2-10% regime where black misbehaves is not in the grid.

## Optimizer / slot order

- Design analysis: reads painted 3mf per-triangle paint_color, measures visible area per color, weights by area (floor for small details, 5x for ticked colors).
- Search: which filaments from inventory, in which order (all orders up to 4 slots), per color picks a plain filament if within dE 3, else best 2-3 filament mix (1% grid pairs, coarse grid then refine for triples, max 70% per filament). Penalties: mixing cost, stripe score, extra for colors beyond dE 12 ("Favor" setting: exact / balanced / smooth).
- Also shopping suggestions from SpoolmanDB and TD auto-lookup (Snapmaker, Prusa, filamentcolors.xyz). This inventory/shopping side is polished and we have nothing like it.
- Slot order matters in its model only because the slicer's pairwise mixing is order dependent. It has no physical top-film or "black underneath" concept.

## Output

Builds a Snapmaker Orca project (a template project from the user supplies printer/process/filament presets; mixes are written as mixed-filament rows). Not Bambu Studio. The Bambu format uses similar but different keys; adapting would be work.

## Findings that overlap or differ from ours

- It also measures side walls only, because top surfaces show only the last layers. Same insight as our slope finding, but it avoids it rather than modeling it.
- It tested Subdivide Mix Layer on cyan/yellow: ratio barely mattered (65/35 to 20/80 all gave about the same green), and printing was slower. Independent evidence of a "dose floor / saturation" similar to ours, but it just recommends turning sublayers off. Our P3C workflow uses sublayers (Bambu's mode), so we cannot avoid it.
- Black: flagged as opaque, nothing more. No low-ratio data.

## Does it already solve our problem?

No. It solves a different, adjacent problem (planning with inventory). For our goal (trustworthy predicted preview on P3C + Bambu Studio, recolor only, black controlled) it lacks: Bambu format, client-side, per-channel opacity/absorption, slope, layer order, low-ratio dose floor, and anything for textured models.

## Where ours is better / worse

Better (in our own tests): simulation beats per-filament strength (6.5 vs 9.5 CV median dE on mixes); per-channel absorption; slope/face-aware; models black's film; client-side; Bambu.
Worse / not built: ours is prototypes only; spoolmix has working 3mf paint reading/writing (decode/encode paint_color triangle tree, tested), inventory + TD database, shopping, Docker app, tests.

## Should we build on it?

- Not as a code base: Python server app vs our client-side TypeScript, Snapmaker-specific file output, different model.
- Do borrow ideas and data: (1) paint_color decode/encode logic in paint.py is a worked reference, MIT licensed (re-implement in TS, keep the NOTICE), (2) td_database.yaml with per-entry sources can seed default opacity priors for filaments, (3) the weighted-area optimizer scoring (small important details, penalties, "Favor" presets), (4) FilamentMixer coefficients are already in our plan to show Bambu's preview for comparison.
- Optional: message the author (issues) to compare calibration accuracy numbers; they may have unpublished data on the same plateau.
