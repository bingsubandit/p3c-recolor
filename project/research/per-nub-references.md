# Per-nub black/white reference bands: design study

> Superseded by the calibration card ([tracker](../tracker.md), [decisions](../decisions.md)). A design study for the nub plate, kept for history; the scratch scripts it names are gone.

Status: research and recommendation only. No `src` changes. Scripts and raw results are in
`/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/refbands/`
(`bandmc.py` engine, `e1/e2/e3*.py` light transport, `synth.py` + `s*.py` synthetic photos, `cost.py`).

## Verdict

**Do it, with a tall W band, a K band at the bottom, and the colour section directly under its own
colour cone.** Per-nub two-point normalisation removes almost all of the error from lighting gradients
along the row, from soft shadows and from specular sheen. In the harsh mixed scenario it cuts the median
error from ΔE00 4.7 to 1.2 and the 90th percentile from 14 to 2.7. The price:

- nubs grow from 16 to 24 mm and the plate from 34.5 to 50.5 mm tall,
- about 16 g of K + W go into the bands,
- tool changes stay about the same.

Two physical effects set the band sizes:

- **Lateral light bleed** inside the walls. The W band must be at least about 7 mm tall, and the colour
  patch must sit at least 3 mm away from the W edge.
- **Lens glare (halo)** from the bright W band onto the K patch. The K band must be about 3 mm tall, with
  its patch at the bottom.

A groove between bands makes bleed worse. Today's 45° cone stays and becomes an advantage: it is the
same colour as the colour section, so the top edge of the colour section has no bleed at all.

## 1. Recommended spec

All heights are measured from the plinth top (the wall bottom, `z0`).

| Part        | Height (mm) | Content                     | Sample patch (camera-facing column, 40% of the diameter wide, as today) |
| ----------- | ----------- | --------------------------- | ----------------------------------------------------------------------- |
| K band      | 0 – 3.0     | solo K (slot 4)             | z 0.4 – 1.6 (at least 1.4 mm below the W edge)                          |
| W band      | 3.0 – 10.0  | solo W (slot 5)             | z 5.5 – 7.5 (2.5 mm from both edges)                                    |
| Colour wall | 10.0 – 18.0 | the recipe                  | z 13.0 – 17.0 (3 mm above the W edge, 1 mm below the cone)              |
| Cone        | 18.0 – 24.0 | the recipe (45°, unchanged) | roof photo, as today                                                    |

- `STRIP.wallHeight` 10 → 18 (with new `refBandK` = 3 and `refBandW` = 7), `coneHeight` 6 (unchanged).
- Nub diameter 12, pitch 14 and row pitch 14.5 are unchanged, so the **plate footprint is unchanged**
  (193 × 34.5 mm for 2 × 13).
- `TIER_STEP` = 18 + 6 + 1 = **25 mm** (today 17). Total plate height: **50.5 mm** (today 34.5). Layers:
  252 (today 172).
- **Keep the row-end reference nubs.**
  - Left: solo-K nub (all K), unchanged. It provides the K cone for the roof photo.
  - Right: a **W nub with the same 3 mm K band** at the bottom, then W wall + W cone. It provides the W cone
    for the roof photo and a vertical-light ratio (see §3).
  - The row ends also stay as an orientation fiducial.
- No grooves, no gaps between bands.
- Normalisation: per nub, `normalizeLin(colour, 'kw', {black: Kband, white: Wband})`. Keep the existing
  `whiteBase`/`blackBase`, but multiply the W band reading by a fixed **band-bleed factor of about 1.01**
  (the 7 mm W band reads about 1% low; see §2). The row-level K/W method stays as a fallback.

```
 side view, one nub (mm above plinth top)          one photo, two rows (stadium seating)

        /\      24.0  cone tip (recipe)                                   ____backdrop (K)____
       /  \                                                                /\  /\  /\  /\  /\
      /    \    18.0  cone base                                          ||C ||C ||C ||C ||C |  back row
     |  C   |         ^ patch 13-17                                      ||W ||W ||W ||W ||W |  z0 = 26.5
     |  C   |         | colour 8 mm (same colour as cone,                ||K_||K_||K_||K_||K_|
     |  C   |   10.0  v  so no bleed at the top)               /\  /\  /\  /\  /\ ===plinth (K)====
     |  W   |         ^ patch 5.5-7.5                         ||C ||C ||C ||C ||C |   1 mm clearance
     |  W   |         | W 7 mm                                ||W ||W ||W ||W ||W |   front row
     |  W   |    3.0  v                                       ||K_||K_||K_||K_||K_|   z0 = 1.5
     |  K   |         patch 0.4-1.6 (bottom of K)        =====base plate (K)======
 ====|__K___|==== 0   plinth top (K)
     <-12 mm->
```

