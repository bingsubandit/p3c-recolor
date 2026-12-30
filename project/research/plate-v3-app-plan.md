# Calibration plate v3 in the app: staged implementation plan

> Superseded by [the tracker](../tracker.md): open work is listed only there, and the workstreams below that were not built are dropped from this plan. First calibration uses the calibration card. Kept for history.

_P3C Recolor, 2026-12-03. Planning only: no app code changed. Repo `/home/claude/fs-app` (app in `app/`). This plan is written for independent Sonnet agents: each workstream (WS) lists its files, the interfaces it owns or consumes, its acceptance tests and its risks. Interfaces that cross workstreams are fixed up front in WS0, so the later workstreams can run in parallel._

Sources:

- `research/calibration-print-design.md`, mainly §2 (forward models), §4 (plate) and §5 (what the app must change);
- `calibration/P3C calibration plate v3 (draft) - legend.md`;
- `calibration/generators/calplate_v3_make.py`;
- `research/joint-fit/README.md`;
- `research/tk-blind-test.md`;
- `docs/goals.md`.

Reference code for the ports:

- `research/calibration-print-design-scripts/cpk.py`: the reciprocal kernel with flat-top mode, core, ψ and HG _g_;
- `research/calibration-print-design-scripts/mdl.py`: dose and dispersal materials, parameter layout and priors;
- `research/joint-fit/scripts/kern.py`: `top`, the K|W half-base wedge kernel, and `wallp`;
- `calibration/wedge-results/m2.py`: the p30 statistic.

---

## 0. Summary

- **Approach.** Add v3 as a **second calibration path beside the current one**. Do not rewrite the current path.
  - The banded and old nub plates keep `print.ts`, `measure.ts`, `observations.ts`, `calibrate.ts::fitAll` and the legacy `mc.ts` kernel. All of these stay unchanged, and so do their tests.
  - The v3 path gets new modules:
    - `calibration/v3/*`: plate, layout, camera, measurement, observations;
    - `lightmodel/v2/*`: reciprocal kernel with gradients, materials, backings;
    - `calibration/fitv2/*`: damped Gauss–Newton fit.
  - It touches the shared code at a few defined seams: `photoQuality.ts`, `library.ts`, `sets.ts`, `store.ts`, `bake.ts`, `export3mf.ts`, `CalibrationDialog.tsx` and `PhotoMarker.tsx`.
- **What makes in-browser fitting fast enough.** Two choices:

  1. **Gradients from the same Monte Carlo run.** A likelihood-ratio (score-function) derivative gives every μt, albedo, Ri, cavity and _g_ derivative alongside the value. Finite differences are used only for the 4 stack-geometry terms (doses and dispersal). One Gauss–Newton (GN) iteration then costs about 1.5 forward evaluations instead of about 50.
  2. **The reciprocal estimator,** which is 3–9× less noisy, so fewer photons are needed.

  Estimate: about 1–3 min on 4 workers for the full plate, including the structure comparison (§3, WS7).

- **The black patch goes behind a flag,** `blackModel: 'patch' | 'physical'`:
  - The default stays `'patch'`.
  - Each calibration fits both models and picks one with a rule written down beforehand: leave-units-out CV on the user's own plate.
  - The shipped default changes only after the benchmark has scored the locked sets once with both settings.
  - Separately, the patch is **keyed to opacity**, so it never applies to a translucent black (tk-blind-test). That decision was informed by the TK print, which is therefore no longer held out for it (§2.7).
- **Transparent filaments.** The fixed mirror `rback` becomes a **physical backing chain**: wall loops, then a cavity or homogenised infill, then a far wall, then whatever lies beyond.
  - v3 towers (3 walls over a 0 % infill cavity) identify the cavity form.
  - The infill form needs data v3 does not contain. It gets a small optional geometry-probe print (WS14) and stays behind a flag until then.
- **Honest evaluation.** The first v3 photos are scored against the **pre-registered predictions** (`calv3_predictions.json`) with frozen measurement code, **before any v3 fit runs** (gate G1). Only after that do the v3 photos become fitting data.

---

## 1. Where the app is today (what v3 has to fit around)

| Area        | File(s)                                                                    | Today                                                                                                                                                                       | v3 needs                                                                                                                                                                           |
| ----------- | -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Plate       | `calibration/print.ts`, `strip.ts`                                         | 2-row round nubs, banded K/W; recipes from `INTERIOR` / `genericInterior` / `newFilamentsInterior`; one painted mesh or parts with **one** settings map (`BANDED_SETTINGS`) | 20 prismatic units + pins + wedge strip; **per-part settings** (tower vs solid); project overrides (sub-layer mode, prime tower position)                                          |
| Export      | `textured/export3mf.ts` (`raw.parts`, `raw.settings`), `threemf/export.ts` | settings written on the object and on every part                                                                                                                            | per-part settings map; object settings; `enable_mixed_color_sublayer`, `wipe_tower_x/y`                                                                                            |
| Measurement | `calibration/measure.ts`                                                   | clicks first and last nub per row; median patch; row K/W or per-nub band normalisation to fixed bases (0.85 / 0.022)                                                        | camera model per photo; 6 boxes per unit in F; tops, roofs, pins and base in T; wedge; p30 statistic; **raw readings + reference readings kept** (the fit predicts the references) |
| Quality     | `calibration/photoQuality.ts`                                              | checks driven by `rowGeometry` (STRIP nub geometry)                                                                                                                         | the same checks driven by a generic feature list; new v3 checks                                                                                                                    |
| Observation | `lightmodel/calibrate.ts::Observation`                                     | `{slots, ratios, angle, measuredLin}`                                                                                                                                       | geometry (θ, ψ, depth, backing, photo, mode), raw and refs, σ, unit id                                                                                                             |
| Kernel      | `lightmodel/mc.ts::reflectSlope`                                           | forward cone tally, staircase only, `core` arg unused by `predict`, isotropic                                                                                               | reciprocal; staircase **and** flat top; ψ tilt; HG _g_; z-dependent core; backing chain; LR gradients                                                                              |
| Model       | `lightmodel/model.ts`                                                      | `{filaments, rback, ri, layer, depth}`, patch `effectiveRatios`                                                                                                             | ModelV2: + _g_, dose and dispersal, `blackModel` flag, interior model, family tag                                                                                                  |
| Fit         | `lightmodel/calibrate.ts::fitCore`, `calibration/fit.ts`, `fit.worker.ts`  | coordinate search on μt, albedo re-inverted from the solo wall                                                                                                              | LM-damped GN over all parameters with priors and per-photo nuisance terms; worker pool                                                                                             |
| Persistence | `calibration/library.ts`, `sets.ts`, `store.ts`                            | per-filament `{mut, alb, base}`; shared `{rback, ri, layer, depth, roofWeight}`                                                                                             | per-filament _g_; versioned shared terms (family, black model and params, interior); compatibility rules                                                                           |
| Consumers   | `lightmodel/bake.ts`, `bakeCore.ts`, `optimizer.ts`                        | tables at 90/60/30/10°, roof weight, `effectiveAngle` flat proxy                                                                                                            | ModelV2 bakes with the v2 kernel; true flat-top column; print-geometry key for translucent sets                                                                                    |

Tests: vitest (`npm test`; MC-heavy tests in `src/lib/lightmodel` and `src/lib/calibration` run under `npm run test:mc` and are excluded from coverage), component tests in `tests/component` (jsdom), Playwright in `e2e/`, benchmark `npm run bench` (`tools/bench.py`, `--check` gate). Sudsy hooks format and lint every edit, so agents should not hand-format.

---

## 2. Design decisions (binding for all workstreams)

### 2.1 Two paths, one dialog

- `CalibrationDialog` gets a plate selector: **v3 (two photos)**, **banded nubs (one photo)** and **old design**.
- v3 becomes the default only when G2 passes (§4). Until then it is labelled "beta".
- The old paths share no new code except:
  - the generalised `photoQuality` adapter, which must reproduce today's issue lists exactly;
  - library versioning (§2.6).

### 2.2 Observations keep raw readings; the fit predicts the references

Today `normalizeLin` maps readings onto fixed model values (`DEFAULT_WHITE_BASE` 0.85, `DEFAULT_BLACK_BASE`). For v3, each observation stores:

- its raw decoded-linear reading;
- the raw readings of its local K and W references;
- the **geometry of those references**.

The observation function (WS7) predicts the sample _and_ its references with the same model and camera, then compares on the same footing:

```
q_meas = (raw_x − raw_K) / (raw_W − raw_K)                        (per channel)
q_pred = (h(R_x+s_o) − h(R_K+s_oK)) / (h(R_W+s_oW) − h(R_K+s_oK))
v_meas = R_K + q_meas·(R_W − R_K)     v_pred = R_K + q_pred·(R_W − R_K)
residual = (Lab(v_pred) − Lab(v_meas)) / σ_feature
```

- `h` is the per-photo tone curve: identity for RAW, otherwise `x^γ_p`.
- `s_o` is a per-photo additive sheen per orientation class.
- `R_K` and `R_W` are model predictions for the bare-core references in the same orientation (or for the wedge base halves).

Consequences:

- Exposure and white balance (per-channel gain) and flare (offset) cancel exactly under two-point normalisation. They are still parameters (§2.5), but they matter only for features normalised with a single point or a fallback.
- The absolute level is anchored by one prior: bare W face at 90° ≈ `WHITE_LEVEL` 0.85, the app's white-normalised convention. Tables therefore keep their scale.
- A translucent K reference (TK in slot 4) needs no special case: its prediction includes its translucency. The plate generator still prefers an opaque black for references when one exists (§2.8).

### 2.3 Geometry descriptor

Every predicted surface is described by one `ObsGeometry`:

