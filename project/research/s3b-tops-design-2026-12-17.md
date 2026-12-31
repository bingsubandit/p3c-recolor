# Stage 3B: flat tops and slopes. Sliced-layer facts, candidate methods and the draft comparison job

_Researcher note, 2026-12-17. Release plan v2 §3B (`project/release-plan-v2.md:321-330`), job ceiling "Tops = 1"
(`:365`) and the pre-job record (`:371`). Nothing was printed, no photo was opened, no sealed or locked set was read.
Production prediction code and constants are unchanged (stage 2 is frozen). All colour numbers are predictions of
the existing physics; none is a measurement. Recipes are named by their ratios; colour values are only in the JSON files._

_2026-12-31: code removed from main Dec 31; run it from commit 6855e68f._

## 1. Conclusion

- **Today's export prints a flat top in the wall recipe R, and the physics predicts that top to be far from the wall.**
  The app's own flat-face preview (the 10° table entry) is a third colour again. Over 36 targets drawn by a fixed rule
  (§4), the adding-doubling (AD) flat top of R differs from R's wall by median 10.1 ΔE00 (p90 14.8). Only 5 of 36 are
  within 5. The preview differs from that AD top by median 4.1 (p90 11.9).
- **Recommended top method: a dedicated top recipe S, written as paint on the faces under 30°.** The slicer carries
  painted top colour down `top_color_penetration_layers` (5 layers = 1.0 mm), and the export already rewrites paint
  states. The slice confirms the construction (§2): S fills the 5 top layers and the visible layers of the 20° slope,
  the 45° face and the walls keep R, and only the outer loop of the wall's top layer changes.
  - Predicted continuity with S chosen among recipes that use only R's filaments plus white: median 3.1 ΔE00 (p90 9.3),
    22 of 36 within 5.
  - Predicted top colour change against today: median 6.6 ΔE00.
- **The controlled white backer and the depth-controlled stack are not worth a print region.**
  - Bambu modifiers can express the backer (verified in the slice). Its predicted effect is at most 1.6 ΔE00, and at
    most 2.4 in the translucency sensitivity arm. Both are below the job's detectable difference.
  - Stacks of single filaments at 0.2 mm steps are predicted worse than today (median 11.3).
- **The flat-top stack method the plan names already exists, outside production.** "AD with deposited order and actual
  thickness" is `adPredict` with the printed sub-layer order (`app/src/lib/lightmodel/v2/ad.ts:500-511` `topPieces`,
  last sub-layer on top). It is used by `topLinV2` (`app/src/lib/lightmodel/bakeCoreV2.ts:28-41`) and
  `app/scripts/flat_top_lin.ts`. The shipped table has no `top_lin` column, so production uses the 10° entry
  (`app/src/lib/optimizer.ts:216-219, 321, 387-397, 416-420`). The cross-check against the Monte Carlo kernel on the same
  geometry agrees within 0.03-0.22 ΔE00 (12 checks, 2 seeds of 200k photons; the seed spread is 0.03-0.38).
- **The draft job is one plate: two pieces (109 and 86 mm), 7 ramp units, 1 h 50 m, 22.9 g including purge.**
  - Each unit has a front wall, a 20° slope, a flat top and a 45° face in R, split into half A (today) and half B
    (S painted on the faces under 30°).
  - It serves three decisions: adopt S, keep or replace the 30° wall rule, and choose the flat-top preview.
  - Pooled minimum detectable continuity gain: 2.3 to 2.9 ΔE00 (k = 3 or 2 captures). The predicted median gain is 5.7.

## 2. Sliced-layer facts (headless `bambu-studio-cli` 02.09.02.62, default "0.20mm CMYK", sub-layers on)

### Probe

`project/research/s3b-tops/s3b_probe_make.py` builds 10 units of one ramp profile. Each unit has a 4 mm vertical wall,
a 20° slope up to 10 mm, a 12 mm flat top, a 45° slope and the end walls. The units use mixed slots C50Y50, M30W70 and
C85K15, as a whole-volume slot, as paint over a W or C body, and with modifier slabs (with and without an inset, on all
up-facing faces or only on faces under 30°), plus a hollow unit with a 1.2 mm lid.

