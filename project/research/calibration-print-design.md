# Calibration print design from first principles

_P3C Recolor research note, 2026-12-03. Research and design only: no `src` changes, nothing committed. Scripts, Jacobians and simulation logs are in `scratchpad/calprint/` (full path in §9). The joint wall+wedge refit (`research/joint-fit/`) is a separate, in-progress study; this note does not repeat it._

---

## 0. Verdict

**Replace the 2-row banded nub plate with one row of 20 "probe units" plus a compact solo wedge strip, and take two photos: one from the front and one from straight above.**

Each unit shows its recipe in six geometries, with its own black and white reference column beside them:

- a normal 3-wall face;
- a 0.42 mm skin over a black core;
- the same skin over a white core;
- a 45° roof, seen in both photos;
- a flat top, seen from above.

The 20 units carry 15 mixed recipes, chosen for information (black ladders in C, M, Y and W, tints, CMY mixes), plus solo C, M, Y, W and K.

What the numbers say:

1. **The current plate's recipes cannot learn how black behaves inside a colour.**
   - Its 22 recipes contain no black-in-colour mix, so "black dispersed into colour layers" (hC) keeps its prior uncertainty.
   - In simulation, when the true dispersal differs from the prior, current + wedge mispredicts black-in-colour walls by **ΔE00 7.6 median**. The recommended plate predicts them at 2.0 (truth 3, §3.4).
   - This is the open "black darker than predicted" problem, and it needs a different recipe set, not more photos.
2. **Several geometries per recipe beat more recipes.**
   - Linearised posterior prediction RMS on held-out walls, roofs, tops, thin walls and black-in-colour mixes:
     - current banded plate: **3.6 Lab**;
     - current + wedge: 3.1;
     - current geometry with the new 15 recipes: 2.2;
     - **recommended: 0.9**.
   - 24 recipes on today's wall+cone geometry only reach 1.2.
   - The most valuable single geometry for mixes is the **skin over a K/W core seen from the side**. It is the side-view twin of the top-down wedge, and it separates a mix's extinction from its albedo in wall orientation.
3. **Full nonlinear simulation (print → photo → fit → predict) agrees, provided the camera tone curve is pinned.**
   - With a known tone curve (RAW photos, or the photometric ladder in §4.6), held-out median ΔE00 over 3 random "true" filament sets was:
     - **recommended: 1.11** (p90 2.0–3.1);
     - current plate: 1.35 (2 truths);
     - current + wedge: 1.80 (p90 up to 7.7);
     - uncalibrated: 4.1.
   - With a free per-photo residual gamma, every design stalls at **1.6–2.5**. Gamma trades against Ri and the scattering phase _g_: fits that are wrong but fit the photos equally well exist.
   - **The phone pipeline is the limiting factor once the print is informative.** The plate therefore carries an optional backlit photometric ladder, and the app should prefer RAW.
4. **Structure tests.** The design separates each candidate physics change at high significance. The noncentrality λ is 50–1600 χ² units, against 0–290 for the current plate:

   - forward scattering;
   - black dispersed into the colour sub-layers vs an extra black dose per layer (posterior correlation −0.16; recovered exactly in simulation);
   - a chromatic dose floor;
   - surface reflection;
   - the interior backing;
   - side-on vs top-down anisotropy.

   An optional 0.08 mm band adds the direct 1/layer-height test of the dose.

5. **Budget** (rough model, verify by slicing): about **1.8 h and 50 g**, against about 3 h and 85 g for the 2-tier banded plate. One row means every colour section sits in the same Z range.

---

## 1. Parameter inventory

"Now" means what the existing data (wall photos of print 1 and the checks, the C/M+K strip, the top-down wedge) identify. **S** marks a model-structure question (does the physics hold?). **P** marks parameter estimation.