- θ: face angle to horizontal (90 wall, 45 roof, 0 flat);
- ψ: camera tilt from the face normal in the cross-section plane;
- depth of the recipe region;
- layer height;
- a `Backing` chain (what lies behind);
- an optional sample window (in z for faces, or in x relative to a lateral K|W boundary for tops);
- the photo it was seen in.

The kernel, the observation builder, the plate layout and the bake all use the same descriptor. WS0 defines it.

### 2.4 Kernel v2 is new code, and the legacy kernel stays bit-identical

- `mc.ts::reflectSlope` keeps its parity test (`parity.test.ts` vs `reference/mc/reference_outputs.json`). v1 models keep baking with it.
- `lightmodel/v2/kernel.ts` is a port of `cpk.py::run`, extended with:
  - a backing chain;
  - a z-dependent core;
  - a lateral backing boundary for tops (`kern.py::top`);
  - gradient tallies.

### 2.5 Parameters and nuisance terms

Parameter layout, generalised from `mdl.py`. For `F` filaments and `P` photos:

| Block                                                 | Count | Transform         | Prior (sd)                       | Notes                                                                            |
| ----------------------------------------------------- | ----- | ----------------- | -------------------------------- | -------------------------------------------------------------------------------- |
| log μt per filament × channel                         | 3F    | log               | library or hex-TD prior, 0.7     | LR gradient                                                                      |
| logit albedo per filament × channel                   | 3F    | logit             | library or hex-TD inversion, 1.5 | LR gradient; no re-inversion in v2                                               |
| _g_ per filament                                      | F     | clamp [−0.3, 0.8] | 0, 0.25                          | flag `fitG` (joint-fit found _g_ ≈ 0; off by default)                            |
| Ri                                                    | 1     | logit             | 0.6, 0.15                        | LR                                                                               |
| interior: `rback` (mirror) **or** cavity terms        | 1–2   | logit             | 0.93, 0.08                       | flag `interior: 'mirror' \| 'cavity'`                                            |
| dK, dC (mm per layer visit)                           | 2     | softplus          | 0.002, 0.004                     | only with `blackModel: 'physical'`; FD with common random numbers (CRN)          |
| hW, hC (dispersal)                                    | 2     | logit             | 0.1 / 0.3, 0.3                   | same                                                                             |
| γ per photo                                           | P     | log               | 1, 0.1                           | fixed at 1 for RAW (WS13) or with the ladder; otherwise free, **with a warning** |
| gain per photo × channel                              | 3P    | log               | 1, 0.2                           | cancels for two-point features; constrains the fallbacks                         |
| offset per photo × channel                            | 3P    | –                 | 0, 0.01                          | same                                                                             |
| sheen per photo × orientation class (wall, roof, top) | 3P    | –                 | 0, 0.02                          | additive radiance                                                                |
| paper reflectance under the plate (T photo)           | 1     | logit             | 0.9, 0.05                        | the wedge W half is translucent over whatever lies below                         |

- Filaments outside a `free` set (calibrated earlier, "new filaments only" mode) are fixed. Their library values enter as constants.
- Count for CMYKW, 2 photos, physical black model: 30 + 1 + 1 + 4 + 2 + 12 + 6 + 1 = **57** parameters against about 160 observations × 3 Lab components.

### 2.6 Model family and the library

- Optics fitted with the v2 kernel and a physical interior are **not interchangeable** with v1 optics fitted with the mirror `rback` and the forward estimator.
- Library entries therefore get `family: 'v1' | 'v2'`, and `SharedTerms` are stored per family.
- A set's model is v2 only when every **calibrated** filament in it has a v2 entry. Uncalibrated filaments are filled from the hex+TD prior, which family-converts trivially.
- Otherwise the whole set uses v1.
- "New filaments only" with v3 requires the other filaments to have v2 entries. If they do not, the dialog proposes the full v3 plate and says why.

### 2.7 The black model, the opacity key, and honesty

| Setting                         | Behaviour                                                                               |
| ------------------------------- | --------------------------------------------------------------------------------------- |
| `blackModel: 'patch'` (default) | `effectiveRatios` as today, but applied only to filaments with the **opaque-dark** role |
| `blackModel: 'physical'`        | dose and dispersal materials (`mdl.py::materials`); no patch                            |

**Opaque-dark role.**

- Today `filaments.ts::filamentRoles` sets `dark` for the darkest filament with L* < 25, or by the `opaqueDark` override.
- New rule: `dark` additionally requires **opacity**. Opacity means the hiding contrast of a 1.2 mm wall over a K vs a W backing is below 2 ΔE00.
- Opacity is computed from the calibrated optics when they exist. Before calibration it comes from the TD: dark and TD > 2.5 mm counts as translucent.
- This is a physical definition, not a fitted threshold. The UI override stays.
- **Disclosure:** the TK blind test (a locked test set) motivated this change. Record in the commit and in `docs/goals.md` that the TK prints are no longer held out for the question "should the patch apply to a translucent black".

**Per-calibration selection (WS8).**

- Fit both models, then compare their **linearised leave-units-out CV** on the user's plate.
- `physical` is chosen if:
  - its CV median ΔE00 on black-in-colour units is ≤ that of `patch`; **and**
  - its overall CV median is not worse by more than 0.3.
- The rule is written in code and in the plan before any real v3 photo is fitted.
- The diagnostic shows both numbers.

**Shipped default.**

- `optimizer.ts`'s `blackInColors` rule is another band-aid and is not touched here.
- The benchmark already reports with and without each band-aid. It gains a `blackModel` axis (WS12).

### 2.8 Plates for any filament set

- The v3 recipes in the legend are CMYKW-specific. WS1 adds a role-based generic selection; CMYKW reproduces the legend list exactly.
- Reference filaments:
  - K ref: the opaque-dark filament if there is one, otherwise the darkest filament, marked `refTranslucent`;
  - W ref: the white-role filament.
- Wedge strip: every filament except the K-ref filament. A translucent dark filament **is** included, as in the TK tests. Groups are 40 mm wide, so a second strip row (y 64–80, the reserved ladder area) is used when there are more than 4 groups.

---

## 3. Fit runtime budget (why it fits in a browser)

Cost of the legacy kernel, measured: a full bake is 386 CPU-s for 22 860 channel-predictions at 4000 photons, so about **17 ms per channel-prediction** (≈ 4.2 µs per photon).

Distinct predictions on the v3 plate:

| Photo      | Predictions                                  |
| ---------- | -------------------------------------------- |
| F          | 20 units × (wall, skin/K, skin/W, roof) = 80 |
| T          | 20 × (top, roof) = 40                        |
| Wedge      | (groups × 4 tiles × 2 halves) = 32           |
| References | per orientation class, not per unit: about 8 |

That is about **160 predictions × 3 channels = 480 channel-predictions**.

| Step                                                                                  | Cost (single thread)     | 4 workers |
| ------------------------------------------------------------------------------------- | ------------------------ | --------- |
| One value + LR-gradient pass at 4000 reciprocal photons (≈ 12–20k forward-equivalent) | 480 × 17 ms × 1.5 ≈ 12 s | ≈ 3.5 s   |
| FD for dK, dC, hW, hC on the affected K-mix observations (≈ 50)                       | 4 × 50 × 17 ms ≈ 3.5 s   | ≈ 1 s     |
| LM: about 10 iterations + about 5 rejected steps                                      | ≈ 15 passes              | ≈ 70 s    |
| Second structure (patch vs physical), warm-started, about 5 iterations                |                          | ≈ 25 s    |
| Final re-score at 3× photons with independent seeds                                   |                          | ≈ 10 s    |

**Total ≈ 2 min.** Flat W-rich slabs scatter longer, so WS2 measures µs per photon per geometry and WS7 gates on a work counter rather than on wall time.

---

## 4. Stages, gates and dependency order

```
Stage 0   WS0 contracts (types only)
             │
Stage 1   ┌──┴───────────────┬────────────────────┬──────────────┐
          WS1 plate+export   WS2 kernel v2        WS3 layout,     WS13 RAW input
          (+legend)          (+LR gradients)      camera, measure, (optional)
                                                  quality adapter
             │                  │                    │
Stage 2      │               WS4 model v2 ──────┐    │
             └───────┬──────────(materials,     │    │
                     │           backings)      │    │
                  WS5 observation builder ◄─────┼────┘
                  WS6 synthetic photo renderer (tests)
                     │                          │
   Gate G1 (real photos): pre-registered predictions scored with frozen WS3/WS5 code, no fitting
                     │                          │
Stage 3           WS7 GN fit engine ◄───────────┘
                     │
Stage 4           WS8 structure selection + diagnostics      WS9 library/sets/store v2
                     │                                          │
Stage 5           WS10 consumers (bake, flat top, print geometry)   WS11 UI (dialog, marker)
                     │                                          │
                  WS14 geometry-probe print (optional, transparent sets)
Stage 6           WS12 e2e, benchmark, evaluation protocol
   Gate G2: v3 default when WS12 acceptance passes
```

**What can run in parallel:**

- WS1, WS2, WS3 and WS13 right after WS0;
- WS4 alongside WS5 and WS6;
- WS9 from Stage 3 on: it only needs the WS0 types and the ModelV2 JSON;
- WS10 and WS11 in parallel.

**Gates:**

- **G1 (honesty).** Before anyone fits v3 photos:

  - freeze the measurement parameters (box positions from legend §4.2, the p30 statistic and the click scheme) in a commit;
  - score `data/measurements/calv3_predictions.json` against the first real photos;
  - publish the result as it comes out.

  Only bug fixes may change measurement code after that, and each must be listed in the report.

- **G2 (default switch).** All WS12 acceptance criteria pass; Maia approves.

---