- `tools/check_3mf.py`: OK.
- Slice: exit 0, 50 layers.
- The G-code is read by `s3b_probe_read.py`: per sample column, every extrusion within 0.25 mm of it, top down. Compact
  output: `project/research/s3b-tops/slicing_summary.json`.

| Face (column at its centre)        | What the slice deposits there (volume or paint in one mixed slot)                                                                                                                                                                                                                            |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Vertical wall                      | The outer loop in every layer, one sub-layer per component, the higher slot on top. Layer 1 is one filament: the lower slot for C50Y50 and the dominant W for M30W70, as noted in `docs/bambu-studio-notes.md:11`.                                                                           |
| 45° slope                          | 10 layers (2.0 mm vertical) of perimeters: outer ×2, inner ×4, then 4 "floating vertical shell" layers, then 5 % sparse infill.                                                                                                                                                              |
| 20° slope                          | 6 layers (1.2 mm vertical): outer, inner, 4 floating vertical shell, then sparse. **No top-surface infill.** The visible stepped surface is the outer and inner wall loops of each 0.55 mm step.                                                                                             |
| Flat top                           | 5 layers (1.0 mm): bridge, 3 internal solid, top surface, each split into sub-layers (e.g. C85K15: C to z−0.03, K to z). Then the 5 % gyroid of the same slot and air.                                                                                                                       |
| Paint on every face                | The whole volume takes the painted slot, sparse infill included (`mmu_segmented_region_max_width` is 0 in the template).                                                                                                                                                                     |
| Paint on faces under 30° (U8)      | Flat top: 5 layers of the painted slot over the body's sparse infill. 20° slope: outer and inner loops plus about 7 internal solid layers of the painted slot (paint makes solid infill there). 45° face and walls: body. The wall's top layer outer loop takes the paint (a one-layer rim). |
| Modifier slab 1 mm + W backer 2 mm | The slab and backer take their slots on the top and on both slopes. Without an inset the slab and backer also recolour the top 3 mm of the vertical wall (U6). With a 1.26 mm inset the wall is untouched (U7, U9). Under a flat top the backer region is sparse infill, not solid.          |
| Thin roof, 1.2 mm lid (U10)        | The slab takes the first 5 layers. The backer gets only the one remaining layer (a bridge over the void).                                                                                                                                                                                    |

### Draft job slice

`s3b_job_make.py` builds the draft and `s3b_job_read.py` reads it (`job_layout_draft.json`, the `job_draft` section of
`slicing_summary.json`).

- Half B carries S in the top 5 layers and in the 20° slope; the sub-layer heights match S (for example R C40M25K35 →
  S C70M15K15: C to z−0.06, M to z−0.03, K to z).
- Half A keeps R. The 45° faces keep R on both halves.
- The front wall keeps R except its top layer's outer loop on half B.
- The thin-roof unit's lid is 3 layers (bridge, solid, top) over the void.
- `check_3mf` OK. 37 layers, 163 tool-change commands, model 1 h 42 m 39 s, total 1 h 49 m 54 s.
- Grams including purge and tower: C 2.53, M 4.02, Y 0.96, K 11.15, W 4.20 (22.85). 3MF sha256 `18a05572…b4a75d`
  (regenerable; not committed).

**Deposited-order physics.** In every layer, including the visible top layer, components are stacked in ascending
slot order. Each is ratio × 0.2 mm thick. So W (slot 5) is always the uppermost film, then K (slot 4), and C, M and Y
lie beneath them. A top therefore shows the highest-slot component through a film as thin as 0.03 mm (K15). That
explains why K- and W-containing recipes look darker or lighter on top than on the wall (`flat-surfaces.md:94`).
The 12 % minimum sub-layer rule keeps any K share at 0.024 mm or more, so dark muted tops are hard to reach (§4).

## 3. Candidate methods: feasibility in Bambu Studio and the export