## 2. Edge bleed (light transport between stacked bands)

**Engine.** `bandmc.py` is a 3D random walk with Woodcock tracking. It uses the shipped fitted optics
(`app/src/assets/model_cone.json`):

- per-filament, per-RGB μt and albedo,
- Ri 0.6 at the face,
- a 1.2 mm shell with the Rback 0.896 back reflector,
- cosine illumination and the 19.47° camera cone,
- K-boost `effectiveRatios`,
- ascending Bambu sub-layers in 0.2 mm layers.

This is exactly the `mc.ts` wall model at 90°. The only change is that the material is a function of
height (the bands), and photons move in 3D.

**Approximation.** The camera-facing column of the 12 mm cylinder is unrolled into a flat slab, infinite
around the circumference. The black plinth under the wall is treated as a coplanar K band. A real plinth
corner is at least as absorbing, so this is mildly conservative. The core behind the 1.2 mm shell is the
model's back reflector, as in the fit, not the band's own filament.

**Precision.** 8–16 M photons per channel per run. The noise floor is about ±0.3–0.5% in Y and ΔE00 ≲ 0.3
per 0.5 mm window. Dark greys (K50W50) are noisier, and 0.5 mm windows alias the 0.2 mm layer stripes.

### 2a. Colour read at distance d from a K or W edge, vs a semi-infinite wall (dY % / ΔE00)

| Colour \| neighbour    | 0.5–1 mm    | 1–1.5       | 1.5–2      | 2–3        | 3–4        | 4–6        |
| ---------------------- | ----------- | ----------- | ---------- | ---------- | ---------- | ---------- |
| W \| K                 | −16.4 / 5.7 | −6.9 / 3.1  | −5.1 / 1.9 | −0.8 / 1.3 | −1.2 / 1.1 | −0.1 / 0.3 |
| C20W80 (pale) \| K     | −9.6 / 2.9  | −2.4 / 1.2  | −2.5 / 0.6 | −0.3 / 0.4 | +0.1 / 0.3 | −0.2 / 0.2 |
| M40Y10W50 (pale) \| K  | −13.2 / 5.0 | −1.7 / 2.4  | −6.0 / 1.5 | −0.4 / 0.5 | −0.7 / 0.3 | +0.4 / 0.1 |
| K5W95 (pale grey) \| K | −2.3 / 0.6  | +0.1 / 0.4  | +0.4 / 1.1 | +1.1 / 0.3 | +2.2 / 0.5 | +1.3 / 0.6 |
| C100 (sat.) \| K       | −14.6 / 3.9 | −8.3 / 2.1  | −2.9 / 0.9 | −0.6 / 0.5 | +1.8 / 0.7 | +0.2 / 0.1 |
| M90Y10 (sat.) \| K     | −18.0 / 5.4 | −11.8 / 3.8 | −6.5 / 1.9 | −3.1 / 0.9 | −1.9 / 0.5 | −0.2 / 0.4 |
| Y100 (sat.) \| K       | −16.5 / 5.8 | −7.5 / 2.7  | −4.1 / 2.0 | −1.8 / 0.6 | +0.1 / 0.1 | −0.1 / 0.1 |
| C25M75 (sat.) \| K     | −5.4 / 1.9  | −1.8 / 0.6  | −1.7 / 0.9 | +0.7 / 0.3 | −0.1 / 0.3 | +1.0 / 0.4 |
| K50W50 (grey) \| K     | noisy       | noisy       | noisy      | +1.2 / 1.0 | +1.6 / 0.3 | −0.6 / 1.2 |
| C20W80 \| W            | +3.0 / 1.0  | +1.4 / 0.7  | −0.3 / 0.4 | +0.6 / 0.6 | −0.6 / 0.5 | 0.0 / 0.3  |
| M40Y10W50 \| W         | −0.7 / 1.1  | +3.9 / 0.9  | −2.4 / 0.7 | +0.7 / 0.7 | −0.3 / 0.1 | −0.8 / 0.4 |
| C100 \| W              | +6.3 / 1.8  | +3.4 / 1.1  | +2.2 / 0.5 | +1.3 / 0.5 | +0.7 / 0.2 | +0.7 / 0.2 |
| M90Y10 \| W            | +3.3 / 1.0  | +2.7 / 0.9  | −0.6 / 0.2 | −0.2 / 0.2 | +0.1 / 0.1 | −0.6 / 0.2 |
| Y100 \| W              | +1.2 / 0.7  | +1.3 / 0.3  | +2.3 / 0.8 | +0.5 / 0.4 | +0.4 / 0.5 | +0.2 / 0.2 |
| C25M75 \| W            | +7.4 / 2.0  | +1.3 / 0.7  | +2.1 / 0.4 | −0.1 / 0.3 | 0.0 / 0.1  | −0.4 / 0.1 |

