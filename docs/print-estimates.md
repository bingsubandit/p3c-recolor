# Print estimates (Dec 13 2026)

Time, grams per filament, layers and filament changes shown in the print summary and the export dialog. Code: `app/src/lib/printEstimate.ts` (model), `printSummary.ts` (wording). Reference: Bambu Studio CLI 02.09.02 slices of generated models, used as a black box (AGPL: facts only, no code). Honest evaluation: constants fitted on 16 slices and scored leave-one-model-out; three fresh models made after the constants were frozen scored once.

## Method

From the mesh of the export (`LoadedModel.positions/states`), the recipes and the printer template's project settings (nothing is invented; object settings of a model, such as a test plate's 100% infill, override).

- **Layers**: model height over layer height; the first layer has `initial_layer_print_height`.
- **Slicing**: the mesh is cut at the middle of every layer: area (Green's theorem), outline length per colour, colour changes on the outline ("junctions"), and the layers a painted top (bottom) face colours (`top_color_penetration_layers`, `bottom_color_penetration_layers`; a top face is one the export may paint, `topFaceRule.sliceOfNormal` below the wall band, to about 78.75 degrees from horizontal; a bottom face is its mirror image; a face colours every layer it spans plus the penetration layers). Slicing does not depend on the mixes, so the app slices once per model and re-estimates for each recipe change (`estimateFromGeometry`).
- **Grams**: per layer, walls = outline x (outer spacing + (loops - 1) x inner spacing) x layer height, with line spacing w - h(1 - pi/4) (Slic3r flow model; `outer_wall_line_width`, `inner_wall_line_width`); solid layers where the area is not covered by the next `top_shell_layers` (`bottom_shell_layers`) layers; the rest is `sparse_infill_density` of the interior. Walls along the borders between two different mixes inside the model are added (both regions print their walls): a colour change on the outline runs in min(2A/P, P / number of changes) (hydraulic radius, no further than the colour runs are long). Each volume is split over the components by the recipe ratios, times `filament_flow_ratio` and `filament_density` of the head. Waste: `wasteMm3` per change, charged to the filament changed into.
- **Changes**: the filaments of a layer are the components of every colour that shows in it. Mixed colours print bottom to top in ascending slot order (sub-layers), a layer may start with the filament the previous one ended with. The cheapest order over all layers is found by dynamic programming (`switchesOf`); Studio's order minimises flush volume and is sometimes costlier.
- **Time**: prepare + sum over layers of max(k x t_layer, `slow_down_layer_time`) + changes x t_change + passes x t_pass. t_layer = per line kind volume over min(speed x spacing x height, `filament_max_volumetric_speed`); each component of a mixed colour is its own pass over the same paths, so it takes max(path time at the feed rate, its volume share over the flow limit). First layer: `initial_layer_speed`, `initial_layer_infill_speed`, `initial_layer_line_width`.

## Constants and sources

| constant           | value                 | source                                                                                                       |
| ------------------ | --------------------- | ------------------------------------------------------------------------------------------------------------ |
| prepare time       | 435 s                 | total minus model time in all 20 slices (435.0 +- 0.5): the start G-code                                     |
| minimum layer time | 8 s                   | template `slow_down_layer_time`; a free fit gave 8.1                                                         |
| extrude scale k    | 1.319                 | fit (accelerations, corners, seams)                                                                          |
| change time        | 7.99 s                | fit (nozzle swap, flush, tower wipe); the template's load + unload times (15 + 28 s) do not apply to the P3C |
| pass time          | 0.774 s               | fit (travel and retraction per sub-layer pass)                                                               |
| waste per change   | 20.2 mm3              | fit on grams; the slices' prime tower volume is 19.6 mm3 per layer and slot, measured separately             |
| error bands        | time 20 %, grams 20 % | 90th percentile of the held-out errors (17 %, 16 %), rounded up to 5 %                                       |

Refit: `app/scripts/estimate_models.ts` (writes the models), `estimate_slice.py` (CLI), `estimate_dump.ts`, `estimate_fit.py` (writes `app/tests/fixtures/estimate_cli.json`). Fit and held-out errors in that file.

## Results (Studio CLI total time and weight; fit = in-sample, held-out = leave-one-model-out)

Time: median 6.6 %, 90th percentile 17 %, worst 26 % (cube_obj_60_one, the only large single-colour model). Grams: median 2.1 %, 90th percentile 16 %, worst 17 %. Per filament (in-sample waste): median 8.5 %, 90th 26 %, worst 40 %. Filament changes: within 1 % on most models; 12 % fewer on painted_cube (Studio does not find the cheapest order). The 64-tile file Studio reports as 89 min and 16.42 g: 82 min (7.7 % low), 16.37 g.

Fresh models (made after the constants were frozen, scored once): time -2.0 %, +1.6 %, -10.2 %; grams +4.0 %, +9.3 %, -10.8 %.

Held out (Dec 24): five app exports of models not used before, with the app's own mixes, sliced once; time / grams against Studio: lighthouse (8 colours) 331 min: -9 % / -7 %; painted cube (3) 71 min: +2 % / +6 %; vertex-colour sphere 28 mm (3) 99 min: -2 % / +2 %; sphere 90 mm (16) 814 min: +3 % / +5 %; cube 70 mm (6) 700 min: -16 % / -10 %. Nothing was tuned on them. With the three fresh models that is 8 slices no constant was fitted on: time median 2.5 %, worst 16 %; grams median 6.5 %, worst 11 %.

So the app shows one value with "≈" (time to 5 minutes, whole grams), and the export page says "Against Studio: time up to 16% off, weight up to 22%": the worst time is the 70 mm cube above, the worst weight is from the later slices of several objects (painted cubes and examples, Dec 26: time -13 to +11 %, grams -7 to +22 %, `project/research/multi-object.md`). The 20 % band is only used to say whether a figure typed from Studio is unusual.

Top-face rule (Dec 31): the estimate counted tops and bottoms only within 30 degrees of horizontal and now uses the export's rule. Rescored on the 19 committed slices with no shipped constant changed, today's code before / after (leave-one-model-out for the 16, the 3 fresh models as they are): time median 4.8 / 4.8 %, 90th percentile 17.2 / 17.1 %, worst 26.7 / 26.8 %; grams median 3.3 / 3.7 %, 90th 15.0 / 15.0 %, worst 19.6 / 19.7 %; fresh time -3.3, +2.8, -9.5 / -3.4, +2.7, -9.2 %; fresh grams +5.9, +11.2, -8.9 / +5.7, +11.0, -8.6 %. The slices hold few sloped faces, so this shows no harm rather than a gain.

Known gaps: models with many tiny colour patches (interface walls capped by the run length), short-line slowdowns (tile plates run 8 to 12 % faster than Studio), per-object settings inside a loaded 3MF are ignored, infill pattern speed is not modelled, 1M-triangle models slice in seconds on the main thread (a worker is the next step).