| #   | Quantity                                                            | Type       | App today                              | Identified now?                                                                                                                                               | What isolates it                                                                                                                                                                                 |
| --- | ------------------------------------------------------------------- | ---------- | -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | μt per filament per RGB (extinction)                                | P          | fitted (coordinate search)             | **Weakly.** Walls constrain μt and albedo jointly; the fit re-inverts albedo so solos match. The wedge shows M ~2× too translucent and Y too opaque at depth. | Thickness over **K vs W backing**: top-down wedge (solos), **skin over K/W cores (mixes)**                                                                                                       |
| 2   | Albedo per filament per RGB                                         | P          | re-inverted from solo walls            | yes, given μt                                                                                                                                                 | solo wall + backed thickness                                                                                                                                                                     |
| 3   | Forward scattering _g_ per filament                                 | S+P        | none (isotropic)                       | refits hint _g_≈0.3 for Y, K; confounded with μs                                                                                                              | near-surface features (thin skins, thin slabs) vs thick walls; top vs side                                                                                                                       |
| 4   | Internal surface reflection Ri                                      | P (global) | fixed 0.6                              | no                                                                                                                                                            | wall vs 45° roof vs flat top; thin skins                                                                                                                                                         |
| 5   | Sheen (specular) per orientation                                    | nuisance   | per-nub K/W bands cancel it on walls   | –                                                                                                                                                             | K/W references of the **same orientation** next to every sample                                                                                                                                  |
| 6   | Sub-layer stacking (order, layer height)                            | S          | slot order fixed; layer 0.2            | order: small (slot-order test, ΔE 3–10 on roofs only); height: 0.08 ~3–4 ΔE more saturated than 0.20                                                          | roof/top vs wall of the same recipe (order acts only on non-vertical faces); optional 0.08 band                                                                                                  |
| 7   | Low-dose black ("patch")                                            | **S**      | ×3 boost with a 5% floor               | black-in-colour too dark at every ratio, K+W fits, no single black fits both                                                                                  | split into **(a) extra K dose per layer visit dK** (∝ 1/P) and **(b) dispersal *h*** of the K sub-layer into partner layers (hW, hC); K ladders in **each** of C, M, Y, W, in several geometries |
| 8   | Chromatic dose floor (M 2% ≈ 5%)                                    | S          | none                                   | seen by eye once                                                                                                                                              | M5 W95, colour+K 5%                                                                                                                                                                              |
| 9   | Angle dependence                                                    | S          | staircase at 90/60/30/10°, roof weight | roofs ≈ walls; the 10° "top" is a poor flat proxy (ΔE 9)                                                                                                      | 45° roof seen face-on and obliquely; true flat top                                                                                                                                               |
| 10  | Interior backing vs wall count                                      | P (Rb)     | mirror 0.896 at 1.2 mm                 | contradictory (interior test vs wedge)                                                                                                                        | normal wall over a same-recipe cavity next to skins over K and W                                                                                                                                 |
| 11  | Anisotropy (0.2 mm layers top-down vs 0.42 mm loops side-on; gloss) | S          | assumed none                           | untested                                                                                                                                                      | solo 1-loop skins vs the solo wedge                                                                                                                                                              |
| 12  | Camera / phone response                                             | nuisance   | sRGB decode + two-point K/W            | filters crushed shadows 8–11 L*                                                                                                                               | **model-free photometric ladder** or RAW; otherwise a per-photo γ (which confounds 3 and 4, §3.4)                                                                                                |

The study model has **47 parameters**:

- 15 log μt and 15 logit albedo;
- 5 _g_;
- Ri and Rb;
- dK and dC (mm per layer visit);
- hW and hC;
- per-photo γ for the front, top and backlit photos;
- sheen for walls, roofs and tops.

---

## 2. Feature catalogue and forward models

**Engine.** One numba Monte Carlo kernel, `calprint/cpk.py`, in the conventions of `mc.ts` / `joint/kern.py`:

- diffuse illumination;
- a 19.47° camera cone;
- Woodcock tracking with albedo weighting and roulette;
- Ri at the surface;
- Henyey–Greenstein _g_ per material;
- Bambu sub-layer stacks (ascending slot at the bottom, thickness = ratio × layer height).

It uses the **reciprocal estimator**: photons enter inside the camera cone, which may be tilted by ψ from the face normal, and every escape is counted. Noise is 3–9× lower than the forward cone tally. Geometries:

- **Staircase face** at any θ (port of `reflectSlope`). The sub-layer stack fills depth < D, a **core filament** fills D…D+Dc, then a mirror Rb (cavity).
- **Flat top** (θ = 0). The stack is in depth with the last-printed sub-layer at the surface, over a core or a cavity. There is also a transmission mode.

Checks:

- A conservative medium returns 1.000 in all modes.
- A homogeneous solo at 90° vs 0° agrees to within about 2%.
- Matches `joint/kern.wallr` to 0.003.

**Side finding.** The forward estimator in `joint/kern.wall`, and by construction `mc.ts`, reads about 5–6% high on white compared with reciprocity (0.87 vs 0.82, and 1.06 for a lossless medium). After a mirror or surface reflection the step `continue`s without the pending collision, at mumax = max μt. Albedo re-inversion absorbs most of it. It matters when μt values are compared across geometries (wedge vs wall). The kernel here uses mumax ≥ 60 and collides after a mirror reflection.

**Black-dose structure.** The dose adds dK/P to the K ratio (and dC/P to a chromatic minority below 50%), then renormalises. Dispersal moves a fraction _h_ of the K sub-layer into the partner sub-layers as a homogeneous absorber+scatterer: μa, μs and _g_ are mixed by volume fraction, and the K film keeps (1−_h_).

**Observation model.**

- `Lab(K0 + ((v+s)^γ − K^γ)/(W^γ − K^γ)·(W0−K0))`, with K and W the same-orientation references in the same photo (per-unit normalisation).
- Backlit: `Lab(0.9·T^γ)`, against an open hole.
- Noise σ = 1.2 Lab per component on walls and 1.5 on roofs, tops and backlit patches (about 2–2.6 ΔE76 per patch).