**Reference bands themselves.**

- **W read next to a colour** (dY %, same distance windows):
  - next to C100: −9.4 / −4.8 / −2.0 / −0.9 / −0.1
  - next to M90Y10: −12.5 / −5.0 / −2.0 / −1.2 / −0.7
  - next to K50W50: −14.3 / −6.1 / −2.0 / −0.3 / +0.2
  - next to C20W80: −5.1 / −1.8 / −1.4 / −0.8 / +0.2
- **W next to K**: same as the first row of the table, about −7% at 1–1.5 mm and about −1% at 2–4 mm.
- **K read next to anything**: the offset is below +0.0005 linear (about 2% of K) beyond 0.5 mm. K is
  optically very thick (μt 16–77 /mm, albedo about 0.3), so the K band itself barely bleeds.

**Physics in one line.** A K neighbour is a light sink: the colour reads darker. A W neighbour is a source
for absorbing colours (saturated colours read brighter) and a sink for whites. The colour error falls to
about 1% at 2–3 mm and to the noise at 3–4 mm. White, which has the longest diffusion length, needs
3–4 mm.

### 2b. End-to-end bleed error of whole stacks (bleed only, perfect lighting)

Patch means are taken from full-stack MC runs (`e2.py`), K/W normalised, and compared with the
semi-infinite truth.

| Design                                                                     | W band reads | Normalised colour ΔE00 (C100 / C20W80 / M90Y10 / others) |
| -------------------------------------------------------------------------- | ------------ | -------------------------------------------------------- |
| **today**: colour on the black plinth, patch 2–8 mm; W ref nub reads −0.6% | —            | 0.36 / 0.30 / 0.19; K5W95 0.46, Y100 0.09, K50W50 0.25   |
| K3 **W5** C7 (W patch 4.5–6.5, C 10–14)                                    | −1.7 … −3.4% | 0.74 / 0.47 / 0.68; K5W95 1.05, Y100 0.48, K50W50 0.61   |
| **K2–3 W7 C8 (recommended)**, W patch centre, C 3–7 mm above the W edge    | −0.6 … −1.3% | **0.39 / 0.10 / 0.26**                                   |
| K3 W5 C7 W4 (W above and below the colour, interpolated)                   | −2.3 … −3.6% | 0.76 / 0.49 / 0.72                                       |

So a 5 mm W band doubles the bleed error compared with today, because its patch is only 2.5 mm from a
sink on both sides. 7 mm brings it back to today's level. The roughly −1% that remains is mostly common
to all colours: fold it into a fixed W band factor (×1.01). The colour-dependent residual is ±0.5%.

### 2c. Groove or gap between bands: hurts

Modelled as a 1 mm wide notch, 0.6 or 1.0 mm deep, between colour and W. Light reaching the air gap is
taken as lost. Read at distance d from the groove edge (dY %, windows 0.5–1, 1–1.5, 1.5–2, 2–3 mm):

