# Transparent colours: why they look grey, and how to show them

Dec 28 2026, researcher. Status: proposal, no product code. Simulation and prototype only, **nothing here is checked on a print**. Code: branch `transpview-proto` (`app/proto/`, `app/sims/transpview_*.sim.ts`). No colour values are listed; L and C are CIELAB lightness and chroma.

## Conclusion

1. **The grey is mostly a fault in our optics, not the print.** A see-through filament with a high TD gets one grey absorption for all three channels, `14 / TD` (`muPriorAt`, `app/src/lib/filaments.ts`). At TD 100 that is 0.14 per mm: a 1.2 mm wall cannot absorb enough of any channel to be coloured. The albedo search stops at its end (0) without a word and the published colour is lost.
2. **The veil, the blur and the missing parts come from the drawing method**, three.js screen-space transmission.
3. **Fix the optics first** (small change), then replace the drawing by **depth peeling with our own R and T per wall**, an established WebGL2 method. No path tracing.
4. Real prints with thin tinted walls are paler than the spool, and dark on a dark ground. We show that as it is.

## Reproduction

Real app, example `colours.3mf`, set Cyan, Magenta, Yellow marked see-through with TD 100: the same greyed pink and beige swatches and the same blurred veil as in the owner's pictures. That her set had such TDs is an inference from this match. TD 100 is common: filamentcolors.xyz gives its top value ("at least 100") to most clear and many tinted spools, SUNLU Transparent Orange among them. With the SUNLU four, orange (TD 100) turns greyish pink while red and blue (no TD, so our default 2.5 mm) are drawn **opaque**. Both are wrong for spools the owner calls "see-through like colored glass".

## 1. Swatches: where the colour goes

Seven target colours like those in her picture, mean chroma 53.9, nearest mix chosen anew at each stage. The order of the stages affects the shares.

| Stage (CMY, TD 100)                                                 | Mean chroma | Mean dE00 to target | Share of the loss |
| ------------------------------------------------------------------- | ----------- | ------------------- | ----------------- |
| Today                                                               | 17.7        | 25.0                |                   |
| (b) Tint read as a tint (`transparentOptics`) instead of `muPrior`  | 40.1        | 14.3                | 62 %              |
| (c) Hollow part seen over white instead of "interior light is lost" | 50.1        | 11.2                | 28 %              |
| (a) Left: thin walls and the reach of three filaments               | (53.9)      |                     | 10 %              |

- (b) at TD 30: 36.9 today, 40.1 with the tint. Without a TD: 51.1 today, but only because the filament is treated as opaque.
- (c) `rback` counts light that enters the interior as lost. That is a deliberate bound for opaque walls. For a see-through wall it means "in front of a black hole". Over black even right optics give chroma 9.7.
- (d) Match: "Closest colour" gave the same 12 mixes as "Keep hue" in both sets, so no measurable share (I did not confirm separately that the click solved again). The SUNLU set has no yellow or green: mean chroma stays near 20 with any optics, only the distance improves (21.6 to 16.3 to 14.6 dE00).
- (e) Display: no loss. Dividing by the white level 0.85 only lightens.
- (a) depends on the real tint strength, which is **assumed** (published colour = light passed by 5 mm). Hollow magenta part over white: chroma 73, 67, 49 for 2.5, 5, 10 mm.

**What a published colour means:** filamentcolors.xyz measures printed swatches with a colorimeter; its page does not say what lies behind them. Prusa says colour and TD are measured, not how. For the manufacturer colours in OpenPrintTag I found no method. So none is known to be a transmission colour.

## 2. 3D view

- **Parts behind missing:** three.js draws opaque objects into a buffer and see-through ones read only that buffer. They never see each other (stated by its maintainers).
- **Blur:** roughness 0.12 to 0.37 reads a blurred copy, at half resolution (`Viewer.tsx`, `transmissionResolutionScale`).
- **Veil:** the mean transmission is the blend weight and the rest is painted with the swatch, which is already grey. The tint is then multiplied by that mean a second time.
- **Wrong depth:** one crossing of 1.2 mm for the whole model (`previewOptics.ts`), whatever the part's walls, back wall or infill. `SCATTER_LOSS` 0.5 is a hand value.
- **Odd overlaps:** all faces of a material are drawn unsorted; which inner face wins depends on triangle order.

Test scene, mean chroma over the parts: today 6.5; right optics with today's drawing 38.3; both 44.7. So optics are about five sixths of the greyness, while drawing causes all of the blur and missing parts.

## 3. Established methods