**Photos.**

- **F**: front, ~15° above. Walls at ψ 15°, roofs at ψ 30°.
- **T**: overhead. Tops at ψ 0°, roofs at ψ 45°.
- **B** (optional): backlit.

| Feature                                                        | Isolates                                 | Forward model                  | Photo                   | Verdict                                                                                      |
| -------------------------------------------------------------- | ---------------------------------------- | ------------------------------ | ----------------------- | -------------------------------------------------------------------------------------------- |
| normal wall                                                    | the target geometry                      | θ 90°, D 1.2, cavity           | F                       | keep                                                                                         |
| **skin over K core / W core** (1 loop 0.42; 2, 3 loops tested) | **mix extinction vs albedo, side-on**    | θ 90°, D 0.42·n, core K/W 2 mm | F                       | **keep: largest gain**                                                                       |
| top-down slab over K/W (0.2–1.6)                               | extinction vs albedo, stacked            | θ 0, D t, core 1.2 mm          | T                       | solos: keep (wedge strip); mixes: small extra gain, not worth the area                       |
| flat top (1.0 mm shell over cavity)                            | flat-face colour, top swap               | θ 0, D 1.0, cavity             | T                       | keep                                                                                         |
| 45° roof                                                       | angle, top-film order                    | θ 45° staircase, cavity        | F (ψ 30°) and T (ψ 45°) | keep (one roof, two photos)                                                                  |
| angle fan 60/30/15°                                            | angle                                    | staircase                      | F/T                     | drop (roof + wall + flat cover it)                                                           |
| wall-count step (1, 2 loops over cavity)                       | interior Rb                              | D 0.42/0.84, cavity            | F                       | marginal (Rb λ 50 → 85)                                                                      |
| 0.08 mm layer band                                             | dose ∝ 1/P vs dispersal                  | P 0.08                         | F                       | optional (+0.7 h)                                                                            |
| backlit windows                                                | transmittance with an absolute reference | transmission                   | B                       | optional (3rd photo)                                                                         |
| K ladders (recipes)                                            | dose and dispersal per partner           | any                            | –                       | **2 levels per partner**                                                                     |
| order pairs A/B vs B/A                                         | top-film order                           | –                              | –                       | **not printable in one plate** (slot order is global); roofs and tops test the assumed order |
| per-unit K/W references                                        | lighting, sheen                          | –                              | F, T                    | keep, as a side column at the same Z                                                         |
| **photometric ladder** (new)                                   | camera tone curve, model-free            | §4.6                           | B                       | optional, recommended without RAW                                                            |