| Method                                                | Slicer                                                                                                             | Export (automatic, arbitrary meshes)                                                                                                                                                                                                                                                                           | Verdict                                                          |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| A. Current mixing (R everywhere)                      | Works (§2).                                                                                                        | Today's path: paint states and part extruders remapped to mixed slots (`app/src/lib/threemf/export.ts:589-650`).                                                                                                                                                                                               | Control.                                                         |
| B. Dedicated top recipe S, painted on faces under 30° | Works. The depth is 5 layers on flat tops and about 1.2-1.6 mm on 20° slopes. A one-layer rim on the wall.         | Small change: per triangle, use the world-up normal (after the item and component transforms) and replace R's state by S's on faces under 30°. Unpainted volumes get a `paint_color` on those triangles. Adds up to one mixed slot per R (limit 64). Needs a top column (AD) for candidate S in the optimizer. | **Recommended**, tested by the job.                              |
| B+. S as a modifier slab over a W modifier backer     | Works (U6, U7, U9). An inset of the wall thickness keeps walls intact.                                             | Hard: needs offset slab meshes under every top region, inset from the walls, for arbitrary meshes.                                                                                                                                                                                                             | Not needed: predicted backer effect at most 1.6 (2.4) ΔE00 (§4). |
| C. Depth-controlled stack of single filaments         | Expressible by stacked modifiers at layer steps. Finer steps need layer ranges, which change every face at that Z. | Same mesh work as B+.                                                                                                                                                                                                                                                                                          | Rejected: predicted worse than A (§4).                           |

## 4. Predicted disagreement between methods (no data; `app/sims/s3b_top_methods.sim.ts`)

**Setup.**

- Optics: the production estimate of the built-in set (`modelFromSet(BUILTIN_SET)`, engine kernel, the shipped bake
  target and seed), mapped into the v2 engine with every v2-only term null, as `flat_top_lin.ts` does.
- Wall reference: the shipped table's 90° column.
- Targets: 12 per class (with K, with W and no K, chromatic only), drawn with `mulberry32(20261217)` from the 935
  feasible recipes with at least 2 components.
- Flat tops by AD over the planar cavity, the interior that T1 chose
  (`project/test-prints/T1/score_APC_0048.md`, development data).

| Quantity (ΔE00, n = 36)                                                            | Median | p90  | Within 5 |
| ---------------------------------------------------------------------------------- | ------ | ---- | -------- |
| A: AD top of R vs wall of R                                                        | 10.1   | 14.8 | 5        |
| App flat-face preview (10° entry) vs AD top of R                                   | 4.1    | 11.9 | 19       |
| B: best S over a 2 mm W backer vs wall (any feasible recipe)                       | 2.9    | 7.5  | 25       |
| B, S restricted to R's filaments plus W (proposed; avoids fragile cross-hue swaps) | 3.1    | 9.3  | 22       |
| B over the body's own interior (the paint route), same S                           | 2.9    | 7.5  | 25       |
| Backer vs body interior for the restricted S                                       | 0.04   | -    | max 1.6  |
| 1.0 mm shell of R over a solid W vs a solid K backer                               | 0.09   | 2.6  | max 6.9  |
| C: best single-filament stack (1-3 segments, 0.2 mm steps, ≤ 1 mm) over W vs wall  | 11.3   | 19.7 | 5        |
| Top of S (restricted) vs top of R: what the job measures between halves            | 6.6    | -    | -        |

**Per class (medians).** A: K 12.0, W 6.1, chromatic 13.0. Restricted B: 6.1, 2.1, 4.2. Targets with K stay hard
because K lies above C, M and Y in every layer and its share cannot go below 15 % in the table.

**AD against Monte Carlo.** Both are on the same flat-top geometry, at 2 seeds of 200k photons, for 2 targets per
class, over the own interior and over W. The difference is 0.04-0.22 ΔE00; the seed-to-seed spread is 0.03-0.38. All
2,895 AD solves of the method sweep were exact (`inexactAD` 0).

**Slopes (engine Monte Carlo, 50k photons).** For the 6 job targets:

- 45° face vs wall: 1.9-8.5 ΔE00 (median 5.5). The app treats every face at 30° or more as a wall (0 by construction).
  The owner saw 45° roofs match walls on the calibration check (`optimizer.ts:413-415`).