| Method                                             | Order                      | True thickness            | R and T per layer        | Overlapping, touching, open meshes                          | Cost on a phone                     | For our three.js 0.187 (WebGL2)                                                                                 |
| -------------------------------------------------- | -------------------------- | ------------------------- | ------------------------ | ----------------------------------------------------------- | ----------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| **Depth peeling**                                  | exact to N layers          | yes, every entry and exit | yes                      | overlap right; touching faces need a tie rule; open mesh ok | N geometry passes, 8 bytes/px/layer | demo by gkjohnson, MIT, not a package; about 200 lines                                                          |
| Dual depth peeling                                 | exact                      | yes                       | needs two-ended blending | same                                                        | N/2 + 1 passes, float blending      | Babylon.js has it (Apache-2.0, 5 passes = 10 layers, WebGL2, no refraction); not for three.js                   |
| Per-pixel lists                                    | exact                      | yes                       | yes                      | same                                                        | one pass, unbounded memory          | needs storage buffers: WebGPU only                                                                              |
| Weighted blended                                   | approximate                | no                        | no, alpha only           | overlap wrong for strong tints                              | one pass                            | ships in three.js for WebGPURenderer only (`OITPassNode`, excludes transmission); `three-wboit`, MIT, last 2023 |
| Moment-based                                       | approximate                | approximate               | no                       | fails with many surfaces (authors)                          | two passes                          | none found                                                                                                      |
| Sorted triangles                                   | wrong where they intersect | no                        | alpha only               | flips while turning                                         | sort per frame                      | built in per object only                                                                                        |
| Stochastic, accumulated                            | right on average           | no                        | alpha only               | ok                                                          | one pass, noisy until still         | `alphaHash` in three.js                                                                                         |
| Entry and exit depth with absorption (glTF volume) | one body at a time         | yes, convex closed bodies | T only                   | overlap wrong                                               | two passes                          | glTF's `thickness` is a baked stand-in and needs a closed mesh                                                  |
| Screen-space transmission (now)                    | none between parts         | no                        | no                       | see section 2                                               | one extra pass                      | built in                                                                                                        |

**Others.** Babylon.js: dual depth peeling. three.js product viewers: screen-space transmission with the same limit. PrusaSlicer's colour preview does not show filament transparency (its blog); Bambu Studio users set an opacity on the filament colour by hand (forum). Film and dental software trace paths; `three-gpu-pathtracer` (MIT) could make an optional still picture, not proposed. VTK and model-viewer were not verified.

**Choice: depth peeling.** Exact, WebGL2, and the only listed method available to us that gives every wall crossing. **Fallback:** the same method with 4 layers at half resolution while the view moves, full resolution and edge smoothing when it stops; without float textures, the opaque view.

## 4. Proposal: one set of optics, one composition

Per recipe a small table of wall reflectance R(t) and transmittance T(t), three channels, from adding-doubling with a refracting surface. Every view composes from back to front:

`colour = R(wall) + T(wall) x colour behind`, wall = min(1.2 mm / cos of the refracted angle, half the path); infill between walls as absorption at its density; solid parts use the full path.

**The starting formula R + T² B / (1 - R B) was tested and is right only for a sheet lying flat on a board.** There light reaches the background only through the sheet. A body standing in a room has its background lit from the side, so light passes once. Against a 3D Monte Carlo with refraction (even light; tinted slabs, hollow and solid cubes, two cubes behind each other), mean dE00:

| Rule                        | 3 flat slabs | 7 bodies |
| --------------------------- | ------------ | -------- |
| Today's three.js parameters | 23.9         | 12.6     |
| Absorption and surface only | 20.9         | 7.8      |
| R + T² B / (1 - R B)        | **4.4**      | 13.6     |
| **R + T B**                 | 16.6         | **3.3**  |
| R + T B / (1 - R B)         | 19.5         | 4.2      |

All rows got the tint optics, so this compares drawing alone. The rule was picked on these same scenes; the build step needs new ones as its test. Worst bodies: solid cube 8.6, two cubes in line 8.1.

**Not right in real time:** the shifted image through solid bodies (refraction); light spreading sideways; coloured shadows on the floor. **Matters most: frosting.** Printed ridges blur what is far behind while things in contact stay clear; our older note puts direct light at 3 to 7 % as printed. The prototype is therefore too glassy. Do not add a made-up blur: it needs a measured spread angle, and 3C.2 does not measure one. Also open: mixes in a standing wall look different level and from above (stripes side by side or behind each other; mean 14 dE00 in `transparent-filaments.md`); the prototype averages them.

**Cost.** Software rendering, 1100 x 860 (no real GPU was available, so **laptop and phone times are unknown**): 6,000 triangles: now 626 ms, 8 layers 245 ms, 12 layers 394 ms. 989,000 triangles: now 2.0 s, 8 layers 2.6 s, half size 2.7 s, so there vertices are the limit, not pixels. Memory 8 bytes per pixel and layer: about 80 MB for 8 layers at 1440 x 900. Table: 3.3 ms per thickness and channel, about 0.3 s per recipe at 32 thicknesses, in a worker.

**What 3C.2 settles:** cloudiness and absorption of Clear, one tint strength, and the surface form. They already meet in one value, `SEE_THROUGH_FORM` (`lib/seeThrough.ts`); steps 1 to 3 must read it. It does not test hollow parts, frosting or a part in front of a distant background.

## 5. Drawing a see-through colour