## 5. Workstreams

Conventions:

- Paths are relative to `app/src/lib/` unless they start with `app/`, `tests/`, `e2e/` or `tools/`.
- "MC test" means a test under `lightmodel/` or `calibration/` (it runs in `test:mc`). Keep each test under about 20 s with small photon counts.

---

### WS0: Contracts (types only)

**Goal.** Fix every cross-workstream interface so WS1–WS13 can proceed independently. No logic beyond tiny pure helpers.

**Files (new):**

- `calibration/v3/types.ts`
- `lightmodel/v2/types.ts`
- `calibration/fitv2/types.ts`

**Interfaces** (abbreviated; the agent writes them fully, with doc comments):

```ts
// lightmodel/v2/types.ts
export type Backing =
  | { kind: 'mirror'; r?: number } // legacy Rb (r undefined = model.interior.rback)
  | { kind: 'escape' } // nothing behind (photons leave)
  | { kind: 'lambert'; r: number } // paper / bed under a top-down slab
  | { kind: 'solid'; material: MaterialRef; thickness: number; then: Backing }
  | {
      kind: 'cavity';
      gap: number;
      farWall: { recipe: RecipeRef; depth: number };
      then: Backing;
    }
  | {
      kind: 'infill';
      density: number;
      recipe: RecipeRef;
      thickness: number;
      then: Backing;
    };
export interface ZCore {
  zSplit: number;
  below: Backing;
  above: Backing;
} // skin columns: K core below 3.5, W above
export interface ObsGeometry {
  mode: 'face' | 'top' | 'transmit';
  theta: number; // 90 wall, 45 roof, 0 flat (mode 'top' implies 0)
  psi: number; // camera tilt from the face normal, deg, in the cross-section plane
  depth: number; // recipe thickness, mm (skin 0.42·n, wall loops·lineWidth, top shell, wedge t)
  layer: number; // layer height, mm
  backing: Backing | ZCore;
  window?:
    | { z0: number; z1: number }
    | { x0: number; x1: number; xEdge: number; left: Backing; right: Backing };
}
export type RecipeRef = { comps: number[]; ratios: number[] }; // 0-based filament indices
export type MaterialRef = number; // 0-based filament index
export type BlackModel = 'patch' | 'physical';
export interface ModelV2 {
  family: 'v2';
  filaments: { mut: RGB; alb: RGB; g?: number }[];
  ri: number;
  interior: { kind: 'mirror'; rback: number } | { kind: 'cavity' }; // 'cavity' = physical backings
  layer: number;
  depth: number; // defaults for table bakes (wall loops·lineWidth)
  blackModel: BlackModel;
  black?: { dK: number; dC: number; hW: number; hC: number };
  measuredBase?: RGB[];
  dark?: number[];
  white?: number[];
  photons?: number; // estimator settings
}
export interface Prediction {
  value: RGB;
  grad?: GradTally[];
} // grad per channel: sparse map param-key -> d value
```

```ts
// calibration/v3/types.ts
export type FeatureKind =
  | 'wall'
  | 'skinK'
  | 'skinW'
  | 'roofF'
  | 'roofT'
  | 'top'
  | 'refK'
  | 'refW'
  | 'pinMid'
  | 'pinLow'
  | 'baseK'
  | 'wedgeK'
  | 'wedgeW';
export type PhotoId = 'F' | 'T' | 'B';
export interface UnitSpec {
  index: number;
  label: string;
  recipe: Recipe /*1-based slots*/;
  slot: number;
  x0: number;
}
export interface PlateV3Plan {
  version: 3;
  units: UnitSpec[];
  wedge: WedgeGroup[];
  refK: number;
  refW: number;
  refTranslucent: boolean;
  skin: number;
  geometry: PlateGeometry;
  assignments: ColorAssignment[];
  available: number[];
  only?: number[];
}
export interface FeatureBox {
  feature: FeatureKind;
  unit?: number;
  group?: number;
  tile?: number;
  photo: PhotoId;
  corners3d: [V3, V3, V3, V3];
  stat: 'median' | 'p30';
  refs?: { k: string; w: string } /*feature ids*/;
}
export interface CameraModel {
  kind: 'dlt';
  P: number[] /*3x4*/;
  rmsPx: number;
}
export interface RawReading {
  id: string;
  lin: RGB;
  n: number;
  clipFrac: number;
  crushFrac: number;
  spread: number;
}
export interface ObservationV2 {
  id: string;
  unit?: number;
  feature: FeatureKind;
  photo: PhotoId;
  recipe: RecipeRef;
  geometry: ObsGeometry;
  raw: RGB;
  ref: {
    k: { raw: RGB; geometry: ObsGeometry; recipe: RecipeRef };
    w: { raw: RGB; geometry: ObsGeometry; recipe: RecipeRef };
  } | null;
  orient: 'wall' | 'roof' | 'top';
  sigma: number;
  warnings: string[];
}
```

```ts
// calibration/fitv2/types.ts
export interface FitV2Options {
  free?: number[];
  blackModel: BlackModel | 'select';
  fitG?: boolean;
  interior?: 'mirror' | 'cavity';
  raw?: Partial<Record<PhotoId, boolean>>;
  photons?: number;
  maxIter?: number;
  workers?: number;
  signal?: AbortSignal;
  onProgress?: (p: FitProgress) => void;
}
export interface FitV2Result {
  model: ModelV2;
  nuisance: Record<string, number>;
  posteriorSd: Record<string, number>;
  residuals: { id: string; dE00: number; dE76: number }[];
  cv?: CvReport;
  selection?: SelectionReport;
  warnings: string[];
  work: { photonSteps: number; passes: number };
}
```

**Acceptance.** `tsc -b` passes. A `types.test.ts` instantiates one of each union member (a compile-time check).

**Risks.**

- Too much detail here forces churn later. Keep it to fields that other workstreams consume.
- The agent owning a downstream workstream may extend a type, but never change the meaning of a field.

---

### WS1: v3 plate generator, export and legend

**Goal.**

- Port `calplate_v3_make.py` so the app generates the v3 plate for any filament set, as `planCalibration` does today.
- CMYKW output must match the Python generator part for part.

**Files.**

- New:
  - `calibration/v3/plate.ts`: constants, recipe selection, unit plan;
  - `calibration/v3/mesh.ts`: prisms, ear clipping, parts;
  - `calibration/v3/legend.ts`;
  - `calibration/v3/plate.test.ts`.
- Small helper: `mesh/prism.ts`, or exports from `strip.ts`'s `Soup`.
- Edit:
  - `textured/types.ts`: per-part `settings?`;
  - `textured/export3mf.ts`: write per-part settings and keep object settings;
  - `threemf/export.ts`: `ExportContext.projectOverrides?: Record<string, string | string[]>`, applied in `writeProject`.