- 20° slope vs the app's blended preview: 3.1-7.5.

**Modelling gaps.**

- (1) The generic optics are too opaque from above. Single filaments at 1.0 mm over W vs K: model C 6.1, M 6.8, Y 6.1,
  W 5.3 ΔE00. The Dec 3 wedge, measured: about 12, 9.5, 21 and 7.5 (interpolated,
  `project/calibration/wedge-results/README.md:22-30`, development data). The sensitivity arm uses the thickness that
  matches the wedge, about 0.6 mm (`SLAB=0.6`, `top_methods_predictions_slab06.json`). There the backer effect is still
  at most 2.4 and restricted B gives median 3.4.
- (2) No `top_lin` in the shipped table, and the 60/30/10° columns still carry the fold bug (`project/decisions.md:227-229`).
- (3) Gloss and line texture on tops are not modelled.
- (4) The draft job predictions end the solid units on the bed, not the K base. Fix this before freezing.
- (5) The 20° slope surface is wall loops, not top infill (§2). Neither the AD flat top nor the 10° staircase describes it
  exactly.

## 5. Draft job: pre-job record (release plan `:371`). Not to be printed now; predictions not frozen

**Decisions served.**

1. **D1 (primary): adopt method B as the automatic top method.**
2. **D2: the 30° rule for 45° faces.** Keep "45° = wall" (prediction 0) or use the engine's angle prediction (median 5.5).
3. **D3: the flat-face preview.** Use the AD top or the 10° entry; the competing predictions for half A tops differ by
   median 4.0 (2.4-6.0).
4. **D4 (descriptive, n = 1): the thin-roof fallback.** The model predicts a 3-layer lid within 0.5 ΔE00 of the solid
   top. The wedge-measured translucency says it should differ visibly.

If D1's frozen pooled predicted gain falls below the MDE below, cancel the job (`:371`).

**Regions.** 6 solid units and 1 thin-roof unit (`job_targets_draft.json`).

- Targets: the first 2 draws of each class from the §4 list: C40M25K35, C20M60K20, C20M15W65, C15M50W35, C35M35Y30,
  C20M80.
- The thin roof repeats the second draw of the "with W" class, C15M50W35, as the most translucent class.
- S is the restricted pick.
- Each unit is 18 × 21.9 mm: front wall 4 mm, 20° slope, 10 mm flat top, 45° face, back wall 1.5 mm. It is split at
  x = 9 mm into A | B.
- Windows: 3 mm from every edge and from the split. Wall window: z 1-3 mm above the base, across both halves.
  45° window: across both halves.

**References.** K (3 mm) and W (6 mm) pins have the unit's full ramp profile, 1 mm from every unit (no touching parts,
so no merged infill). Every unit has a K pin on one side and a W pin on the other, so every face angle has same-angle
local references. Normalise each region by its own pins at the same angle. Never substitute paper or another pin.

**Slicer settings.** Default "0.20mm CMYK" (3 arachne walls, 5 % gyroid, top 5 / bottom 3, prime volume Saving),
sub-layers on, flush into infill/objects/support off, prime tower at (20, 20). Units and pins keep the process walls and
infill, as the card does. The K base is 1 mm solid.

**Cost (sliced).**

- 1 h 50 m (model 1 h 43 m), 22.9 g including purge, 12 mixed slots, opaque Overture black in slot 4.
- Manual minutes, estimated: Studio check 10, print handling 10, photos 15 (3 views: overhead for tops and 20°,
  frontal for walls, perpendicular to the 45° faces, each captured k = 3 times after repositioning), registration about
  30. Total about 65.

**Repeatability and MDE (derived; no magic constants).**

- Source: T1's model-free capture spread of tops (`project/test-prints/lighting/lighting_T1.md:5`), median 3.00 ΔE00
  per unit from the across-photo median.
- For an isotropic 3-D error, median |e| = 1.538 σ (χ with 3 degrees of freedom), so σ₁ = 1.95 per axis per photo.
  Averaging k photos gives σₖ = σ₁/√k: 1.38 (k = 2) and 1.13 (k = 3).