Mock-ups with predicted colours: (1) half on white, half on black; (2) small checker; (3) on white with a dark corner. The research recommended 3. **The owner chose 2, the small checker (Dec 28), and it is built:** light squares are the recipe as a hollow part over white (the colour that is matched), dark squares the same over the dark tone of the 3D view's checker floor. Both are predictions, so a mix that lets little through shows a faint checker. Opaque colours stay plain; no text, the accessible name says transparent.

## Steps

1. **Tint optics for see-through filaments in mixes (small; plainly a bug).** Pass `transparentInit: 'A'` from the app's estimate callers (`userState/estimates.ts`, `buildSetTable` in `filaments.ts`, `sets.ts`). **Keep the default of `modelFromSet` at 'B'**: the frozen test code (`sims/lib/s3cPlateSteps.ts`) calls it without the option. `quickOptics` gets the same optics. TD is then unused for these filaments. Leave `runCalibration.ts` alone. Put the option into the stored-estimate key only for sets with a see-through filament. Tests: sets without one byte-equal (`presetModelsPreG1`); s3c rehearsal unchanged; new: a tinted filament with TD 100 keeps its hue and at least the chroma of its optics, and TD 100 and no TD give the same colour.
2. **Checker swatch (done).** Recipes containing a see-through filament are predicted as a hollow part over white and over the dark floor tone (`lightmodel/hollow.ts`, cavity with a Lambert backing); matching uses white. Opaque recipes untouched. Calibration fit tables do not carry it yet: their see-through mixes keep the wall value and a plain swatch.
3. **R and T tables (medium).** `lib/lightmodel/v2/slabTable.ts` in a worker, cached by optics. Test against the kernel on slabs over white and black, and new 3D scenes fixed beforehand, limit set before running.
4. **Peeling renderer (large).** `viewerPeel.ts` replaces the transmissive materials and `previewOptics`' hand values: 8 layers, opaque parts in the first pass, front to back, ties of touching faces broken by part id. **Pair entry and exit by closed shell (`partIds`), not by colour region:** painted colours share one mesh, and the prototype pairs by region. Unpaired faces count as a wall without infill. Tests: layer order on two overlapping cubes, touching cubes, an open mesh, pixel colour against the table (`viewerColour.spec.ts` style), both browsers. Measure on the owner's laptop and phone before it becomes the default; otherwise the fallback.
5. **After 3C.2:** set `SEE_THROUGH_FORM`. Then stripes by view angle, and frosting once a spread angle is measured.

**Saved projects:** locked and hand-set mixes stay. For sets with a see-through filament the estimate is recomputed once (99 s for three filaments here) and automatic mixes can change, shown by the existing undo step "Update colours for the new estimate". Other sets: no change. Exports change only through changed mixes.

## Decision needed

Step 1 changes a recorded rule: the start 'B' may change only by the result of the see-through print (`decisions.md`, 3C gap G1). Reason to do it now: 'B' was kept as a neutral default, but it cannot represent a tint at a high TD. The registered baseline stays frozen, and the print still decides the strengths.

Closed questions touched: "The hollow interior" (evidence index). Not reopened: opaque walls keep `rback`; only recipes with a declared see-through filament are seen against a stated background.

## Sources