| Colour side           | Plain W edge           | Groove 0.6 mm            | Groove 1.0 mm            |
| --------------------- | ---------------------- | ------------------------ | ------------------------ |
| C100                  | +6.3, +3.4, +2.2, +1.3 | −14.1, −7.1, −1.2, −2.3  | −14.4, −7.2, −1.5, −2.7  |
| M90Y10                | +3.3, +2.7, −0.6, −0.2 | −17.8, −10.1, −6.6, −3.2 | −19.7, −11.2, −7.3, −3.5 |
| W side (next to C100) | −9.4, −4.8, −2.0, −0.9 | −14.0, −7.0, −2.8, −1.2  | −14.7, −7.0, −3.0, −1.6  |

A groove turns both sides into a sink, like a K band, and adds an unmeasurable shadow line. It is not
needed as a fiducial either, because the K/W edge is far sharper. **No groove.** The vertical boundary
that _helps_ is one with the same material, which is why the colour section goes directly under its own
cone.

## 3. Correction power (synthetic photos)

**Simulation** (`synth.py`). Front view of a 13-nub row at 0.1 mm/px.

- Scene radiance: E(x,z)·ρ + specular.
- Camera: glare PSF (core + a halo of 2–6% with σ 0.5–2 mm + a halo of 1–4% with σ 8–25 mm) + a uniform
  veil of up to 1% of the mean, then a phone-style contrast S-curve in the encoded domain, 8-bit, noise
  1 DN.
- Measurement exactly as `measure.ts`: median patch, sRGB decode, `kw`.
- Truth: semi-infinite MC values of 10 recipes (pale, saturated, greys).
- 30 random scenes per scenario, 11 colours each.

**Scenarios.**

- **gx**: a row gradient of up to ±27% end to end plus up to ±15% curvature.
- **shadow**: a soft shadow edge, 20–50% deep with a 4–20 mm penumbra, at a random angle.
- **glare**: see the camera model above.
- **spec**: a sheen stripe of up to 8% of white.
- **tone**: S-curve strength 0.3–1.5.
- **gz**: a vertical gradient (brighter higher), 0.3 and 1 %/mm.
- **all**: every effect together, with gz from −0.3 to +1 %/mm.

| ΔE00 median / p90                                      | today (row-end refs) | 4 row-end refs, interpolated along x | **per-nub (rec.)**   | per-nub + vertical-ratio correction |
| ------------------------------------------------------ | -------------------- | ------------------------------------ | -------------------- | ----------------------------------- |
| row gradient (gx)                                      | 1.76 / 5.94          | 0.54 / 1.27                          | **0.17 / 0.36**      | 0.17 / 0.37                         |
| local soft shadow                                      | 1.72 / 11.1          | 2.13 / 5.39                          | **0.23 / 1.87**      | 0.23 / 1.84                         |
| glare + veil, K band 2 mm (K patch 1 mm from W)        | 0.25 / 0.55          | 0.19 / 0.39                          | 0.52 / 1.38          | —                                   |
| glare + veil, **K band 3 mm** (K patch ≥1.4 mm from W) | 0.25 / 0.55          | —                                    | **0.27 / 0.56**      | —                                   |
| specular sheen                                         | 0.22 / 0.50          | —                                    | **0.19 / 0.33**      | 0.19 / 0.37                         |
| tone curve                                             | 0.36 / 1.00          | —                                    | 0.35 / 1.01          | 0.35 / 1.01                         |
| vertical gradient 0.3 %/mm                             | 0.19 / 0.33          | —                                    | 0.58 / 0.72          | **0.22 / 0.43**                     |
| vertical gradient 1 %/mm                               | 0.18 / 0.64          | —                                    | 1.83 / 2.04          | **0.42 / 0.53**                     |
| **all combined**                                       | **4.73 / 14.1**      | 3.00 / 6.04                          | **1.22 / 2.66** (K3) | 1.16 / 3.43 (K2)                    |

Row-gradient sensitivity (end-to-end gradient → median / p90):

| Gradient | today       | per-nub     |
| -------- | ----------- | ----------- |
| 10%      | 0.74 / 1.54 | 0.16 / 0.39 |
| 20%      | 1.33 / 2.99 | 0.16 / 0.31 |
| 40%      | 2.37 / 5.70 | 0.16 / 0.31 |

**Findings.**