- Per-target gain dᵢ = ΔE(top A, wall) − ΔE(top B, wall). It has two independent top readings and a shared wall, so
  s_d ≈ 2σₖ: 2.76 and 2.25.
- Pooled one-sided Wilcoxon (asymptotic relative efficiency 3/π), α 0.05, power 0.8, n = 6:
  MDE = (1.645 + 0.842) s_d / √(0.955 n) = **2.9 (k = 2), 2.3 (k = 3)**.
- Per target: 6.9 and 5.6. The predicted gains are 6.0, 3.8, 5.4, 9.1, 9.6 and 1.5 (median 5.7), so the pooled claim
  is well powered and per-target claims only for about half of the targets.
- If the job's own repeated captures give a larger σₖ, it replaces σ₁/√k, declared now.

**Pre-declared criteria.**

- **Top accuracy (D1).** The median over the 6 solid-unit B tops of ΔE00(frozen prediction, measured) is ≤ 5. The
  threshold is the plan's proposed gate (`:418`), the same as the wall gate; it is not derived here. Capture noise alone
  gives a median of 1.538 σₖ ≈ 1.7-2.1 for an exact prediction; report it next to the result.
- **Continuity (D1).** One-sided Wilcoxon signed-rank p ≤ 0.05 on dᵢ > 0 over the 6 units. The smallest attainable p
  at n = 6 is 1/64, so one negative unit still allows a pass. The criterion uses no other threshold.
  - Report the median dᵢ against the single-reading repeatability limit 3.95 σₖ (95th percentile of the difference of
    two readings of one region: 5.5 at k = 2, 4.5 at k = 3) descriptively.
  - Report per-target claims only when dᵢ exceeds the per-target MDE.
- **D2.** Score both the rule and the engine against the measured 45°-to-wall difference (same units, same pins). The
  one with the lower median |error| wins. Ties within the pooled MDE keep the rule, the simpler incumbent (`:294`).
- **D3.** Same form for the half A tops: AD top vs the 10° entry.
- Report the 20° slope, the thin roof, seams (A|B split, wall rim), banding and purge per face, descriptively.

**Stop rules.**

- Before printing: `check_3mf` not OK, S not on the B faces in the slice, R changed beyond the one-layer rim, a time
  over 2 h, or a frozen pooled gain below the MDE.
- After printing: a failed reference or window guard calls for a reshoot, never a substitute reference. All attempts
  are kept. No redesign after any value is read.

**Honest evaluation.** The job is a fresh test set. Freeze its predictions, with commit, optics hash and the K-base
geometry, before photos exist, and score once. The targets come from a seeded rule, not from data. T1 and the wedge
informed the design (interior model, translucency arm), so they are not held out for these questions. A refit on this
job makes it development data for that refit.

## 6. Alternatives rejected

- Backer by modifiers (B+): works in the slicer but has no decision value at the predicted size. Kept as the escalation
  if the job shows the top depends on the interior.
- Single-filament stacks (C): predicted worse.
- Variable sub-layer ratio by G-code post-processing (Song-style strata, `top-surface-colour-literature.md` §5C): not
  slicer-compatible (MD5 re-sign, printer acceptance unverified). The plan escalates to custom toolpaths only after the
  slicer-compatible options fail.
- Lateral halftones: texture, no gain in gamut (`flat-surfaces.md` §4.4).
- Unrestricted S: it picks cross-hue swaps through K (for example a chromatic target → a K-containing S) whose
  predictions rest on black optics; the restriction is fixed now, before data.
- A three-way split per unit (A | B | backer): the windows become too narrow for the 2 mm light-diffusion length.

## 7. Plan for the implementer (after the lead accepts; stage 2 freeze respected)

1. Add a non-production sim mode that freezes the job predictions (`app/sims/s3b_top_methods.sim.ts`, `JOB=`): model the
   K base under the solid units, record the commit and optics hash, and write `predictions.json` plus SHA256SUMS under
   `project/test-prints/s3b-tops/`. Do this before the 3MF goes to Maia.