**Solo filaments (Maia's guidance).**

- A uniform material is orientation-independent, so solo extinction comes from the top-down wedge strip.
- The solo units add only the 1-loop skin over K and W, which is the side-on anisotropy check (λ = 92 for a 20% side/top difference; 35 without the wedge).
- 2- and 3-loop solo skins added little: λ 92 → 103, predRMS −0.04. Even with the later "keep whatever you need", they are left out because the analysis does not need them.
- Mixes, where orientation does matter, get both orientations: the skin side-on, and the flat top and roof seen from above.

---

## 3. Information-optimal selection

### 3.1 Method

- **Jacobians.**
  - Central finite differences with common random numbers, 8 000 photons per channel; about 60 000 MC runs.
  - Base point: shipped `model_cone.json` with M μt ×1.6 and Y ×0.7 (nudged towards the wedge), _g_ (0.1, 0.1, 0.3, 0.3, 0.1), Ri 0.6, Rb 0.9, dK 0.002 mm, hW 0.1, hC 0.3, dC 0.002 mm.
  - Coverage: 915 surface specs, i.e. 768 candidate features (5 solos and 37 mixes × up to 18 geometries) plus 145 held-out targets.
- **Held-out targets**:
  - 50 random walls without black-in-colour;
  - 20 black-in-colour walls (≤ 20% K);
  - 25 roofs;
  - 25 flat tops;
  - 15 walls at 0.12 mm layers;
  - 10 thin (0.84 mm) walls.
- **Priors (sd)**: log μt 0.7; logit albedo 1.5; _g_ 0.25; Ri 0.15; Rb 0.08; doses 0.004 mm/layer; _h_ 0.3; γ 0.1; sheen 0.02.
- **Metrics**:
  - **predRMS**: linearised posterior predictive RMS on held-out targets (Lab).
  - **λ**: noncentrality for detecting an effect when the fit omits it, with all other parameters re-fitted (Schur complement). λ ≳ 20 means clearly detectable.
  - **Isolation**: posterior correlation between competing explanations.
- **Constraints**:
  - ≤ 24 mixed slots;
  - one object at 0.2 mm (prime tower);
  - shells, not touching sparse infill;
  - ≤ 60 g and ≤ 3 h;
  - every patch visible in photo F or T.

### 3.2 Value of each geometry

Each geometry was added to "current + wedge + K ladders on walls" (predRMS 1.47) on the same recipes:

| Added geometry (all mixes)         | predRMS all | wall      | black-in-colour | roof      | top       | thin      |
| ---------------------------------- | ----------- | --------- | --------------- | --------- | --------- | --------- |
| none                               | 1.47        | 1.40      | 1.47            | 1.49      | 1.59      | 1.43      |
| **skin over W core, 1 loop**       | **1.02**    | 0.97      | 1.02            | 1.03      | 1.11      | 0.96      |
| skin over K core, 1 loop           | 1.07        | 1.05      | 1.04            | 1.06      | 1.12      | 1.08      |
| 0.08 mm wall band                  | 1.08        | 1.05      | 1.07            | 1.09      | 1.14      | 1.07      |
| 1-loop wall over cavity            | 1.08        | 1.03      | 1.08            | 1.07      | 1.16      | 1.03      |
| backlit window 0.8 mm              | 1.09        | 1.04      | 1.14            | 1.09      | 1.14      | 1.06      |
| flat top / 0.4 mm slab over K or W | 1.14        | 1.10–1.13 | 1.13–1.15       | 1.11–1.13 | 1.14–1.17 | 1.13–1.16 |
| roof from above / angle 30°        | 1.16–1.17   |           |                 |           |           |           |
| roof from the front / angle 60°    | 1.20        |           |                 |           |           |           |
| second normal wall (repeat)        | 1.22        |           |                 |           |           |           |

Solo-only additions to the same base: backlit windows 1.34–1.37; everything else 1.41–1.46. **Solos are already covered by the wedge.**

**Recipes vs geometry.** Greedy I-optimal recipe choice for each geometry set (plus solos, wedge and K references), predRMS:

| Geometry per recipe        | 12 mixes | 16   | 20   | 24   |
| -------------------------- | -------- | ---- | ---- | ---- |
| wall + roof (today)        | 1.49     | 1.34 | 1.24 | 1.16 |
| wall + roof F/T + flat top | 1.13     | 1.01 | 0.94 | 0.88 |
| ... + skins over K/W       | 0.88     | 0.79 | 0.73 | 0.69 |
| ... + skins + 0.08 band    | 0.82     | 0.74 | 0.67 | 0.63 |

**Twelve recipes with rich geometry beat 24 on today's geometry.** That is what makes a single row possible. The greedy choices consistently put about 40% K-containing mixes in the set.

### 3.3 Design comparison (linearised)

| Design                               | obs | predRMS all / wall / black-in-colour / roof / top | λ _g_+0.3 | λ hC 0.3 | λ hW 0.3 | λ dK .004 | λ dC .004 | λ Ri+.1 | λ Rb−.05 | λ aniso 20% | sd γF | corr(dK, hC)      |
| ------------------------------------ | --- | ------------------------------------------------- | --------- | -------- | -------- | --------- | --------- | ------- | -------- | ----------- | ----- | ----------------- |
| (a) current banded plate             | 48  | **3.55** / 2.20 / **5.50** / 3.42 / 4.74          | 150       | **0**    | 250      | 16        | 24        | 18      | 15       | 1           | .042  | (hC unidentified) |
| (b) current + top-down wedge         | 72  | **3.14** / 1.62 / **5.03** / 2.99 / 4.46          | 279       | **0**    | 287      | 19        | 30        | 33      | 27       | 14          | .032  | (hC unidentified) |
| (c) current geometry, new 15 recipes | 40  | 2.18 / 2.07 / 2.19 / 2.23 / 2.33                  | 168       | 62       | 218      | 29        | 25        | 14      | 8        | 1           | .040  | −.01              |
| **(d) RECOMMENDED**                  | 140 | **0.90** / 0.89 / 0.90 / 0.90 / 0.91              | **951**   | **344**  | **1599** | **184**   | 92        | 130     | 50       | 92          | .018  | −.16              |
| (d) + 0.08 band                      | 155 | 0.83                                              | 1178      | 427      | 1726     | 300       | 139       | 157     | 54       | 95          | .017  | −.11              |
| (d) + mix slabs over K/W             | 170 | 0.82                                              | 1282      | 457      | 2705     | 244       | 124       | 157     | 56       | 134         | .017  | −.12              |
| (d) + backlit windows                | 152 | 0.84                                              | 992       | 348      | 1714     | 186       | 96        | 139     | 51       | 96          | .016  | −.15              |
| (d) + solo 2/3-loop skins            | 152 | 0.86                                              | 1074      | 350      | 1628     | 187       | 93        | 140     | 56       | 103         | .018  | −.15              |
| (d) without skins                    | 104 | 1.20                                              | 490       | 235      | 1169     | 78        | 48        | 57      | 34       | 36          | .024  | −.04              |
| (d) without wedge strip              | 116 | 0.97                                              | 884       | 336      | 1563     | 180       | 87        | 110     | 38       | 35          | .020  | −.15              |

### 3.4 Full nonlinear simulation

`calprint/sim.py`, `runsim.py`:

- **Truth**: a random filament set drawn from the prior around the base point. μt is lognormal(0.35); _g_, Ri, Rb, doses, _h_, camera γ and sheen are drawn from their priors.
- **Photo**: the design's observations simulated at 16 000 photons with independent seeds, the camera transform, and Gaussian noise.
- **Fit**: Levenberg-damped Gauss–Newton from the base-point Jacobian with Broyden updates, 7 iterations, residuals re-evaluated by MC (8 000 photons) each step. The fit runs:
  - with all 47 parameters (_γ free_);
  - with the camera tone known (_γ known_: RAW or ladder);
  - with today's structure (_restricted_: μt, albedo, Ri, Rb and nuisance; _g_, doses and _h_ fixed at base).
- **Score**: ΔE00 on the 145 held-out targets against the truth, with common random numbers. The MC floor of this comparison is 0.6–0.7 ΔE00 between independent seeds.

Held-out ΔE00, median / p90:

| Design                  | fit                 | truth 1         | truth 2         | truth 3         | mean median | black-in-colour walls (mean median) | flat tops |
| ----------------------- | ------------------- | --------------- | --------------- | --------------- | ----------- | ----------------------------------- | --------- |
| uncalibrated base model | –                   | 3.63 / 6.31     | 4.48 / 8.97     | 4.22 / 8.66     | 4.11        |                                     |           |
| (a) current plate       | γ free              | 2.60 / 4.23     | 2.04 / 3.90     | (not run)       | 2.32        | 2.56                                | 2.76      |
| (a) current plate       | γ known             | 1.25 / 2.75     | 1.46 / 3.26     | (not run)       | 1.35        | 2.17                                | 1.79      |
| (b) current + wedge     | γ free              | 1.42 / 2.56     | 1.62 / 4.36     | 1.75 / 7.05     | 1.60        | 4.23                                | 1.99      |
| (b) current + wedge     | γ known             | 1.16 / 2.60     | 2.45 / 3.84     | 1.81 / **7.65** | 1.80        | **4.12**                            | 2.04      |
| (b) current + wedge     | γ known, restricted | –               | 3.15 / 5.93     | 2.19 / 6.86     | 2.67        | 4.52                                | 2.53      |
| **(d) recommended**     | γ free              | 2.90 / 3.95     | 2.06 / 3.19     | 2.59 / 3.91     | 2.51        | 2.39                                | 2.98      |
| **(d) recommended**     | **γ known**         | **0.93 / 1.98** | **1.02 / 2.21** | **1.38 / 3.11** | **1.11**    | **1.55**                            | **1.11**  |
| (d) recommended         | γ known, restricted | –               | 0.96 / 2.60     | 1.62 / 3.43     | 1.29        | 1.76                                | 1.64      |

Findings:

1. **When the camera is pinned, the recommended plate is best on every truth and keeps p90 ≤ 3.1.**
   - Current + wedge fails badly on truth 3, where black does _not_ disperse (hC = 0, prior 0.3). Its black-in-colour walls are off by **7.6 ΔE00 median**, because the plate holds no information on hC (it stays at the prior).
   - The recommended plate recovered hC = 0.000 exactly on that truth (dK error 0.0004 mm, *g*_Y error −0.06). Its black-in-colour error is 2.0.
2. **A free camera tone curve is the dominant confounder.**
   - With γ free, the recommended fit reaches the same χ² as the truth (556.4 vs 555.0, data + prior) at a wrong point: γ +0.15, Ri −0.15, *g*_K −0.5.
   - Every design then sits at 1.6–2.9 median.
   - The richer plate does not help here: its two photos and non-wall geometries add freedom along the same γ ↔ Ri ↔ _g_ valley.
   - The linearised Fisher analysis (sd γ 0.018) misses this because the valley is curved.
   - **Conclusion: capture RAW, or print the photometric ladder.** This matters more than any further feature.
3. **The restricted structure** (today's model: no _g_, no dose or dispersal fit) costs +0.2–0.5 ΔE on the recommended plate but +0.9 on current + wedge. The new plate partly compensates for structure errors through its direct geometry.
4. **Caveats.**
   - Only 3 truths per design (each fit is ~10 min of MC on a shared 4-core box); the current plate on truth 3 was not run.
   - The medians are noisy at ±0.3.
   - The ranking and the γ finding were consistent across all truths.

---

## 4. Recommended design

### 4.1 Plate

One object at 0.2 mm, prime tower on. All parts use `top_shell_layers`/`bottom_shell_layers` = 20, on the object **and** each part, so cores and skins print solid and are never merged into infill. The exception is the tower parts, which override to 3 walls, 0% sparse, top 5 and bottom 5, like a normal model.

```
 TOP VIEW  (bed 256 x 256; camera F is below the sketch; X ->)

 y~235 +-------------------------------------------------------------------+
       |                     [ prime tower 60 wide ]                        |
       |                                                                    |
 y~ 75 |   photometric ladder (optional): 6 windows 8x8 in the base         |
 y~ 60 |   wedge strip (photo T):  C | M | Y | W                            |
       |   each 5 tiles x 8 mm: bare, 0.2, 0.4, 0.8, 1.6 mm slab            |
 y~ 45 |   on a 1.2 mm base, back half W / front half K   (4 x 40 = 160 mm) |
       |                                                                    |
 y~ 24 |  u1 : u2 : u3 : u4 : ... : u20      20 probe units, pitch 12 mm      |
       |  [##]:[##]:[##]:[##]     [##]      10.5 wide x 8 deep, 16 tall      |
 y~ 16 |   ':' = W pin 1.5 wide, 2 mm behind the unit fronts, 16 mm tall     |
       |====================================================================|
 y~ 10 |   base plate K 1.0 mm, 246 x 30 (under the row) + strip base        |
       +-------------------------------------------------------------------+
   camera F: in front, ~15 deg above, 0.8-1 m away with 2x zoom (yaw <= +-9 deg)
   camera T: straight down
```

### 4.2 One probe unit (mm; z from the bed; y = 0 at the front face)

```
 FRONT FACE (photo F)                          SECTION through the right column

 z 16.0 +-----------------+                     z 16.0         ________  flat top y 4-8:
        |   45 deg roof   |  front-facing           roof 45 /|cavity |   1.0 mm shell
 z 12.0 +-----------------+  (y 0-4)            z 12.0 ----/ |       |   over the cavity (T)
        |  NORMAL WALL    |  3 loops of the             |  | 0%    |
        |  box z 9.5-11.5 |  recipe, cavity             |  | sparse|
 z  8.0 +--------+--------+                     z  8.0 -+--+-------+  tower bottom shell 1.0
        | W ref  | skin/W |  box z 5.0-7.0             s|W core (solid, y 0.42-8)
        | (bare) | 0.42mm |                     z  3.5 -+----------+
 z  3.5 +--------+--------+                            s|K core (solid)
        | K ref  | skin/K |  box z 1.4-2.6      z  1.0 =+==========+= base plate K
 z  1.0 +========+========+                      s = 0.42 mm recipe skin (right column only;
         <-5.25-> <-5.25->                          the left column is the bare core = reference)
             10.5 wide
```

Sample boxes:

- **F**:
  - K ref and W ref: x 1–4.25.
  - skin/K and skin/W: x 6.25–9.5.
  - wall: x 2–8.5, z 9.5–11.5.
  - roof: the middle 40% of the front roof face.
- **T**:
  - roof projection.
  - flat top x 2–8.5, y 4.8–7.2.
  - W ref: the W pin tops on both sides.
  - K ref: the base plate between units (interpolated along the row).

Rules, from the refbands study:

- Boxes sit ≥ 1.5 mm from any core boundary and ≥ 2 mm from the unit sides.
- No grooves.
- The recipe surface is continuous from skin to wall to roof, and the same recipe has no bleed.
- Both columns share the same cores, so the bare/skin edge sits on one material.
- The tower's 1.0 mm bottom shell makes the cavity floor the recipe, not white.

### 4.3 Recipes (15 mixes + 5 solos = 20 units; 9 of 24 mixed slots spare)

| Group            | Recipes                                                                | Purpose                                                      |
| ---------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------ |
| Solos            | C, M, Y, W, K (the K unit is all K: the K roof and flat-top reference) | albedo anchors; solo skins vs wedge strip = anisotropy check |
| Black in colour  | **C95K5, C80K20, M95K5, M80K20, Y95K5, Y80K20**                        | dose vs dispersal in each partner, two doses                 |
| Black in white   | **K10W90, K40W60**                                                     | hW; the control where the model already fits                 |
| Black in a 3-mix | **C40K10W50**                                                          | dispersal with mixed partners                                |
| Tints            | **M40Y10W50, C25Y25W50, M5W95**                                        | white scattering with colour; chromatic dose floor           |
| CMY              | **C25M25Y50, C20M60Y20, C25M75**                                       | subtractive interaction                                      |

This hand set scores predRMS 0.90 against 0.86 for the greedy optimum (which swaps one K level for M45Y45K10). It was chosen because it gives two K doses per partner, which also reads directly by eye.

### 4.4 Wedge strip (solo, top-down)

C, M, Y and W, each 5 tiles × 8 mm: bare, 0.2, 0.4, 0.8 and 1.6 mm. The base is 1.2 mm, with the back half W and the front half K, as in the printed wedge but compact. It adds 8 multi-filament layers inside the units' K-core zone. Read it as in `wedge-results/m2.py` (middle-third box, 10–50th luminance percentile).

### 4.5 Optional add-ons (off by default)

- **0.08 mm layer band** (`layer_config_ranges.xml`, z 8.0–10.5; the wall box moves into it).
  - Cost: +0.7 h.
  - Value: the direct 1/P signature of a black over-dose (λ dK 184 → 300) and layer-height predictions.
  - Turn it on if the first fit leaves dK and hC both large.
- **Backlit windows + photometric ladder** (§4.6): a few grams and a 3rd photo.

### 4.6 Photometric ladder (model-free tone curve)

Only a feature whose radiance ratio is known _without_ the light model, and whose mixing happens before the sensor, can pin the camera curve. A resolved halftone cannot do it, because averaging decoded pixels assumes the curve.

Proposal:

- Six 8 × 8 mm windows in the base plate.
- Each window is a **K mask** 0.6 mm thick with 1.0 mm holes at open fractions 0, 6.25, 12.5, 25, 50 and 100%.
- A **W diffuser** 1.2 mm thick lies on top. White's diffusion length is about 2 mm, so the hole pattern is smeared out.

Photographed backlit (white tablet screen, or a window, with room light low), the luminance is ∝ open fraction to first order. Backscattered and absorbed light are both lost through holes and mask alike. That gives the tone curve at 5 known levels in one photo, independent of μt, _g_ and Ri.

This feature is argued here, **not simulated**. Before relying on it, check the diffuser uniformity and the mask/diffuser inter-reflection with a 3D MC (bandmc-style).

### 4.7 Photos

1. **F, front.** Straight on, about 15° above, the row filling the frame width, 0.8–1 m away with 2× zoom. Light above or behind the camera.
2. **T, overhead.** Straight down; tilt the light, not the camera, to keep glare off the flat tops.
3. **(optional) B, backlit.** Plate flat on a white screen, straight down.

For all photos: Live Photo, HDR and filters off. **RAW or ProRAW wherever the phone offers it.**

### 4.8 Budget

Rough model in `calprint/budget.py`:

- 9 s per tool change (4 s switch + ~35 mm³ prime at ≤ 12 mm³/s);
- outer and inner walls at 60 and 150 mm/s;
- mixed paths × 2.3 for the sub-layer passes;
- 35 mm³ purge per change.

**Check by slicing.**

| Plate                                           | Multi-filament layers | Time                | Filament                |
| ----------------------------------------------- | --------------------- | ------------------- | ----------------------- |
| **Recommended** (z 1–16)                        | 75                    | **≈ 1.8 h** + start | **≈ 50 g** (13 g purge) |
| + 0.08 band                                     | 106                   | ≈ 2.5 h             | ≈ 57 g                  |
| Current banded, 2 tiers (26 nubs, 50.5 mm tall) | ~140                  | ≈ 3.0 h             | ≈ 85 g                  |

### 4.9 Risks

1. **Skin printability.** A 0.42 × 5.25 × 7 mm skin part must print as one perimeter line with sub-layers. Check with `tools/gcode_check.py`. The fallback is a 0.84 mm (2-line) skin, which gives nearly the same information.
2. **Lateral bleed** within the 5.25 mm columns and near the core boundary (W diffusion length ~2 mm). Expect ≤ 1–2% bias at the chosen distances, per the refbands tables. The app should model the unit in 3D, or apply a calibrated bleed factor as `W_BLEED` does today.
3. **The camera.** Without RAW or the ladder, simulated held-out error stays at about 2–2.5 ΔE00 regardless of the plate. This is the biggest risk.
4. **Overhead glare** on flat tops and roofs. Use same-orientation references and the percentile statistic.
5. **Time.** The estimate assumes ≤ 5 tool changes per layer (sub-layers grouped by slot) with 20 different stacks. Confirm by slicing.
6. **Single base point.** The Jacobians come from one model. The ranking is robust; absolute numbers will move. Redo them on the joint-fit model when it lands.
7. **Bed width.** 246 mm on a 256 mm bed, with the prime tower behind. If it is too tight, use 18 units (14 mixes): predRMS about 0.93.
8. **Layer 0 is not split.** This only affects the K base plate.

---

## 5. What the app must change to read it

1. **Plate generator** (`strip.ts`, `calibration/print.ts`).
   - Build units from parts: K core, W core, skin, tower with roof and flat top, W pins, wedge strip, and the optional ladder and 0.08 band.
   - Use per-part metadata as in §4.1.
   - Flat-faced prisms replace cylinders, so ψ is uniform across a box.
2. **Measurement** (`measure.ts`).
   - New per-unit box layout: 6 boxes in F, and 2 plus references in T.
   - **Horizontal** K/W reference columns at the same Z as the skins.
   - Overhead references from the W pins and the K plate, interpolated.
   - Wedge-strip reading.
   - Clicks on the first and last unit in each photo.
   - Optional ladder reading, which yields a tone curve to apply before normalisation.
3. **Observation type** (`calibrate.ts`). Add a geometry descriptor `{theta, psi, depth, core: cavity|K|W, layer, photo, mode: face|top|transmit}` and the normalisation context (reference orientation class).
4. **Light model** (`mc.ts`, `model.ts`).
   - Flat-top mode.
   - A core behind depth D (`reflectSlope` already takes `core`, but `predict` always passes −1).
   - View tilt ψ.
   - Henyey–Greenstein _g_.
   - Replace `effectiveRatios`' ×3 patch with fitted **dK** and **hW/hC** (and dC).
   - Fix the reflection quirk (§2).
   - Consider the reciprocal estimator (about 3× less noise for the same photons).
5. **Fit.**
   - A damped Gauss–Newton or Levenberg–Marquardt fit with priors over μt, albedo, _g_, Ri, Rb, doses and _h_, with common random numbers and Broyden Jacobians.
   - Per-photo nuisance terms (sheen per orientation).
   - γ fixed from the ladder or RAW, otherwise free with a prior **and a warning**.
   - About 50 parameters × 140 observations is feasible in a worker, but slow. The planned offline MC emulator would make the inner loop fast.
6. **Diagnostics.** Show the structure results, for example:

   - "black disperses into colours: hC = …";
   - "*g*_Y = …";
   - "side-on vs top-down agree within …%".

   Flag a geometry class whose residuals are out of line with the others.

---

## 6. Model structure: what to change and how the print tests it

| Hypothesis                             | Model change                      | Test in this print                                        | λ (recommended)                             |
| -------------------------------------- | --------------------------------- | --------------------------------------------------------- | ------------------------------------------- |
| Forward scattering                     | _g_ per filament                  | thin skins and thin slabs vs thick walls; top vs side     | 951 (_g_+0.3); sd _g_ ≈ 0.02                |
| Black disperses into the partner layer | _h_, separately for W and colours | K ladders in C, M, Y, W, each in wall + skin + roof + top | hC 344, hW 1599                             |
| Extra black dose per layer visit       | dK, adds dK/P                     | the same ladders; optional 0.08 band (1/P)                | 184 (300 with the band); corr(dK, hC) −0.16 |
| Chromatic floor                        | dC                                | M5W95, colour+K 5%                                        | 92                                          |
| Interface reflection                   | Ri                                | wall vs roof vs flat vs skin                              | 130                                         |
| Interior backing                       | Rb                                | normal wall vs skins over K/W                             | 50                                          |
| Anisotropy (layers vs loops, gloss)    | side/top μt ratio                 | solo skins vs the wedge strip                             | 92 (20% effect)                             |
| Top-film order                         | (slot order)                      | roofs and tops vs walls of the same recipe                | implicit only                               |

Recommendation:

- Adopt _g_, dK, hW/hC and dC as fitted parameters and retire the ×3 patch.
- Add a true flat-top mode.
- How to read the fit:
  - **hC ≫ hW with dK ≈ 0**: black pigment disperses into translucent colour layers. That fits every past observation (K+W fits, C/M/Y+K too dark at every ratio).
  - **dK ≫ 0**: the over-delivery is mechanical, and the optimizer can counter it with layer height or slot order.

---

## 7. Answers to the open questions

- **Extinction vs albedo.** For mixes it is measured side-on (skins over K/W) and, for solos, top-down (wedge strip). These are the two things walls alone cannot separate.
- **"3 walls hide the interior" vs "1.2 mm still shows the backing".** These are consistent. A same-colour cavity backs a bright colour with roughly its own reflectance, so a hollow Y nub ≈ Y over W. The print measures it directly: normal wall over a recipe cavity vs skins over K and W.
- **Black darker in C, M, Y.** The current plate cannot identify it. This one identifies dose, dispersal in colour and dispersal in white separately.
- **The phone pipeline matters.** Quantified: it is the dominant error once the print is informative (§3.4).

## 8. Not done / next steps

- A 3D bleed check of the unit and of the ladder diffuser (adapt `refbands/bandmc.py`).
- Generate and slice a draft 3mf (start from `topwedge/make_wedge.py` / `make_test5.py`). Confirm time, skin printing and part settings.
- Jacobians at a second base point (the joint-fit model) and more truth draws.
- Simulate the ladder.

## 9. Files

`/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/calprint/`:

- `cpk.py`: MC kernel.
- `mdl.py`: 47-parameter model (dose, dispersal).
- `feats.py`: features, references, held-out set.
- `jac.py` → `jac_v1.pkl`: Jacobians.
- `fisher.py`, `analyze.py`, `disc.py`, `disc2.py`, `greedy.py`, `cmp1-6.py`, `table.py` → `table.json`: information analysis.
- `sim.py`, `runsim.py`, `agg.py` → `sim.jsonl`, `sim2.log`: nonlinear validation.
- `dbg3.py`, `dbg4.py`: γ-known and valley checks.
- `budget.py`: time and filament estimate.
- `phys_hand15.json`: the recipe set.