- Fixture tooling: `tools/dump_calplate_v3.py` (imports the generator's geometry section and dumps a JSON of parts). Its output goes to `app/tests/fixtures/calplate_v3_parts.json`.

**Interfaces.**

- `planCalibrationV3(available = activeSlots(), opts: { only?: number[]; skin?: 0.42 | 0.84; units?: number }): PlateV3Plan`
- `buildCalibrationPrintV3(plan): Promise<StripResult-like { bytes, plan, model }>`
- `calibrationLegendV3Markdown(plan): string`
- `PlateGeometry` holds every constant from the generator:
  - UW 10.5, UD 8, PITCH 12, PINW 1.5;
  - Z_K0 1, Z_K1 3.5, Z_W1 8, Z_RF 12, Z_TOP 16;
  - TILE 8, SD 16, SBASE 1.2, STEPS;
  - base and strip positions;
  - the derived feature coordinates, consumed by WS3.

**Recipe selection (generic).**

- **CMYKW** (roles C, M, Y colours, K opaque-dark, W white) returns the 20 legend units exactly, in legend order.
- **Other sets**, in priority order, truncated to `units` (default: what fits the bed width, `floor((bedX − 14.5)/12)`):
  1. solos of all filaments;
  2. dark-in-each-colour at 5 % and 20 %;
  3. dark-in-white at 10 % and 40 %;
  4. one colour + dark + white 3-mix (40/10/50);
  5. tints: colour 40 + colour 10 + W 50, two colours 25/25 + W 50, colour 5 + W 95;
  6. colour pairs and triples (25/25/50, 20/60/20, 25/75), cycling through the colour combinations.
- **Without a dark filament,** steps 2–4 drop out. **Without white,** steps 3 and 5 drop out.
- **`only`:** keep units containing a new filament, plus solos of the references.
- Recipes with 5 % components are allowed (sub-layer mode). The plan asserts `enable_mixed_color_sublayer = 1`, and the legend says to leave it on.
- The mixed-slot count must be ≤ the printer's mixed capacity; otherwise drop from the tail.

**Geometry and settings,** as in the generator:

- per-unit stepped K and W cores, skins, and a tower prism (profile y–z extruded along x);
- 21 pins, the row base and the strip bases;
- wedge tiles for each wedge group.

| Parts       | Settings                                                                                     |
| ----------- | -------------------------------------------------------------------------------------------- |
| object      | `layer_height 0.2`, shells 20/20, shell thickness 0, `sparse_infill_density 100%`, `zig-zag` |
| solid parts | shells 20/20                                                                                 |
| tower parts | `wall_loops 3`, `sparse_infill_density 0%`, shells 5/5                                       |

Project overrides: `enable_mixed_color_sublayer 1`, `enable_prime_tower 1`, `wipe_tower_x/y` (98, 120 on the P3C; for other printers, behind the strip and clear of the ladder area).

**Placement.** Python bed coordinates are absolute (256 mm bed). Convert with `bedCenter()` and check that the extent fits `printable_area`.

**Acceptance tests** (`calibration/v3/plate.test.ts`, not MC):

1. **CMYKW parity with Python:**
   - 140 parts;
   - names, extruders (after the slot map) and kind (solid or tower) equal to `calplate_v3_parts.json`;
   - each part's AABB within 1e-3 mm;
   - mixed slots 6–20 with `filament_mixed_components` and `filament_mixed_sublayer_ratios` strings identical to the generator's.
2. **Mesh validity:** every part is closed and outward-oriented (positive signed volume), with no degenerate triangles; `tools/check_3mf.py` passes on the bytes (run in a node test only if python is present, otherwise skipped with a note).
3. **3mf content:**
   - `model_settings.config` has per-part tower settings on exactly the 20 tower parts and shell-20 settings on all others;
   - the project has `enable_mixed_color_sublayer = 1` and the wipe tower position.
4. **Generic sets:**
   - CMY+W: no K mixes; the K ref falls back to the darkest filament with `refTranslucent: true` if it is not opaque;
   - a 7-filament set truncates to the bed;
   - `only: [6]` keeps only units containing slot 6.
5. **Skin fallback:** `skin: 0.84` steps the cores back by 0.84 and changes the geometry depth exposed to WS3 and WS5.
6. **Legend:** lists every unit with its x range and recipe, the photo instructions (F, T), RAW advice, "lay the plate on white paper for the T photo" (§5 WS3), and the per-part checks.

**Risks.**

- Bambu may rewrite 5 % recipes on load: copy the legend warning.
- Per-part metadata keys may be ignored by the slicer version: the parity test covers the file, not the slicer. Add a manual slice check to the WS12 checklist.
- The ear clipper and float rounding must match the Python welding (4 decimals) for the parity test. Compare AABBs, not vertex lists.
- Other printers: the prime tower may collide with the strip. Check the tower AABB against all parts and fail loudly.

---

### WS2: Light-transport kernel v2 (reciprocal, flat top, backings, ψ, _g_, gradients)

**Goal.** A new kernel that predicts every v3 feature and returns its value **and** its derivatives from the same Monte Carlo run.

**Files.**

- New: `lightmodel/v2/kernel.ts`, `lightmodel/v2/kernel.test.ts` (MC test), `lightmodel/v2/rng.ts` (or reuse `Rng` from `mc.ts`).
- Reference fixture: `tools/kernel_ref.py` (calls `cpk.py::run` and `kern.py::top` and `wallp` at a fixed grid, with high photon counts) → `app/tests/fixtures/kernel_v2_ref.json`.

**Interface.**

```ts
export interface KernelMaterials {
  mut: Float64Array;
  alb: Float64Array;
  g: Float64Array;
} // per material, one channel
export interface KernelInput {
  geometry: ObsGeometry; // resolved: backings reference material indices
  stack: { mat: Int32Array; zend: Float64Array }; // sub-layer stack (bottom→top), materials from WS4
  materials: KernelMaterials;
  ri: number;
  photons: number;
  seed: number;
  grad?: {
    mut: boolean;
    alb: boolean;
    g: boolean;
    ri: boolean;
    rback: boolean;
  };
}
export interface KernelOutput {
  value: number;
  dMut?: Float64Array;
  dAlb?: Float64Array;
  dG?: Float64Array;
  dRi?: number;
  dRback?: number;
  steps: number;
}
export function runKernel(inp: KernelInput): KernelOutput;
```

**Physics:**

- **Staircase face** (θ > 0) as in `cpk.py`:
  - the sub-layer stack fills depth < D;
  - then the backing chain along the depth axis;
  - `ZCore` picks the backing by the photon's z within the staircase (skin columns: K core below z 3.5, W above);
  - the sample window restricts the entry points in z (reciprocal estimator: entry uniformly in the window).
- **Flat top** (θ = 0):
  - depth = z downward;
  - the top shell consists of `depth/layer` layers, each with the sub-layer stack and its last-printed sub-layer on top;
  - then the backing.
  - A lateral window (`xEdge`, left and right backings) gives the K|W half-base wedge geometry of `kern.py::top`, with x as the lateral coordinate. Photons may cross the boundary, which covers lateral transport.
- **Transmit:** count bottom escapes, for the optional backlit photo B.
- **ψ:** the cone axis is tilted in the cross-section plane (`cpk.py`). Yaw is ignored. WS3 warns above 9°.
- **HG *g*** per material (`cpk.py::hg`).
- **Ri** at the outer surface and at cavity faces.
- **Cavity:** after the near wall, a free-flight gap of thickness `gap`, then the far wall (its own recipe stack and depth), then `then`.
  - This is a planar approximation: the side walls of the 10.5 mm tower are ignored. Document it, and quantify it in the WS14 or 3D check.
- **Infill:** a homogenised medium with μt_eff = φ·μt and the same albedo and _g_. Behind the flag `interior: 'cavity'` + `infill` (WS14).
- **Mirror:** the legacy `rback`, reflected **with** the pending collision (the fixed behaviour of commit 3de9d6f).

**Gradients (likelihood ratio / pathwise), per photon, accumulated as tally × score:**

- **μt of material m**, track-length form: `n_m/μ_m − ℓ_m`, where n_m is the number of real collisions in m and ℓ_m the path length in m.
  - The alternative null-collision form: accepted +1/μ_m, rejected −1/(μmax − μ_m). It needs no boundary tracing.
  - Implement the null-collision form first (exact and simple). Measure its variance against track length on two geometries, and keep the better one.
- **Albedo:** `n_m/alb_m`, pathwise through the weight.
- **Ri:** a reflection event contributes +1/Ri, a transmission −1/(1 − Ri). Same for the mirror R.
- ***g*:** `∂ log p_HG(cos; g)/∂g` at each scattering event in m.
- **μmax:** held fixed within a call. Callers pass the materials of the current iterate. The kernel sets μmax = max(60, max μ) and the gradients stay valid.
- **Roulette:** replace the hard `wt < 1e-4` break with unbiased Russian roulette (survival 0.1, weight ×10). The value is then unbiased and the gradient consistent.

**Performance:**

- typed arrays, no allocation inside the photon loop;
- per-photon reseeding as in `mc.ts`, which gives common random numbers across calls;
- report `steps` so WS7 can count work.

**Acceptance tests** (MC tests; photon counts chosen so each test runs in ≤ 20 s):

1. **Lossless:** albedo 1 and mirror R 1 give 1.000 ± 0.005 in face mode (θ = 90 and 45) and in top mode.
2. **Orientation:** a homogeneous thick solo gives the same value at θ = 90 and θ = 0 within 2 %.
3. **Reference parity:** matches `kernel_v2_ref.json` (`cpk.py` / `kern.py`, 200k photons) within 3σ of the combined MC error, at a minimum on:
   - wall over cavity at 90°;
   - skin 0.42 over K and over W cores;
   - roof at 45°, ψ = 30°;
   - flat top 1.0 mm over cavity;
   - wedge tiles 0.2 and 1.6 mm over the K|W half base, with sample boxes 1.7–4.0 mm from the edge.
4. **Gradient check:** for each gradient kind, LR gradient vs central FD with CRN on 3 geometries. Agreement within 3σ, with σ estimated from 8 seeds. Include a mixed stack (3 materials) and a cavity with a far wall.
5. **Legacy unchanged:** the existing `parity.test.ts` and `mc.test.ts` still pass. `mc.ts` is not edited.
6. **Throughput benchmark** (logged, not gated in CI): µs per photon for wall, skin, top and wedge geometries in node. Its result feeds §3.

**Risks.**

- **LR variance** for μt in long W paths (many null collisions). Mitigation: the track-length form, or more photons for gradient passes only.
- **Behaviour with ψ** and very oblique roofs (ψ 45° in T): validate with the lossless test at ψ 45°.
- **Planar cavity:** for very clear filaments the tower's side walls matter. Flag the planar cavity in diagnostics when the fitted transmission through the near wall exceeds 30 %.
- **A 2D kernel misses lateral bleed** between the bare and skin columns (1 mm from the column edge). Quantify it once with a slow 3D check (Python `bandmc.py`-style, outside CI). If the bias is > 1 %, add a calibrated factor per feature class, like `W_BLEED`, and document it as a band-aid with a removal condition.

---

### WS3: Photo layout, camera model, measurement and photo-quality adapter

**Goal.**

- Turn a front (F) and an overhead (T) photo plus a few clicks into raw readings for every v3 feature: 6 boxes per unit in F; tops, roofs, pins, base and wedge in T.
- Keep the existing photo-quality checks working, for both the old plates and v3.

**Files.**

- New:
  - `calibration/v3/layout.ts`: 3D feature boxes from `PlateGeometry`;
  - `calibration/v3/camera.ts`: DLT and projection;
  - `calibration/v3/measure.ts`: sampling, statistics, reference assignment;
  - `calibration/v3/wedge.ts`;
  - `calibration/v3/quality.ts`: v3 → feature-geometry adapter plus the v3-only checks;
  - tests for each.
- Edit: `calibration/photoQuality.ts`. Split `photoQuality(photo)` into `photoQualityFromFeatures(img, features, opts)`, plus the existing `photoQuality(photo)` wrapper built on `rowGeometry`. The old behaviour must stay byte-identical (the existing tests must pass unchanged).

**Layout** (plate coordinates, mm; boxes as 3D quads; from legend §"Probe unit" and design §4.2):

- **F photo, per unit:**
  - `refK` (left column, x 1–4.25, z 1.4–2.6);
  - `refW` (left column, z 5.0–7.0);
  - `skinK` and `skinW` (right column, x 6.25–9.5, same z);
  - `wall` (x 2–8.5, z 9.5–11.5);
  - `roofF` (the middle 40 % of the front roof face).
  - Plus `pinMid` and `pinLow` on the pins either side (pin front faces at y + 2, z 9.5–11.5 and 5–7), used only as a per-unit **vertical light ratio** (the role of the banded plate's `verticalCorrection`, per unit).
- **T photo, per unit:**
  - `top` (x 2–8.5, y 4.8–7.2, z 16);
  - `roofT` (roof projection);
  - W ref = the `pin` tops on both sides (z 16);
  - K ref = `baseK`, the base strip in front of the unit (y 9–13, z 1).
- **Wedge:** per group and tile, two boxes over the K and W halves: the middle third in x, 1.7–4.0 mm from the K|W edge, at z = 1.2 + t.
  - References: the bare tile's halves of the same group.
  - Statistic: `p30` (10–50th luminance percentile, `m2.py`).
- **Statistics:** median for walls, skins and refs (as today); p30 for tops, roofs and wedge tiles (glare).

**Camera** (`camera.ts`): `fitCamera(points: {px: Pt; world: V3}[]): CameraModel` (normalised DLT with ≥ 6 non-coplanar points, then a few Gauss–Newton refinement steps on reprojection error); `project(cam, V3): Pt`; `projectQuad`.

Click scheme (the UI in WS11 guides it):

| Photo | Clicks | Points                                                                                                                                                            |
| ----- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F     | 6      | outer front-face corners of unit 1 and unit 20 at z = 1 and z = 12 (4), and the roof ridge (y 4, z 16) at the left end of unit 1 and the right end of unit 20 (2) |
| T     | 10     | the 4 row-base corners (z 1), the outer top corners of pin 0 and pin 20 (z 16, 2), the 4 wedge-strip corners (z 1.2)                                              |

Markers are draggable. `rmsPx` is reported.

**Measurement API:**

```ts
export interface V3Photo {
  id: PhotoId;
  image: ImageLike;
  clicks: { px: Pt; world: V3 }[];
  raw?: boolean;
}
export function measureV3(
  plan: PlateV3Plan,
  photo: V3Photo,
): {
  camera: CameraModel;
  readings: RawReading[];
  features: FeatureBox[];
  issues: QualityIssue[];
};
```

- Each `RawReading` carries clip, crush and spread statistics for quality and σ.
- No normalisation happens here: WS5 pairs readings with references.

**Photo quality:**

- The adapter produces `NubGeom`-equivalent entries per unit (centre = the wall box; k and w = refK and refW; footprint = the projected unit outline), so every existing check runs:
  - cut-off;
  - low resolution;
  - clipped and crushed;
  - white balance;
  - processing;
  - blur;
  - glare;
  - uneven light (`diagnoseBands` on refK, refW and its halves);
  - lighting gradient;
  - low contrast;
  - no reference and fallback.
- New v3 checks:
  - `camera-fit` (reprojection RMS > 1.5 % of the unit pitch: warn; > 4 %: block, "click points off");
  - `yaw` > 9° (warn; F only);
  - `top-glare` (p30 vs p90 spread on tops and roofs);
  - `paper-under-plate` (the wedge bare W half reads far from the W pin: warn "lay the plate on white paper");
  - `wrong-photo` (F vs T swapped, judged from the camera elevation).

**Acceptance tests** (unit tests on synthetic images from WS6's renderer; until WS6 lands, use flat-colour quads drawn through a known DLT, so WS3 does not wait):

1. **Camera:** DLT from exact clicks recovers the projection (reprojection < 0.05 px). With 1 px click noise, box centres move < 0.5 mm in plate units.
2. **Box placement:** every projected box lies inside its intended feature, with ≥ 1 px margin, at 2400 px width for both F and T synthetic views, including 9° yaw.
3. **Readings:** constant-colour features read back exactly (median and p30). A specular stripe on a top is rejected by p30, which stays within 1 % of the true value.
4. **Vertical light ratio:** a synthetic vertical gradient of 5 % is recovered from the pins within 0.5 %.
5. **Quality, old paths:** every existing `photoQuality.test.ts` case passes unchanged (the refactor is a pure extraction).
6. **Quality, v3:** each new and each reused check fires on a synthetic photo built to trigger it, and stays silent on the clean photo.

**Risks.**

- **Click burden** (16 clicks across two photos). Mitigation: optional auto-snap (edge search near each click) as a follow-up; the overlay makes errors visible.
- **Parallax in T** between z 1 and z 16: the DLT handles it, provided the clicks span both heights.
- **Pins are 1.5 mm wide** (about 14 px at 2400 px over 250 mm). Use them only as a ratio (same geometry at two heights), never as an absolute white.
- **The surface under the plate** changes the translucent wedge readings. Instruct white paper, model the paper (WS7 nuisance) and check it (`paper-under-plate`).

---

### WS4: Model v2 (materials, black models, backings, prediction API)

**Goal.**

- Compose the kernel inputs from a ModelV2, a recipe and an `ObsGeometry`:
  - sub-layer stacks;
  - dose and dispersal materials;
  - the patch flag and the opacity role;
  - backings resolved to materials;
  - geometry from a print profile.
- Provide the `predictObs` and `predictRecipe` APIs used by the fit, the bake and the tests.

**Files.**

- New:
  - `lightmodel/v2/materials.ts`
  - `lightmodel/v2/backing.ts`
  - `lightmodel/v2/model.ts` (JSON I/O, conversion from v1)
  - `lightmodel/v2/predict.ts`
  - `lightmodel/v2/opacity.ts`
  - tests for each
- Edit: `filaments.ts::filamentRoles` uses `opacity.ts` for the dark role (§2.7), keeping the `opaqueDark` override.

**Interfaces.**

```ts
export function recipeMaterials(
  m: ModelV2,
  recipe: RecipeRef,
  ch: number,
  layer: number,
): {
  stack: { mat: Int32Array; zend: Float64Array };
  materials: KernelMaterials;
  derived: DerivedMap;
};
// DerivedMap: for each virtual (dispersed) material, its linear dependence on base-material params, so WS7 can
// chain-rule kernel gradients of virtual materials back to the base μt / albedo / g.
export function predictObs(
  m: ModelV2,
  recipe: RecipeRef,
  geom: ObsGeometry,
  opts: { photons: number; seed: number; grad?: boolean },
): Prediction;
export function predictRecipe(
  m: ModelV2,
  comps: number[],
  ratios: number[],
  angle: number | 'top',
  photons: number,
  seed?: number,
): RGB; // bake entry point; geometry from model defaults or a PrintGeometry
export interface PrintGeometry {
  wallLoops: number;
  lineWidth: number;
  infillDensity: number;
  topShellLayers: number;
  bottomShellLayers: number;
  layer: number;
  partThickness?: number;
}
export function backingFor(
  geom: PrintGeometry,
  face: 'wall' | 'top',
  recipe: RecipeRef,
  interior: ModelV2['interior'],
): Backing;
export function v1ToV2(m: Model): ModelV2; // interior mirror, blackModel 'patch', g 0
export function hidingContrast(m: ModelV2 | Model, f: number): number; // ΔE00 1.2 mm wall over K vs W backing
export const isOpaque = (m, f) => hidingContrast(m, f) < 2;
```

**Materials:**

- **`patch`:** the ratios come from `effectiveRatios`, applied only when the dark filament `isOpaque`.
- **`physical`:** port `mdl.py::materials`:
  - add dK/P to K, and dC/P to any colour minority below 50 %;
  - renormalise;
  - disperse a fraction h of the K film into the partner sub-layers as virtual materials (μa, μs and _g_ mixed by volume fraction).
- With the flag off and _g_ = 0, the result must equal v1 behaviour (the same stacks as `stack()`).

**Backings** (`backingFor`):

| Surface                                | Chain                                                                                                     |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| wall, `interior: 'mirror'`             | `mirror` at depth `wallLoops·lineWidth` (v1 behaviour)                                                    |
| wall, `interior: 'cavity'`, infill 0   | cavity (gap = `partThickness − 2·depth`, default 8 mm), then a far wall of the same recipe, then `escape` |
| wall, `interior: 'cavity'`, infill > 0 | `infill` (flagged experimental until WS14)                                                                |
| top                                    | shell `topShellLayers·layer`, then infill or cavity, then bottom shell, then `lambert` (bed or paper)     |

**Acceptance tests** (MC tests):

1. **v1 equivalence:** with `v1ToV2(shipped)` and the mirror interior, `predictRecipe` at 90° on 20 random recipes agrees with `predict()` within MC noise (independent seeds; mean ΔE00 below the measured MC floor). It is not bit-identical: the estimator differs.
2. **Dispersal:**
   - h = 0 and doses 0 give exactly the patch-off stack;
   - dispersal conserves total K volume (Σ φ·thickness);
   - virtual material optics match the `mdl.py` formulas on 5 cases (fixture numbers from Python).
3. **Opacity:**
   - shipped K (μt about 16–77) is opaque;
   - the TK primary fit from tk-blind-test (μt 0.43/0.39/0.43, albedo 0.59) is not;
   - therefore `effectiveRatios` is not applied to TK mixes and `filamentRoles` marks TK not dark;
   - a white filament is never dark.
4. **Backing chain:**
   - an infinitely clear far wall with `escape` behind gives the same value as a thin near wall over `escape`;
   - an opaque recipe gives the same value with mirror and with cavity (within 1 ΔE00).
5. **Chain rule:** gradients of predictions involving virtual materials, mapped back to base parameters, match FD with CRN.

**Risks.**

- **The cavity changes the meaning of the shipped μt and albedo,** which were fitted under the mirror. Never mix them: v2 cavity models only come from a v2 fit (§2.6).
- **Bambu's infill filament for mixed slots** is an assumption (probably the object's filament with the same sub-layer pattern). Record it as unverified in `docs/bambu-studio-notes.md` and verify it with WS14's print.

---

### WS5: v3 observation builder

**Goal.** Turn the plan, the readings and the camera into `ObservationV2[]` with the correct geometry, references and σ. This is the single place where the plate's physical meaning is encoded.

**Files.**

- New: `calibration/v3/observations.ts`, `calibration/v3/observations.test.ts`.

**Interface.**

```ts
export function buildObservationsV3(
  plan: PlateV3Plan,
  photos: { F?: MeasuredV3; T?: MeasuredV3 },
  opts?: { psiF?: number; psiT?: number },
): { obs: ObservationV2[]; dropped: { id: string; reason: string }[] };
export function legacyToV2(obs: Observation[], model: Model): ObservationV2[]; // banded/old plate → v2 (optional use)
```

**Feature → geometry table.** This is the core of WS5. The values come from the legend; ψ comes from the measured camera elevation, not a constant.

| Feature                  | mode, θ | ψ                  | depth          | backing                                                                       | refs (same photo)                                                                   | orient | σ (Lab)      |
| ------------------------ | ------- | ------------------ | -------------- | ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ------ | ------------ |
| wall                     | face 90 | elevation F (≈ 15) | 3 × 0.42       | cavity: gap 8 − 2·1.26, far wall 1.26 recipe, escape (or mirror)              | refK, refW of the unit × vertical ratio from the pins                               | wall   | 1.2          |
| skinK                    | face 90 | ≈ 15               | `plan.skin`    | solid K core 7.58, then the cavity of the tower floor (approx. escape)        | refK, refW of the unit                                                              | wall   | 1.2          |
| skinW                    | face 90 | ≈ 15               | `plan.skin`    | solid W core                                                                  | refK, refW                                                                          | wall   | 1.2          |
| roofF                    | face 45 | ≈ 30               | 1.26           | cavity                                                                        | refK and refW roofs of the K and W units, interpolated to the unit by the pin ratio | roof   | 1.5          |
| top                      | top 0   | ≈ 0                | 1.0 (5 layers) | cavity, then the tower floor (1.0 mm recipe), then K base, then lambert paper | W pin tops (both sides, mean), K base in front                                      | top    | 1.5          |
| roofT                    | face 45 | ≈ 45               | 1.26           | cavity                                                                        | as top                                                                              | roof   | 1.5          |
| wedge tile t over K or W | top 0   | ≈ 0                | t              | lateral window: K or W half base 1.2, then lambert paper                      | bare tile halves of the group                                                       | top    | 1.5          |
| refK, refW               | face 90 | ≈ 15               | ∞ (solid core) | –                                                                             | –                                                                                   | wall   | (references) |

- The skin, wall and roof depths take `skin` from the plan (0.42 or 0.84).
- The wall depth uses `wall_loops` (3) × line width (0.42). Do not hard-code it.

**Reference handling:**

- If a reference reading is flagged (glare, clipped, uneven via `diagnoseBands`), fall back to the nearest unit's references (as `measureBanded` falls back to the row), and add a warning.
- If no K reference is usable, use a single point (W only) and let the per-photo offset prior absorb it.
- **Translucent K ref** (`plan.refTranslucent`): the reference geometry is the bare TK core over the 1 mm base, predicted by the model. Mark these observations `refModelDependent`, and WS8 reports their share of the residual.

**Units and observations excluded by design:**

- The K unit's skin over a K core (redundant) is kept as an anisotropy check, not dropped.
- References are never observations of their own recipe, except through the anchor prior on bare W (§2.2).

**Acceptance tests:**

1. **Table-driven:** for the CMYKW plan, the counts per feature and photo are as above (F: 80 + refs, T: 40, wedge: 32). Each `ObservationV2` has the expected θ, depth, backing kind and reference ids (golden JSON fixture).
2. **ψ:** taken from the camera; a 25° elevation F photo gives ψ = 25 on walls and 35 on front roofs.
3. **Fallback:** removing a unit's refK reading attaches the neighbour's refK and adds a warning.
4. **Skin 0.84:** depths change accordingly.
5. **`legacyToV2`:** banded observations map to a 90° face, mirror backing and fixed-base references, round-tripping the old normalised values.

**Risks.**

- **Geometry mistakes here bias every fit silently.** Mitigation: the golden fixture is reviewed against the legend, and WS6 synthetic recovery tests (WS7) catch inconsistencies between the renderer and the builder.
  - Both are derived from `PlateGeometry`, but **the renderer must not import WS5's table**. It derives colours from the kernel independently.

---

### WS6: Synthetic v3 photo renderer (test infrastructure)

**Goal.** Render F and T photos of a v3 plate from known per-feature linear colours, a camera, lighting and a tone curve. Used by WS3, WS5, WS7, WS11 and WS12 tests and by e2e fixtures.

**Files.**

- New:
  - `app/tests/helpers/synthV3.ts`: pure TS rasteriser of the projected quads;
  - `app/scripts/make_v3_fixtures.ts`: writes JPEG fixtures plus a JSON of their click coordinates and truth to `app/tests/fixtures/files/`.

**Interface.**

```ts
export function renderV3(
  plan: PlateV3Plan,
  photo: 'F' | 'T',
  colours: (box: FeatureBox | SurfaceId) => RGB,
  opts: {
    camera?: CameraSpec;
    width?: number;
    gradient?: [number, number];
    vertical?: number;
    glare?: { feature: string; amount: number }[];
    gamma?: number;
    gain?: RGB;
    offset?: RGB;
    noise?: number;
    seed?: number;
  },
): { image: ImageLike; clicks: { px: Pt; world: V3 }[] };
```

- Colour source: per surface (unit faces, cores, pins, base, wedge tiles), with sample-box regions coloured by the truth model through `predictObs` at high photon counts. The predictions are cached in a fixture JSON so tests stay fast.
- Truth is drawn from priors around the shipped model, as in `calprint/sim.py`.

**Acceptance.**

- `measureV3` on a noise-free render returns the truth readings within 0.5 % (with γ 1, gain 1).
- With γ 1.15 and a gain, the reading equals the transformed truth.

**Risks.**

- **Over-idealised photos.** Include blur, JPEG compression, noise and lighting gradients as options. Real-photo fixtures come later (after G1).

---

### WS7: Damped Gauss–Newton fit engine

**Goal.**

- Fit ModelV2 and the per-photo nuisance terms to `ObservationV2[]`, with priors, in a worker pool, in reasonable time.
- Return posterior uncertainties and residuals.

**Files.**

- New:
  - `calibration/fitv2/params.ts`: parameter vector, transforms, priors, `free`;
  - `calibration/fitv2/obsfn.ts`: the observation function of §2.2, analytic in the nuisance terms;
  - `calibration/fitv2/lm.ts`: pure LM core on dense small matrices (Cholesky with jitter);
  - `calibration/fitv2/engine.ts`: evaluation scheduling, CRN seeds, FD for doses and dispersal;
  - `calibration/fitv2/fit.worker.ts`: evaluates a batch of `(obs, channel)` with gradients;
  - `calibration/fitv2/run.ts`: `runFitV2`, the worker pool (pattern of `bake.ts`, `?worker&inline`), with a main-thread fallback in node;
  - tests.

**Interfaces.**

```ts
export function runFitV2(model0: ModelV2, obs: ObservationV2[], opts: FitV2Options): Promise<FitV2Result>
export function fitV2Sync(...)   // node / tests
export interface FitProgress { stage: 'fit' | 'select' | 'rescore'; iter: number; maxIter: number; cost: number; lambda: number }
```

**Algorithm:**

1. **Parameters** (§2.5), transformed to an unconstrained space. Prior residuals `(θ − θ0)/sd` are appended to the residual vector. θ0 comes from the library or the prior model (`composeModel`).
2. **Evaluation pass:**
   - collect the distinct predictions: the observations plus their references, deduplicated by (recipe, geometry key);
   - dispatch them to workers;
   - per channel, call `predictObs(grad: true)`;
   - FD with CRN only for dK, dC, hW and hC, and only on predictions whose recipe contains the dark filament or a colour minority (the `mdl.py::affects` logic);
   - the observation function and its Jacobian in the nuisance terms (γ, gain, offset, sheen, paper) are analytic;
   - Lab residuals, with Jacobians through the analytic derivative of linear → Lab.
3. **LM:**
   - λ0 = 1e-2·max diag(JᵀJ);
   - accept a step if the cost at the same seeds decreases, otherwise λ×4;
   - after an accepted step, λ/3;
   - stop at relative cost change < 1e-3 or `maxIter` (default 12).
   - Bounds come from the transforms.
4. **Seeds:** fixed per (observation id, channel) for CRN within a fit. The final re-score uses independent seeds at 3× photons and reports the MC floor (two-seed ΔE00 spread).
5. **Posterior:** `(JᵀJ + Σ_prior⁻¹)⁻¹` at the optimum. Its diagonal gives the sd per parameter, used by WS8 diagnostics.
6. **Camera:** per photo, `raw?` → γ fixed at 1. Otherwise free, and the result carries a warning ("Without RAW the camera tone curve is estimated; accuracy may be lower").
7. **Progress and abort:** as in `runFit`.
8. **Work counter:** the photon steps summed from the kernel's `steps`.

**Acceptance tests** (MC tests unless noted; use WS6 truths and observations simulated from the truth with the same `predictObs` plus Gaussian noise; small photon counts in CI):

1. **LM core** (pure): solves Rosenbrock and a linear least-squares problem with priors exactly; reports covariance correctly on a linear test.
2. **Jacobian check:** `engine` Jacobian vs FD with CRN on a 3-unit mini plate (all parameter blocks), within 3σ.
3. **Recovery, γ known:**
   - a mini plate (C, Y, W, K solos + C80K20 + K10W90 + wedge C and W) with truth drawn around the shipped model;
   - the fit recovers the truth's held-out wall predictions with median ΔE00 ≤ 1.5 (design §3.4 reports 1.1 on the full plate);
   - μt within 2 posterior sd for ≥ 90 % of the parameters.
4. **Recovery, γ free:** the fit converges, warns, and γ is within 0.1 of the truth on the full synthetic plate. Record the held-out ΔE00; it is expected to be worse (design §3.4: 1.6–2.5).
5. **Fixed filaments:** with `free = [new]`, the other filaments' optics come back bit-identical.
6. **Determinism:** the same inputs and seeds give an identical result (needed for e2e).
7. **Budget:**
   - on the full CMYKW synthetic plate at default settings, the work counter is ≤ a recorded budget, the photon-step equivalent of about 2 min at 4 workers on the reference box;
   - a node benchmark script (`app/scripts/bench_fitv2.ts`) prints the wall time.
   - The CI test checks the counter, not the time.
8. **Legacy untouched:** `calibration.test.ts` (`fitAll`) passes unchanged.

**Risks.**

- **The MC objective is not smooth under CRN:** accept and reject decisions flip. Mitigations: enough photons (4000 reciprocal), compare costs only at the same seeds, and a minimum relative-decrease tolerance of 1e-4.
- **The γ ↔ Ri ↔ _g_ valley** (design §3.4): priors plus a warning. _g_ is off by default. Prefer RAW (WS13).
- **Albedo near 1** (Y-red, W-red) has near-zero curvature; the prior keeps it finite. Clamp logit to ±9.
- **Memory and transfer:** send the model, not the tables, to workers each iteration (about 1 KB).

---

### WS8: Structure selection, black-model flag, diagnostics

**Goal.**

- Decide `blackModel` (and later `interior` and `fitG`) per calibration with a rule fixed beforehand.
- Produce the structure diagnostics the design report asks for.

**Files.**

- New: `calibration/fitv2/select.ts`, `calibration/fitv2/diagnostics.ts`, tests.

**Interfaces.**

```ts
export function linearizedLeaveUnitsOut(
  result: FitV2Result,
  J: Matrix,
  groups: string[][],
): CvReport; // one-step Newton
export function selectBlackModel(
  patch: FitV2Result,
  physical: FitV2Result,
  cvP: CvReport,
  cvQ: CvReport,
): SelectionReport;
export function diagnostics(
  res: FitV2Result,
  plan: PlateV3Plan,
): DiagnosticLine[];
```

**CV.**

- Groups are units: all features of one unit are left out together.
- The wedge strip is its own group, per filament.
- Linearised leave-one-group-out: `θ_{−g} ≈ θ − H⁻¹ J_gᵀ r_g` with `H = JᵀJ + prior`. Then predict the left-out group at θ_{−g} by a first-order update.

**Rule (§2.7):**

- Choose `physical` iff:
  - its CV median ΔE00 on black-in-colour units ≤ `patch`'s; and
  - its overall CV median is ≤ `patch`'s + 0.3.
- Ties go to `patch`.
- If the dark filament is not opaque, the patch is not an option: `physical` vs `none`.

**Diagnostics:**

- "Black disperses into colours: hC = … ± …, hW = …, dK = …";
- "*g*_Y = …" (when `fitG`);
- "Side-on vs top-down agree within …%": solo skins vs the wedge-strip μt, from residuals of the solo skin observations under the wedge-dominated fit;
- per feature class: median residual, flagged if it is > 2× the global median ("roofs disagree with walls: check glare or the roof model");
- the share of residual carried by model-dependent references;
- camera γ per photo, with the RAW / not-RAW note;
- the MC floor.

**Acceptance tests:**

1. **Linearised vs exact LOO:** on a synthetic mini plate, the linearised leave-unit-out predictions agree with exact refits within 0.5 ΔE00 median.
2. **Selection on synthetic truth:**
   - truth with hC = 0.3 and no boost: `physical` is selected;
   - truth generated **with the ×3 patch**: `patch` is selected;
   - a translucent dark (TK optics): the patch is never offered.
3. **Diagnostics** render all lines with finite numbers and flag an artificially biased roof class.

**Risks.**

- **Linearisation is poor** when one unit carries a parameter by itself (e.g. the only C+K unit). Mitigation: report "unidentified without unit N" instead of a number when `H_{−g}` is near-singular (condition > 1e8).
- **Two fits double the runtime:** the second is warm-started (about 5 iterations).

---

### WS9: Library, sets and store for ModelV2

**Goal.** Persist v2 fits per filament with families and shared terms; compose ModelV2 for a set; keep v1 data working.

**Files.**

- Edit:
  - `calibration/library.ts`: `LibraryEntry.family?`, `g?`; `Library.sharedByFamily?: { v1?: SharedTerms; v2?: SharedTermsV2 }`. Keep `shared` read for v1 (migration on load). `LIBRARY_KEY` stays; add `version: 2` with an upgrade function.
  - `sets.ts`: `composeModel` returns `Model | ModelV2` by the family rule (§2.6); `recordFitV2(result, free)`; `calibrationStatus` adds `family`.
  - `calibration/store.ts`: `CalibrationFile` v2 (the model JSON carries `family`), with `parseCalibration` accepting v1 and v2.
  - `lightmodel/v2/model.ts`: JSON round trip.

**Interfaces.**

- `SharedTermsV2 = { ri, interior, blackModel, black?, layer, depth, fittedAt, plate: 'v3', photos: { raw: boolean }[] }`.
- `lookupOptics(f, lib, family?)`.

**Acceptance tests:**

1. A v1 library loads unchanged and the existing `library.test.ts` and `sets.test.ts` pass unchanged.
2. Recording a v2 fit stores family `v2` entries and `sharedByFamily.v2`. `composeModel` then returns a ModelV2 for a set whose calibrated filaments are all v2.
3. **Mixed families:** a set with one v1 and one v2 entry composes v1, and status reports "recalibrate with plate v3".
4. **"New filaments only" with v3:** rejected (with a reason) when the other filaments are v1.
5. A calibration file round-trips v2. A v1 file still imports.

**Risks.**

- **Data loss on upgrade.** Never delete v1 fields; write the new ones beside them.

---

### WS10: Consumers: bake, flat top, print geometry for transparent filaments

**Goal.**

- Use ModelV2 everywhere a table is baked.
- Add a true flat-top column.
- Let print geometry (wall loops, infill, part thickness, base) enter predictions when a set is translucent enough to need it.

**Files.**

- Edit:
  - `lightmodel/bakeCore.ts` and `bake.ts`: if the model is v2, `predictRecipe` via the v2 kernel; angles `[90, 60, 30, 10]` plus `'top'` when v2; the table gains `top_lin?`;
  - `optimizer.ts::angleLin`: when the table has `top_lin`, ≤ 10° uses it and 10–30° blends between `top` and the 30° entry. With no `top_lin`, the legacy behaviour is unchanged. The roof weight stays for v1 tables only;
  - `filaments.ts` / `printers.ts`: `PrintGeometry` from the printer template (`wall_loops`, `line_width`, `sparse_infill_density`, `top_shell_layers`), overridable per project;
  - `sets.ts::buildSetTable`: the table cache key includes the PrintGeometry **only if** any filament is translucent (`hidingContrast` > 2 at the wall depth); otherwise geometry is ignored.
- UI (handed to WS11): a "Print settings that affect colour" panel, shown only for translucent sets.

**How geometry enters (requirement 6):**

- Walls: `backingFor(geom, 'wall', …)` gives wall loops × line width of recipe, then the cavity or homogenised infill to `partThickness/2`, then the far wall, then escape.
- Tops: top shell layers, then infill, then bottom shell, then whatever lies below (bed or escape).
- **Default part thickness:** 20 mm, overridable. Per-face thickness from the mesh (ray cast along the inward normal) is **out of scope for v1**; record it as the next step for transparent parts.
- **The data** that pins the cavity form comes from the v3 towers (3 walls over a 0 % cavity, the K unit with TK).
  - Infill (density > 0) is unidentified by v3: until WS14 data exists, it is predicted by the homogenised medium, with an "unverified for translucent filaments" note in the UI.

**Acceptance tests:**

1. **v1 table unchanged:** baking a v1 model gives identical output to today (same seeds). The golden test (`golden.test.ts`) passes.
2. **v2 bake** contains `top_lin`; the optimizer uses it at 0°; a v1 table at 0° gives exactly the legacy `effectiveAngle` result.
3. **Geometry sensitivity:** an opaque CMYKW set gives the same table key with 2 or 4 walls. A TK-containing set gets different keys, and TK 100 % at 2 vs 4 walls differs by > 3 ΔE00, while K50W50 differs by < 3 (the blind test's ordering).
4. **Bake time** for a v2 table: recorded. If it exceeds 1.5× the v1 time, `defaultPhotons` is retuned (reciprocal photons are cheaper per unit noise).

**Risks.**

- **Optimizer behaviour changes** at shallow angles for users who recalibrate. This is expected; surface it in the release notes.
- The tables get bigger with `top_lin`: about 25 % more storage (`LOCALSTORAGE_LIMIT`, IDB). Check it.

---

### WS11: UI: CalibrationDialog and PhotoMarker for v3

**Goal.** The guided v3 flow: download plate and legend, take the F and T photos, click, see the overlay and quality issues, fit, read the results and diagnostics. The old flows stay available.

**Files.**

- Edit: `components/CalibrationDialog.tsx`, `components/PhotoMarker.tsx`.
- New:
  - `components/PhotoMarkerV3.tsx`, or a `mode` prop on PhotoMarker if the code shares cleanly: the click sequence with prompts per click ("click the bottom-left corner of unit 1's front face"), an overlay of every projected box, draggable clicks, reprojection error;
  - `components/FitDiagnostics.tsx`.
- Tests: `tests/component/CalibrationDialogV3.test.tsx`, `tests/component/PhotoMarkerV3.test.tsx`.

**Behaviour:**

- **Plate selector:** v3 (beta) / banded / old.
- **Filament scope:** full, or "new filaments only". The latter is disabled with a reason when the family rule forbids it.
- **Downloads:** the 3mf and the legend (WS1).
- **Two photo slots** (F required; T required for v3, because tops, roofs and the wedge carry the extinction information). For each: a RAW toggle, auto-detected for DNG via WS13; `PhotoIssues` blocking and override as today.
- **Fit button:** progress stages fit → select → rescore → bake. Cancel works.
- **Results:**
  - before / after median per filament (as today);
  - the CV median;
  - the selected black model and why;
  - the diagnostics list;
  - "Apply" stores via WS9 and rebakes.
- **Translucent set:** shows the print-geometry panel (WS10).

**Acceptance tests** (component, jsdom; the fit is mocked with a fixed `FitV2Result`; click coordinates come from the WS6 fixture JSON):

1. The selector shows three plates; v3 downloads a 3mf whose plan has 20 units for CMYKW; the legend mentions the F and T photos and the white paper.
2. The click sequence: 6 prompts for F and 10 for T. After them the overlay renders 6 × 20 F boxes, the RAW toggle state is passed to the fit, and the reprojection error shows.
3. A blocking issue disables Fit until overridden (same pattern as the existing test).
4. Results render the selection reason and the diagnostics. Apply calls `recordFitV2` and the rebake.
5. **Old paths:** the existing `CalibrationDialog.test.tsx` and `PhotoMarker.test.tsx` pass unchanged.

**Risks.**

- **Click burden and confusion.** Show a small labelled diagram per prompt (rendered from `PlateGeometry`), and allow undo.

---

### WS12: End-to-end, benchmark and the evaluation protocol

**Goal.**

- Prove the whole path works in the browser.
- Wire v3 into the benchmark.
- Run the honest-evaluation gates.

**Files.**

- New: `e2e/calibration-v3.spec.ts`; fixtures from `app/scripts/make_v3_fixtures.ts` (WS6).
- Edit:
  - `tools/bench.py` and `app/scripts/benchLib.ts`: a `blackModel` axis; a `ours_cal_v2` method once a v2 model exists;
  - `data/benchmark/thresholds.json`, only by Maia's decision.
- Docs:
  - `docs/goals.md`: band-aid list (the patch keyed to opacity; the TK disclosure);
  - `docs/bambu-studio-notes.md`: per-part settings, the infill filament assumption.

**E2E** (Playwright, swiftshader; the fit runs in **test mode**, `?fitTest=1`: photons 500, maxIter 3, 2 workers, so it finishes in < 40 s):

1. Choose v3 → download the 3mf (check it is a zip with `model_settings.config` and 140 parts) and the legend.
2. Upload the synthetic F JPEG, click its 6 points (coordinates from the fixture JSON), then T and its 10. The overlay is visible and there are no blocking issues.
3. Fit → progress → results table with finite numbers → Apply → the palette preview updates (the table epoch increments).
4. Reload → the calibration persists (the v2 family is shown in the status).
5. **Old banded flow still works:** the existing calibration e2e path, if present, otherwise a smoke check that the plate download works.

**Evaluation protocol** (not CI; run once per milestone and reported as it comes out):

- **G1:**
  - freeze the measurement code (commit hash);
  - measure the first real v3 photos;
  - score `calv3_predictions.json` (`data/measurements/calv3_predict.ts` is already written);
  - write `data/measurements/calv3_scored.md`.
- **Development data:**
  - the v3 plate photos (after G1) are fitting data;
  - selection uses leave-units-out CV on them, plus Prusa's fitting set (CV on row-disjoint folds, not by filament; corrected Dec 16) where the question applies (e.g. the default `blackModel` for non-P3C sets);
  - every rule is written down before it is run.
- **Locked sets, scored once at the end with `npm run bench`:**

  - Prusa holdout;
  - the calibration check print;
  - the model test print;
  - the TK prints (disclosed as used for the patch-opacity decision).

  Report with `blackModel` = patch and physical, and with the patch keyed to opacity on and off.

- **Success criteria for G2:**
  - e2e green;
  - on a real v3 calibration, held-out median ΔE00 ≤ 5 on the check print **or** no worse than the current calibration, reported honestly whichever it is;
  - the fit runs in ≤ 3 min on Maia's laptop.

**Risks.**

- **The first real photos break assumptions** (glare, parallax, the slicer ignoring per-part settings). G1 is designed to surface this without contaminating the test.
- The CI runtime of MC tests: keep a total `test:mc` budget, and mark the long recovery tests `.skipIf(!process.env.MC_LONG)` with a nightly job.

---

### WS13 (optional, parallel): RAW / linear photo input

**Goal.** Accept DNG (including Apple ProRAW where decodable) so γ is fixed at 1, the design report's single biggest accuracy lever.

**Files.** New: `calibration/raw/dng.ts` (TIFF/DNG parser: uncompressed and lossless-JPEG strips and tiles, black and white levels, as-shot neutral, linearisation table, demosaic or LinearRaw).

**Interface.** `decodeDng(buf: ArrayBuffer): { image: ImageLike /*linear, 16-bit → float as RGBA float*/; linear: true; whiteBalance: RGB }`. `ImageLike` gains an optional `linear?: true` and `dataF32?`.

**Acceptance.**

- Decode a small synthetic DNG fixture (written by a test helper) exactly.
- With a real phone DNG (if Maia provides one), readings are monotone in exposure and K/W are not clipped.
- Unsupported variants (e.g. JPEG XL-compressed ProRAW) give a clear "export as uncompressed DNG or use JPEG" message.

**Risks.** ProRAW compression formats vary by device and iOS version. Keep scope to what decodes; otherwise fall back to JPEG with γ free.

---

### WS14 (optional, after WS1 + WS4): Geometry-probe print for transparent filaments

**Goal.** Identify the interior model for translucent filaments (requirement 6) with data, instead of a fixed `rback`.

**Design** (small, about 15 g; generated by the WS1 code with a `probe` plan):

- for each translucent filament (and one opaque control): 1, 2, 3 and 4 wall loops over a 0 % cavity, and 3 walls over 15 % and 40 % infill;
- each with K and W references as in v3;
- one F photo.

The observations add `infill` backings. WS7 fits the homogenised-infill scattering term (one per filament or global) under the flag `interior: 'cavity'` + infill.

**Acceptance.** The fit on synthetic data recovers the term. Predictions are written down before the real photos (as for v3), then scored once.

**Risks.** Bambu's infill filament for mixed slots: verify it in the slice preview first (WS4 risk).

---

## 6. Cross-cutting risks (summary)

| Risk                                                                                                     | Where     | Mitigation                                                                                                                 |
| -------------------------------------------------------------------------------------------------------- | --------- | -------------------------------------------------------------------------------------------------------------------------- |
| Camera tone curve dominates once the plate is informative (design §3.4)                                  | WS7, WS13 | RAW path; γ prior and warning; the optional ladder later                                                                   |
| MC noise makes GN steps unstable                                                                         | WS2, WS7  | CRN seeds per (observation, channel); reciprocal estimator; cost compared at the same seeds                                |
| LR gradient variance                                                                                     | WS2       | track-length vs null-collision choice measured; FD check tests                                                             |
| Planar 2D kernel vs 3D unit (column bleed, tower side walls)                                             | WS2, WS5  | one-off 3D check; feature-class residual flags; a documented bias factor only if > 1 %                                     |
| Slicer ignores per-part settings, or rewrites 5 % recipes                                                | WS1       | manual slice check in G1 prep; legend warnings                                                                             |
| v1/v2 optics mixed in one model                                                                          | WS9       | family rule, never mixed                                                                                                   |
| Honest-evaluation slips (fitting on the pre-registered photos, tuning the measurement after seeing them) | WS3, WS12 | G1 gate; frozen measurement commit; disclosure lines                                                                       |
| Translucent K references                                                                                 | WS1, WS5  | prefer an opaque black for references; model-dependent references flagged and reported                                     |
| Runtime on weak devices                                                                                  | WS7       | work-counter budget; `workers` from `hardwareConcurrency`; a "quick fit" (fewer iterations, no structure selection) option |

## 7. Suggested agent assignment

| Order  | Agents in parallel | Workstreams                |
| ------ | ------------------ | -------------------------- |
| 1      | 1                  | WS0                        |
| 2      | 4                  | WS1, WS2, WS3, WS13        |
| 3      | 3                  | WS4, WS5, WS6              |
| (gate) | –                  | G1 with real photos (Maia) |
| 4      | 2                  | WS7, WS9                   |
| 5      | 3                  | WS8, WS10, WS11            |
| 6      | 1–2                | WS12, WS14                 |

Each agent:

- works on a branch;
- runs `npm test`, `npm run test:mc` (their area) and `tsc -b`;
- does not edit files owned by another workstream, except at the seams listed under "Edit";
- states in the PR which acceptance tests were added and their runtime.

## Note (Dec 4): plate v3 geometry

Maia chose geometry A' (W pins 6 mm, K pins 3 mm, 8 units per piece, 16 recipes); see `project/research/plate-v3-unit-design.md`, "Decision of Dec 4". Workstreams that touch the plate generator or the plate fit (pin layout, piece length, recipe list, skin-over-W sigma) take these values; the confirmatory re-score precedes any print.