2. Generate the 3MF with `project/research/s3b-tops/s3b_job_make.py`. Run `tools/check_3mf.py`, slice headless, and
   confirm the §2 facts with `s3b_job_read.py`. Write the legend with the windows and the photo plan (3 views × k).
3. Do not change production while stage 2 is frozen. Behind a flag, add a `top_lin` column for candidate recipes from
   `topLinV2` (exists), and a top assignment in the optimizer: min ΔE00(top_lin(S), wall(R)), S restricted to R's
   filaments plus W, with the slot budget counted.
4. Exporter: compute world-up normals per triangle (apply the item and component transforms), and give faces under 30°
   (the existing wall rule) S's state; also paint unpainted triangles of part or object regions. Unit-test it on the probe
   geometry, slice-check it with `s3b_probe_read.py`, and run `check_3mf` on every export.
5. Fallback for infeasible geometry: estimate the local top depth by a downward ray from each top triangle. Below
   5 layers, choose S with AD at the actual depth over the cavity. If that S beats R by less than the per-target MDE,
   keep R. Report the fallback in the export checklist.
6. After the job is scored: decide D1-D3 by §5. Confirm on the integration model (plan stage 3B exit).

## 8. Not checked

- Prints of any kind. Whether the printer deposits the 0.03 mm K or W top films evenly (V1 found thin K patchy,
  `docs/bambu-studio-notes.md:135`).
- Modifiers and paint in the Bambu GUI (headless only). Rotated build items. Textured-model export.
- The fitted or calibrated optics (only the production estimate). The set N photos (parked, unspent,
  `project/decisions.md:197-204`): reopening them is a no-print route to D3, but it needs the edge registration code.
- Monte Carlo slope predictions beyond 50k photons, one seed.

## Files and reproduction

- `project/research/s3b-tops/s3b_probe_make.py`, `s3b_probe_read.py`: probe, `python3 … OUTDIR`, then
  `bambu-studio-cli --slice 0 --outputdir OUT FILE` from a scratch directory under /tmp.
- `project/research/s3b-tops/s3b_job_make.py`, `s3b_job_read.py`, `job_targets_draft.json`, `job_layout_draft.json`:
  draft job.
- `project/research/s3b-tops/slicing_summary.json`: compact G-code facts of both slices.
- `app/sims/s3b_top_methods.sim.ts`: `SIM_OUT=DIR npx vitest run -c sims/vitest.sims.config.ts sims/s3b_top_methods.sim.ts`
  (about 3 min on 4 cores). `SLAB=0.6` gives the sensitivity arm; `JOB=…/job_targets_draft.json` gives
  `job_predictions_draft.json`. Outputs: `top_methods_predictions.json`, `top_methods_predictions_slab06.json`.

## Implementation notes (Dec 17)

Flag-gated wiring on `?toprecipe` (off by default; flag off is byte-identical in predictions and export). Lead decisions:

1. The flat-top column of the shipped table is pre-baked (`app/src/assets/generic_top_lin.json`, drift test `app/tests/unit/topColumn.test.ts`), because adding-doubling must stay out of the bundle. Custom sets and v1-calibrated tables get no column, so the flag changes nothing for them. Adding adding-doubling to the bundle or a worker is a stage 3B adoption question after the tops print.
2. The paint route has no inset (the 1.26 mm inset applies only to the modifier-slab route). Known effect: a one-layer rim of the top recipe on the outer loop of the wall's top layer (slice U8).
3. Thin roofs (less than the 5-layer top shell under the face, by a downward ray) keep R. The depth-aware choice of S is deferred; the thin-roof unit is descriptive only.
4. The export checklist line for the top recipe is deferred (`onTopReport` is logged only).

## Status note (Dec 23)

The draft job of section 5 is withdrawn before any photo and replaced by a flat print: `project/test-prints/s3b-flat-tops/PREREGISTRATION-2026-12-23.md`. Sections 1 to 4 (slicer facts, methods, predictions) stay valid. D1's continuity half, D2 and D4 move to the real-model confirmation of stage 3B.