[three.js on transmission](https://discourse.threejs.org/t/objects-with-transmission-not-showing-objects-behind/47113), [depth peeling demo](https://github.com/gkjohnson/three-depthpeeling-demo) and [its discussion](https://discourse.threejs.org/t/demo-order-independent-transparency-with-depth-peeling/88044), [Babylon.js](https://doc.babylonjs.com/features/featuresDeepDive/materials/advanced/transparent_rendering), [moment-based](https://cg.ivd.kit.edu/publications/2018/mboit/Muenstermann2018-MBOIT.pdf), [weighted blended](https://jcgt.org/published/0002/02/09/) (cited by three.js, not read), [stochastic](https://www.cse.chalmers.se/~d00sint/StochasticTransparency_I3D2010.pdf), [glTF volume](https://github.com/KhronosGroup/glTF/blob/main/extensions/2.0/Khronos/KHR_materials_volume/README.md), [filamentcolors.xyz](https://filamentcolors.xyz/about/), [Prusa TD table](https://help.prusa3d.com/article/hueforge-filament-transparency-values-and-hexcodes_762314), [Prusa blog](https://blog.prusa3d.com/lets-play-with-filament-transparency-how-to-make-amazing-lifelike-color-photos-with-simple-color-change_104338/), [Bambu forum](https://forum.bambulab.com/t/how-to-define-filament-color-as-transparent/15299). Per-pixel lists, dual peeling costs and stochastic cost: general knowledge, not looked up.

## Test of the composition (fixed Dec 28, before the run)

The rule `R + T B` was picked on the scenes of section 4, so they are no test. The test is `app/sims/peel_scenes.sim.ts` (GitHub, `sim.yml`): the composition of the view (`app/src/lib/peelCompose.ts`, walls 1.2 mm, infill 5 %, tables of `lib/lightmodel/v2/slabTable.ts`) against the 3D Monte Carlo of section 4 (even light, refraction, 120 000 photons per channel; as there and as in the tables, the gloss off the outside of the first surface is not counted). Twelve new scenes with new tints and arrangements, three rays each, written in the script: a small solid cube; hollow cubes of 14 and 30 mm (the large one over black); a thin solid wall; two parts in a line; a solid part inside a hollow one; two nested hollow parts; two touching parts; three thin sheets in a row; a hollow part 40 mm above a black floor; a narrow hollow box; two overlapping parts.

**Limit:** mean dE00 over the 36 rays at most 5, no scene's mean above 12, and the mean below both "absorption and the surfaces only" and today's three.js parameters. Both numbers are a stated allowance, not derived: 1.5 and 1.4 times what the rule gave on the scenes it was picked on (3.3 and 8.6). A miss stops the work. The script was checked once on the research's solid magenta cube only (8.5 there, 8.6 then).

Not in this test, and left out of the view: refraction shifting the image, light spreading sideways through a part (a solid body is taken as a flat slab), frosting from printed ridges, coloured shadows, angle dependence of the surface reflection, the layering of a mix in a standing wall, the thicker or thinner top and bottom shells (every face is a wall), crossings past the eighth.

**Result (run 52376773430, commit d3e67b67): MISSED.** Mean dE00 5.30 (limit 5), worst scene 15.06 (limit 12). Absorption and the surfaces only: 16.52; today's parameters: 18.94. Scene means: small solid cube 2.49, hollow 14 mm 1.99, hollow 30 mm on black 3.07, thin solid wall 3.48, orange before solid purple 11.00, solid teal inside hollow clear 15.06, nested hollow 4.33, touching 6.01, three sheets 3.67, over black floor 3.03, narrow box 0.88, overlapping 8.58. In the two worst, the view is much darker than the reference (L about 45 against 61, 38 against 48): a solid part behind or inside a wall is taken as a flat slab. That reading is a guess, not tested. These scenes are now seen: a changed rule needs new ones. Step 4 is stopped.

## What the first rule left out, and the rule that passed (Dec 28)

**Conclusion.** `R + T B` puts all light behind a wall on the one ray behind it. A wall that scatters is lit from all round. In the two worst scenes the ray behind a wall ends in a dark body, so the wall went dark too. The rule below splits the light that goes straight through from the light that is scattered, and lights the second from the surroundings of the face. On 12 new scenes, registered with the same limits before one run, it gave a mean dE00 of **3.04** (limit 5) and a worst scene of **9.50** (limit 12): PASSED. `R + T B` on the same scenes: 7.37 and 16.00.

**The reference was checked first.** Against adding-doubling on wide flat sheets the Monte Carlo is within 0.21 dE00 once a sheet lies 0.01 mm above the floor. The first scenes glued parts to the floor, without a surface between them: up to 5.8 dE00 wrong for a wide sheet, but almost nothing for the two worst scenes (red 0.362 against 0.369, 0.220 against 0.221). So the miss was the rule's, not the reference's.

**Causes, one at a time** (reference with one thing switched off, `app/sims/peel_diag.sim.ts`; red channel, first ray):

| Scene                      | All   | No scattering | No outside gloss | No infill |
| -------------------------- | ----- | ------------- | ---------------- | --------- |
| orange before solid purple | 0.369 | 0.117         | 0.330            | 0.336     |
| solid teal in hollow clear | 0.221 | 0.060         | 0.198            | 0.195     |

Most of the light in both views is scattered light. The solid bodies alone give only 0.027 and 0.008, so the missing light comes from the walls in front, not from inside the dark body. Light through the sides of a solid body is a second, separate cause: it is what made the solid magenta cube too dark.

**The rule** (`app/src/lib/peelLight.ts`, `composeLit`, on branch `peel-rule`). It is the volume rendering equation with emission and absorption (Max 1995): straight transmission times what is behind, plus a source term. The source term is scattered light in a mean surrounding radiance, which is what ambient light volumes and irradiance probes store. No factor is fitted. For each crossing, front to back, per channel:

```
f1 = Fresnel(cos)   f0 = Fresnel(1)   q = exp(-mut * mm)     f2 = far face (f1 for a wall)
e  = (1-f1) / (1 - f1*f2*q*q)
d  = e*(1-f2)*q                      straight through
s  = e*(1-f1)*f2*q*q                 echo of the far face      (d0, s0: the same with f1 = f2 = f0)
r  = s + (1-f1)/(1-f0) * max(0, R(mm) - s0)
t  =     (1-f1)/(1-f0) * max(0, T(mm) - d0)
color += through * ((gloss + r)*Ef + t*Eb + sides)            gloss = f1, 0 on the first crossing of the ray
through *= d
```

- `R(mm)`, `T(mm)`: the tables of `slabTable.ts`. `mm`: as before, wall / cos inside, at most half the way to the partner; for a solid part the way to the next surface.
- `Ef`, `Eb`: mean radiance on the two faces. Outside: the hemisphere light of the face's normal, `(1+nz)/2 * sky + (1-nz)/2 * ground`, which the viewer's lights already give. Inside a walled part: its own light `Ein = Eout * Q*td / (1 - Q*rd)`, with `Q = exp(-mua * infill * chord)` and `td`, `rd` the diffuse transmittance and reflectance of one wall (`adDiffuseTransmittance`, `adValue().diffuser.rs`). `Eout` is the mean light around, or `Ein` of the part it stands in.
- `chord = 4 V / S` of the part's shell (mean chord, Cauchy), computed once from the mesh.
- `sides` (solid parts only): `((1-f1) * (alb*(1-q) + q*f2)) * (p(chord) - p(2*mm)) * Emean`, `p(x) = (1-ri) / (1-ri + mua*x)`: the share of light set free in a body that gets out. The table's slab has the mean chord `2 mm`, the body `4 V / S`. Zero for a wide sheet.
- Infill between two crossings of a walled part: `q = exp(-mut * infill * mm)`, `color += through * alb*(1-q)*Ein`, `through *= q`.
- Surfaces inside a later part are skipped (a later part replaces an earlier one), as slicing does.
- Per part and channel the shader needs one precomputed `Ein` ratio and `chord`; per recipe `mut`, `alb`, `td`, `rd`. All else is known per pixel. It needs the next crossing and the partner, as `composeRay` does.

Known answers (`peelLight.test.ts`): with no absorption and even light the result is 1 less the first gloss (within 0.03); a wide solid sheet gives the slab table.

**Chosen on the 19 seen scenes:** mean 2.18, worst 6.40 (`R + T B`: 4.58 and 15.30, `app/sims/peel_seen.sim.ts`). Each part switched off:

| Left out                                       | Mean | Worst |
| ---------------------------------------------- | ---- | ----- |
| nothing                                        | 2.18 | 6.40  |
| light of the surroundings (all faces lit by 1) | 4.42 | 9.45  |
| light through the sides of solid bodies        | 2.58 | 9.07  |
| scattering in the infill                       | 2.60 | 6.41  |
| split of straight and scattered light          | 2.39 | 5.48  |
| gloss of later surfaces                        | 1.96 | 4.73  |

The gloss is kept although the scenes score better without it: leaving it out loses light that is really reflected. The likely reason is that it reflects an open sky, while the part in front covers some of it (not tested).

**The test** (`app/sims/peel_scenes2.sim.ts`, commit ee3f7dea, run 52391697689, 120 000 photons, 0.01 mm gap). Scene means, new rule and `R + T B`: solid blue cube 0.97 / 8.24; solid lime block on black 1.44 / 6.03; solid rose in hollow amber 0.45 / 6.23; solid dark red in hollow clear on black 3.82 / 2.04; solid amber before hollow blue 3.49 / 12.72; hollow smoke before solid lime 1.92 / 6.84; clear shell, amber shell, blue core 2.31 / 16.00; overlapping hollow rose and blue 9.50 / 13.32; solid clear with solid dark red core 7.48 / 7.09; hollow lime from below 1.50 / 1.10; rose plate on black 1.55 / 1.67; three hollow cubes 2.04 / 7.13. Added after the run, on the same scenes and seeds (run 52403768146, same numbers for both rules): absorption and the two surfaces only 27.18, today's three.js parameters 22.27, so the registered condition "better than both" holds. The scenes are now seen: a changed rule needs new ones.

**Known limits.**

- One ray of the overlapping scene is 21.98 off (the other two about 3): it enters the edge of a top wall and total reflection guides it along the wall. With refraction switched off in the reference it is back in line with its neighbours. Bright edges of this kind are not drawn.
- A dark core inside a solid clear body also darkens the clear body; the rule does not know this (7.5, view too light).
- A wide sheet lying on a white floor stays 13.9 off (13.8 before): it shades the floor under it, and the rule takes the floor as fully lit. A sheet or part on a white plate needs the floor's own shading.
- The rule is only tested in even light, on boxes, with assumed optics, and in TypeScript. The shader, the viewer's lights and a print are not tested.

## Step 4 as built

On for everyone since Dec 29, with `?peel=0` to compare and the fallbacks of `lib/peelSetup.ts` (decisions.md). What "behind `?peel`" says below is how it was built.

`components/viewerPeel.ts` peels, `components/peelShader.ts` composes (`composeLit`) and `lib/peelLight.ts` is the same rule in TypeScript; `e2e/peel.spec.ts` compares them per pixel on the GPU (nested shells, side light, painted and solid parts). Behind the link until the speed is measured on real devices. `lib/peelCompose.ts` is the first rule, now read only by the sims.

**Lights.** A face's `Ef`/`Eb` is the shade the opaque view gives its outward normal (ambient, hemisphere and directional lights; an open shell: the side seen). The mean light around a free part is the same rig averaged over all directions: ambient + (sky + ground) / 2 + a quarter of each directional light. No new number. Source light is divided by the white level as opaque colours are. The rule was tested in even light only.

**Choices the test does not cover.** A painted shell has several recipes: each face takes its own, and what fills the shell (inner light, infill) takes that of its first face on the ray. The highlight fades the other rows' faces, not their infill; a selected see-through part is outlined instead and nothing fades.

**Known limits of the viewer, beyond those of the rule.** A solid part is drawn from an entry to the next see-through surface: where its exit lies behind an opaque surface (an opaque core or base inside or through it) or past the eighth crossing, it is not drawn in front of that. A walled part draws there. Fixing it changes the rule and needs new scenes. Moving, only four crossings are peeled.

**Touching faces (Dec 29).** A core in its cavity, or two parts face against face, give coincident surfaces. Which one is peeled first was decided by the last bits of depth, pixel by pixel, and whether a refracted way ended on the core by a second look 0.05 mm aside, which on a slanted face read another pixel: speckle streaks. Now the solids decide the order (`orderContacts`: the later part replaces the earlier one; no reflection at the contact, as in the Monte Carlo), and contact with an opaque surface is read in the pixel the face was read in. A second cause in the same place: the peeled layers had a 24-bit depth buffer, which rounded two neighbouring keys, two faces that touch, into one, so that a crossing was lost (Mesa, in WebKit; the keys now use every other step of it). Pixels off the composition on exact crossings, before -> after, Chromium and WebKit, of 10 000 to 25 000 (`e2e/peel.spec.ts`, "peel touching"; the rest lie on edges): a core in its cavity (same and other triangles, round, one side) 93-537 -> 14-108, clear on clear 1881-4830 -> 11-124, partly touching 1963-1984 -> 15-39. Against the Monte Carlo (16 mm clear cube, 10 mm maroon core, 8-bit sRGB red, four rays): touching 149, 150, 212, 153 (view 148, 148, 204, 146), with a 0.1 mm gap 175, 176, 237, 182 (view 191, 191, 251, 190). So a touching core really darkens the clear part, by about 25 levels; with a gap the view is 8 to 16 levels too light.

**Known limit: a cavity with an opaque core and a gap (Dec 30).** The missing piece is the light that reaches the clear wall from behind. The composition takes it as that of the open surroundings (the `st * back` term of a slab crossing); in a cavity it is what the cavity returns, which enters mostly through the other walls. Same scene, red of the first point, Monte Carlo / view: touching maroon 149/148, touching black 111/110, gap black 146/164, gap maroon 175/191, gap white 251/251. With that term removed the view gives 122 (black) and 158 (maroon), so the truth is about half of the open light for a black or maroon core and all of it for a white one. The error is not light passed to and fro between core and wall (it is there with a black core), and a way reflected back at the cavity face, my earlier guess, is only about 5 of the 18 levels. It depends on all the walls of the cavity, not on the ray, so it does not follow from the composition and is left. Size: up to 18 levels too light, in this one scene (16 mm cube, 3 mm walls).

**Rest pictures and edges (Dec 30).** The ragged edges of a core seen through a clear wall are the screen lookups of the ray search at a face's edge: 16 jittered pictures at rest give the same edges as 4, so sampling does not remove them.

**Behind opaque surfaces (Dec 29).** See-through crossings behind an opaque surface are peeled too (they come last, so they take only free layers), marked, and read by the search alone; the picture is composed as before. Without them a way that leaves the part behind an opaque core seemed to stay in it and left stepped patches. `app/sims/lib/peelShapeRules.ts`, which the rule was scored with, still drops them: scores against that reference implementation are not evidence for this part. The 24 seen scenes through the app path, mean dE00 before and after: edges 2.48 / 2.46 and 3.07 / 3.05, faces 3.60 / 3.52 and 3.11 / 3.09; one scene's edges are 0.05 worse. The opaque surface itself is still one per pixel, so its mirrored images are striped.

**Steps.** The search samples 6 points per mean chord and meets a later see-through part only at a sample, so the outline of an inner part seen through the bent ray is saw-toothed. On a clear cube with a see-through cube inside, the pixels that differ from exact geometry are 6771 of 140407 at 6 samples, 3469 at 12, 2167 at 24, 1267 at 48. More samples cost in proportion and change the rule. The crossings are missed, not placed coarsely: of the 6771, 5970 are rays on which no sample fell inside the inner cube (median length inside: a quarter of a step), 145 had one and still missed it, 566 are reported where there is none. Found ones are placed 0.44 of a step late, which changes a path length, not the outline. Refining the found interval (bisection, secant) therefore cannot remove the teeth and was not built.

The `?peel` readout offers 6, 12 and 24 samples per chord (default 6, the rule), to be timed on real devices; it goes when the count is chosen. The 24 seen scenes through the app path, mean / worst dE00 (llvmpipe, 1000 x 1000):

| samples          | set 1 edges | set 1 faces | set 2 edges | set 2 faces | ms per picture, set 1 / 2 |
| ---------------- | ----------- | ----------- | ----------- | ----------- | ------------------------- |
| 6                | 2.46 / 6.40 | 3.50 / 7.26 | 3.05 / 4.75 | 3.08 / 5.82 | 383 / 318                 |
| 12               | 2.47 / 6.40 | 3.49 / 7.26 | 3.05 / 4.75 | 3.09 / 5.82 | 507 / 379                 |
| 24               | 2.46 / 6.40 | 3.45 / 7.26 | 3.05 / 4.75 | 3.09 / 5.82 | 593 / 425                 |
| 48 (not offered) | 2.46 / 6.40 | 3.45 / 7.26 | 3.05 / 4.75 | 3.14 / 5.82 | 816 / 532                 |

**What a rule has per crossing:** distance, shell, row, facing, cosine, light on the face, solid or walled, the shell's mean chord, and per pixel the opaque colour behind. **What it has not:** anything else about a shell away from the ray. Numbers per shell computed once on the CPU cost nothing per pixel; light gathered from neighbouring pixels would cost further passes.

Chosen here: the crossings are kept as 8 bytes per pixel and layer (plus 4 of depth), so about 16 MB per layer at 1440 x 900; a row is peeled by the old 5 % rule read from its table; the opaque view's edge smoothing is matched by 4 jittered frames at rest.

## Edges, and opaque surfaces inside a part (Dec 29)

**Conclusion.** Real edges are crisp, and the view faded them because it takes the straight ray. The light is now followed as it bends into the plastic and is totally reflected at the neighbouring face, through the layers that are already peeled. On 10 new scenes (registered, one run) edges give a mean dE00 of **3.10** (limit 5), worst scene **4.76** (limit 12); today's rule 22.68 and 49.73. Faces: 3.10 and 5.80, before 4.57 and 12.86. PASSED. No extra pass is needed. Code: branch `peel-edges`, `app/src/lib/peelTrace.ts`, `peelLight.ts`, `lightmodel/v2/contactTable.ts`. Not in the app yet.

**Cause, against the Monte Carlo** (20 mm cube, tinted, red / green / blue, distance from the silhouette):

| Part   | From the edge | Reference             | Today's rule          |
| ------ | ------------- | --------------------- | --------------------- |
| solid  | 0.1 mm        | 0.351 / 0.019 / 0.060 | 0.748 / 0.574 / 0.672 |
| solid  | 1 mm          | 0.358 / 0.013 / 0.060 | 0.579 / 0.053 / 0.279 |
| solid  | 4 mm          | 0.348 / 0.008 / 0.037 | 0.407 / 0.009 / 0.050 |
| hollow | 0.1 mm        | 0.463 / 0.020 / 0.076 | 0.790 / 0.532 / 0.682 |
| hollow | 1.5 mm        | 0.656 / 0.042 / 0.270 | 0.639 / 0.042 / 0.272 |

- Solid: the straight ray leaves the neighbouring face after no distance. In plastic of index 1.459 light that came in through one face meets a face at a right angle to it at a cosine of at most 1 / n = 0.685; it can leave only above 0.728. So it never leaves there: it is reflected and goes on to the far side. The colour is the same up to the edge.
- Hollow: next to every edge, the front ones too, lies the neighbouring wall seen end on. It guides the light along itself. The reference shows a darker rim one wall wide with a sharp border.
- A cylinder or sphere has no such corner, but at its rim the bent way is 1.4 radii, not 0: also no fading, only the growing gloss.
- For the same reason a solid part shows the floor only where the light meets the opposite face. Today's rule shows the floor through every pair of faces.

**Method.** Image-space refraction (Wyman 2005) with total internal reflection (Davis and Wyman 2007).

1. Refract the camera ray at the entry (Snell). March through the peeled layers of the pixels it passes, in steps of a sixth of the part's mean chord (at most 24), then halve 5 times. The face it leaves through is the layer nearest to the last point inside; its plane gives the exact distance.
2. If the inside Fresnel reflectance there is 1, reflect and go on, at most 3 times. Otherwise stop. Result: length `mm`, exit reflectance `f2`, exit normal, and whether it was reflected (`bent`).
3. Solid part: the rule of Dec 28 with this `mm` and `f2`. If `bent`, the straight share `d` sees the hemisphere light at the exit's normal, not the pixel behind: `color += through * d * E(exit)`, `through = 0`.
4. Walled part, front faces: at the point where the ray has crossed its own wall, look in 8 directions along the face, 2 walls far, for a face less than one wall away (or take the one it met first). If the ray meets that face beyond the critical angle, it is guided: follow its direction along that wall (the length divided by that share of the direction) until it can leave. Then, with `q = exp(-mut * mm)`:
   `color += through * (gloss*Ef + (1-f1) * (q*(1-f2)*E(exit) + (alb*(1-q) + q*f2) * p(2*wall) * (Emean + Ein)/2))`, `through = 0`. `p` and the light terms are those of Dec 28.
5. If another part replaces this one on the way, the reflected light is taken as mixed there (`f2 = 1`); before any reflection the old rule stays.

The step, halving and direction counts are resolution, not tuning: half or double the steps, or 4 or 16 directions, changes the mean error by at most 0.04 dE00.

**Opaque surfaces.**

- _Opaque core or base in a solid part._ The way ends on it. A layer printed onto an opaque ground is the adding equation (Saunderson's correction is its case without a layer): `r0 + a*rho / (1 - b*rho)`, with `r0`, `a`, `b` by thickness from adding-doubling (`contactTable.ts`, 53 ms per recipe; three more table rows, or two texels more per node). `a*rho` is `a` times the opaque colour as drawn; `rho` below is that colour over the mean light. Light through the sides, as on Dec 28: `(1-f1) * (alb*(1-q) + q*rho) * (p(chord, G) - p(4*mm, 1-rho)) * Emean`, `p(x, g) = (1-ri) / (1-ri + mua*x + g)`. `G` is per part and channel: the sum of `(1 - rho)` times the area of opaque surface in or on it, over its free surface. `chord` leaves out the volume of the core. Compute both once on the CPU from the opaque triangles that lie in or on the part.
- _Opaque core in a walled part._ It is drawn as lit in the open but has only the light of the hollow: multiply what is behind by `Ein / Emean`.
- _Exit past the layer limit._ The mean chord `4 V / S` (no longer than the way to the opaque surface) with the entry's reflectance. This is the expected length of a way through a body. An entry past the limit is still not drawn.
- The floor is not an opaque surface in this sense: it touches undersides and must not end a way.

**What the shader needs.** The normal of each crossing (today only its cosine is kept): a third 32-bit channel per layer in the same peel pass, so about 4 bytes more per pixel and layer (8 if the format must have four channels). The opaque depth and a flag "printed, not floor" (the alpha of the opaque pass). Everything else is in the compose pass. Cost by count: 19 pixels looked up per screen pixel on average over the test rays, 122 at most, each up to 8 layer reads. Many rays there were chosen at edges, so a whole picture should be cheaper. **The time on a real GPU is not measured.** While the view moves, the old rule could stay.

**Tests.** Rays chosen by the geometry alone: 0.1, 0.5 and 1 mm inside the silhouette, 0.5 mm beside a front edge; faces on a grid.

| Set (commit, run)                                                                | Edges: mean, worst | Before       | Faces: mean, worst | Before      |
| -------------------------------------------------------------------------------- | ------------------ | ------------ | ------------------ | ----------- |
| 1: 14 scenes, `sims/peel_edges.sim.ts` (155bedc8, 52437459307)                   | 3.05, 7.88         | 18.82, 36.34 | 3.74, 7.31         | 5.55, 11.70 |
| 2: 10 scenes, bottom edge too, `sims/peel_edges2.sim.ts` (591e90ef, 52438761767) | 3.10, 4.76         | 22.68, 49.73 | 3.10, 5.80         | 4.57, 12.86 |

Set 1 passed, but a picture made after it showed two faults it had no rays for: a part on the floor faded at its bottom edge, and the rim was missed where faces meet at a flat angle. Both were faults of the search. They were mended and set 2 registered. Both sets are now seen. Shapes in them: boxes, prisms of 3 to 12 sides, cylinders, a sphere, five opaque cores, two opaque bases, one scene past the layer limit. The 31 older scenes: mean 2.36, worst 9.18 (before 2.54 and 9.46).

**Not covered.**

- Faces of hollow parts low over a floor are 9 to 14 too light on single rays: the part shades the floor under it. This is the known limit of Dec 28 and now the largest one.
- After a reflection the light ends in the mean light, not in the part that really stands there (one ray 18 off in the old overlapping scene).
- The ray does not know what an opaque surface hides from the camera.
- The image behind is not shifted. The back edges of a hollow part get no rim. A see-through core does not darken the solid part around it.
- Folds flatter than 33 degrees and parts that leave the screen: the old rule or the mean chord.
- Meshes with many small triangles, painted parts, the viewer's directional lights, perspective, the shader and a print are not tested. The simulated pixel was 0.05 mm.

**The swatch of a solid part is too dark.** Yellow, 20 mm, attenuation 5 mm (red / green):

| Case                                        | Red / green   |
| ------------------------------------------- | ------------- |
| reference, 20 mm cube on white, 30 deg down | 0.492 / 0.382 |
| 3D view                                     | 0.502 / 0.392 |
| swatch                                      | 0.230 / 0.174 |
| reference, endless 20 mm sheet on white     | 0.222 / 0.160 |

The 3D view is right. The swatch predicts an endless sheet lying on white: no light comes in through the sides, and the white under it is lit only through the sheet. It also has no refracting surface. Fix: for a solid part use the solid rule above with the part's own `4 V / S` over the lit background, the same numbers as the view.

**Steps.** 1. Store normals and the printed flag in the peel. 2. Add the contact table to the worker, and `G` and the core's volume to the shell data. 3. Port `peelTrace.ts` and the changed `composeLit` to the shader; compare per pixel as `e2e/peel.spec.ts` does. 4. Measure the time on the owner's devices; if it is too slow, trace only at rest. 5. Swatch of solid parts from the same rule. 6. Then the floor's shading, as its own step with its own scenes.

Sources: Wyman 2005, "An approximate image-space approach for interactive refraction", ACM Trans. Graph. 24(3); Davis and Wyman 2007, "Interactive refractions with total internal reflection", Graphics Interface, doi 10.1145/1268517.1268548; Saunderson 1942, J. Opt. Soc. Am. 32.