- **What per-nub fixes**: gradients and curvature along the row, broad shadows, specular sheen (it adds
  the same amount to all bands of a nub's column, so `kw` subtracts it), and veiling haze.
- **What it does not fix**:
  - The camera tone curve: about 0.35 / 1.0 for both designs. Neither two-point scheme can fix it. The
    K+W series (K5/10/15/50) on the plate could fit a global curve later.
  - Shadow edges that cut a nub between its W and colour patches. This is the residual p90 of about 1.9,
    with a long tail. The app should flag a nub when its W patch is not uniform (top vs bottom halves,
    left vs right) or when its W band reading jumps against its neighbours.
- **New error from vertical lighting.** The W and colour patch centres are 8.5 mm apart. A light 0.5 m
  away at 45° elevation gives about 0.4 %/mm on a vertical face (1/r² plus incidence). A desk lamp at
  25 cm gives about 1 %/mm, which is ΔE about 0.6–1.8.
  - **W above and below the colour** (interpolated) cancels it: 0.27 / 0.43 at 1 %/mm. But it costs a
    4 mm W band, a taller nub and worse bleed (§2b), and it puts W under the cone.
  - **K above and below** cannot help: K carries the offset, not the gain.
  - **Recommended instead**: measure the ratio W(colour height) / W(band height) on the row-end W nub,
    which is W over the whole wall, and divide out the ratio that the MC predicts with no lighting
    gradient (≈1.005 from the K-edge bleed). Then apply it to every nub of the row. This takes 1 %/mm from
    1.83 to 0.42.
    - It assumes that gz is uniform along the row.
    - With shadow edges in the scene it can add error (p90 3.4 vs 3.0 in "all"). So apply it only when the
      ratio differs from 1 by more than about 1.5%.
- **Glare** is the reason for the 3 mm K band. Its patch must stay at least 1.4 mm from the bright W.

**Expected accuracy gain.** Bleed and photo effects combined, per nub:

- **Typical home photo** (moderate gradient, a little glare): median ΔE00 from about 1–2 to about 0.4–0.6.
- **Bad photos** (side window, shadow over part of the row): p90 from about 6–14 to about 2–3.

## 4. Auto-detection: yes, an excellent fiducial

Every nub carries the same high-contrast signature: a dark K band under a bright, neutral, fixed-size W
rectangle (12 × 7 mm), on a black plinth and backdrop. Interior colours vary (dark K mixes, saturated C
against black), so the W band is the one feature that is identical on every nub.

**Browser algorithm** (canvas `getImageData`, typed arrays, < 100 ms at 2 MP):

1. Downscale to about 1200 px wide. Compute linear luminance Y and chroma.
2. Make a mask of "W-like" pixels: Y above an Otsu threshold of the image, low chroma (|a|,|b| small after a
   rough grey-world white balance).
3. Label connected components (two-pass union-find). Keep blobs with aspect width/height ≈ 12/7 ÷
   cos(elevation), from 1.3 to 2.2, and areas within a factor of 2 of the median blob.
4. Group blobs into rows: RANSAC a line through the centroids, then check equal spacing (pitch/width =
   14/12). The plan says how many nubs each row has and which rows have the end refs.
   - The right-end W ref shows as a _tall_ W blob (W from 3 mm to the cone).
   - The left-end K nub shows as a missing W blob.
   - Together they give orientation and identity, so the marker post is not needed.
5. Per blob, refine edges on the full-resolution image:
   - left/right: the half-maximum of the horizontal profile, which gives the axis x and the apparent
     diameter → px/mm horizontally;
   - top/bottom: the strongest vertical gradients, the K→W step and the W→colour step (fall back to
     +7 mm if the colour is pale) → px/mm vertically.
   - The ratio of vertical to horizontal px/mm gives the camera elevation. Warn if it is beyond about 35°,
     or if the camera is below the walls (the K band is then hidden by the front row).
6. Place the sampling boxes in mm from the K→W edge. The width is 40% of the diameter, centred on the axis:
   - K: −2.6 … −1.4
   - W: +2.5 … +4.5
   - colour: +10 … +14
   - roof photo: the existing cone box.
7. Sanity checks:
   - Compare the colour order against the plan (Hungarian match on predicted vs measured hue) to catch a
     wrong plate or a rotated photo.
   - Flag non-uniform W patches (shadow edges, §3) and clipped W (`CLIP_LIN`).
   - Let the user drag the boxes, as today.

Risks: a pale recipe (K5W95) has an almost invisible W→colour edge, so use the K→W edge plus mm offsets.
Glare can merge neighbouring W blobs at low resolution; the 2 mm gaps between nubs are 25–35 px at
typical phone resolution.

## 5. Cost

Computed with `cost.py` on 2 rows × 13 nubs (the current CMYKW calibration plate with K plinth and
backdrop). Tool changes are counted per layer as distinct filaments minus 1 (lower bound) to distinct
filaments (upper bound).

|                              | today     | recommended                                                              |
| ---------------------------- | --------- | ------------------------------------------------------------------------ |
| plate height                 | 34.5 mm   | 50.5 mm                                                                  |
| layers (0.2 mm)              | 172       | 252                                                                      |
| tool changes per plate       | 640 – 812 | 630 – 882                                                                |
| band filament (26 nubs)      | —         | K 4.9 g + W 11.5 g at ~45% effective fill (K 10.9 g + W 25.5 g if solid) |
| colour filament              | —         | −3.3 g (wall 10 → 8 mm of colour)                                        |
| taller plinth + backdrop (K) | —         | about +27 cm³ envelope → about 6–10 g K at typical plinth infill         |

**Why tool changes do not grow.** In band layers every nub prints only K, or only W. K layers need just
K, because the plinth and backdrop are K too. W layers need W + K (the plinth or backdrop in the same
layer), so 1–2 changes per layer. Today's mixed layers need about 4–5. The colour section shrinks from
10 to 8 mm, which offsets most of the added band layers. Print time grows mostly from the 80 extra
layers of simple single-filament perimeters, a few minutes, plus about 15–20 g of filament.

## 6. Camera geometry

- **Straight on (0°)**: everything is visible. The back row's K band sits 1 mm above the front cone tips
  (tier clearance unchanged).
- **Slightly above (10–20°, recommended)**: the back row gains 14.5·tan(e) of clearance (2.6 mm at 10°).
  The walls shorten only by cos e (0.94 at 20°). Bands stay large: at a typical 16–18 px/mm the K patch is
  about 20 px tall.
- **Below horizontal**: the front cones hide the back row's K band first. Auto-detect must catch this
  (step 5).
- **One photo for both rows** works as today. Frame height grows from about 35 to 51 mm of plate,
  which is still well within a landscape frame of a 193 mm wide plate.
- **Lights low in front** (below the camera, or a flash under it) cast front-row cone shadows onto the
  back row's lowest bands. Tell users to keep the light above the camera.

## 7. Risks and open points

1. **Slab approximation.** The cylinder curvature (r = 6 mm) and the real core behind the 1.2 mm shell
   are not modelled. The model's back reflector stands in for the core. Around-the-circumference transport
   does not matter for horizontal bands. The plinth is modelled as a coplanar K band.
2. **Model dependence of the W band factor.** The −1% W band bleed (and ±0.5% colour-dependent) comes
   from the shipped optics. Recalibrated optics shift it slightly. Recompute it from the fitted model, or
   fit it as one global scalar.
3. **The calibration target changes.** Today's patch sits 2–8 mm above a black plinth. Its fitted
   `whiteBase` 0.85 and the optics absorbed that geometry, and its bleed bias is small (ΔE 0.1–0.46).
   The new geometry needs a fresh calibration print. Old and new photos should not be mixed in one fit
   without a geometry flag.
4. **Shadow edges across a nub** stay the main residual (p90 about 1.9). Mitigate with the W-uniformity
   flag and by retaking the photo.
5. **Tone curve.** It is untouched by any per-nub scheme (about 0.35 / 1.0 ΔE). A global curve from the K+W
   series is the next lever.
6. **Glare model.** The PSF parameters are plausible phone values, not measured ones. If real halos are
   wider, raise the K band to 3.5 mm (in simulation: 0.22 / 0.47).
7. **Taller nubs** (24 mm, aspect 2:1). They are still stable for PLA at 12 mm diameter. The plate is
   16 mm taller, so check the printer's z clearance next to the prime tower and the backdrop.
8. **Simulation noise** in §2a is about ±0.4% / ΔE 0.3 per window. The dark-grey rows are noisier. The
   conclusions (3 mm colour margin, 7 mm W, 3 mm K, no groove) have margins well above it.
