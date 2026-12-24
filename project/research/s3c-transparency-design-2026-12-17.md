# Stage 3C design: transparent parts and mixtures (Dec 17 2026)

Plan of record: `project/release-plan-v2.md` §3C (lines 332-341) and §4 (lines 343-371). This note starts 3C. It contains no measurement, opens no sealed or locked set, prints nothing and changes no production code or constant (the stage 2 freeze is pending). Colour values are deliberately left out: competing predictions are given only as differences between hypotheses; the pre-registration file of each job will hold the predicted values, computed from the owner's actual filament inputs, before any photo.

**Conclusion.** The app has a wired but unvalidated see-through-part path. It cannot represent a scattering (cloudy) material, cannot predict or export a clear-plus-colour mixture through a volume, and gives a part a different optical model from the one the same filament gets in mixes. Computed with the code as it stands, the two paths disagree by up to about 50 ΔE00 for the same filament. Job 1 (thickness and backing) can decide between them: every competing prediction below differs by more than the minimum detectable difference, except clear PETG when its TD is 100 mm. Job 2 (mixtures) needs code first (a layered part predictor and a mixed see-through export) and must wait for Job 1's analysis. With the owner's stock the only clear filament is PETG, whose only same-material colours are black and cloudy white. The goal's headline case, CMY plus clear, cannot be tested without a clear PLA (open question 1).

**Revision of Dec 17 (owner's filaments).** The owner's see-through filaments are SUNLU Transparent Mist Black PLA, Bambu PETG Translucent Clear (colourless) and a Bambu PETG Translucent colour she calls cyan (Light Blue or Teal, to be confirmed). Head 6 holds nothing relevant. Whether the cloudy white, black and other-brand clear PETG are still available is unconfirmed. Sections 2, 4, 5 and 6 are revised below (marked "Rev. Dec 17"); the text they replace is kept for the record. In short: plate A (PETG) is built around colourless PETG (clear case) and cyan PETG (tinted case), with cloudy white and black PETG as an optional add-on; plate B (PLA) is unchanged; Job 2's primary mixture is colourless plus cyan PETG, a real clear-plus-colour case within one material. CMY plus clear stays untestable: there is no clear PLA (open question 1 stands). Published inputs and their sources are in `project/test-prints/s3c-job1/filament-provenance.json` (no values in this note).

**Rev. Dec 18 (owner's confirmation, later the same day).** Confirmed by the owner: (1) the cyan PETG is Bambu PETG Translucent **Teal** (the Light Blue candidate is dropped); (2) her old "fully transparent PETG" is the Bambu PETG Translucent Clear spool, so there is no other-brand clear PETG; (3) she still has an opaque black PETG, brand unknown, opaque and not transparent. Provenance (published hex and source, no TD published for Teal) is in `project/test-prints/s3c-job1/filament-provenance.json`. Consequences: the cyan in plate A is Teal (plate A generator updated to the Rev. Dec 17 table: colourless 1, 2, 4, 6 reserved, 10 and the 3 mm fin; Teal 1, 2, 4, 6 and 3 reserved); the pre-registration must use the Teal hex only (gap G1 still gates it, not done here). Black PETG is called for only in the optional add-on A+, together with cloudy white, which still needs the head decision, so plate A does not carry it (open question below). The "Teal" rows of the competing-predictions table are the ones that apply; the Light Blue rows are superseded.

**Rev. Dec 18 (owner's clarification).** Her cloudy white PETG is "pretty highly opaque", so the A+ add-on's cloudy white mainly tests the scattering case (G4) near the opaque end, not a strongly translucent scatterer. It is still worth including as the only G4 probe she has (cheap, about 3.6 g, no new head if the head is free), but expect its tiles to hide the backing at 2 and 4 mm and treat a null result as informative about the opaque end only. She does not recall a transparent black PETG: the records say black PETG (fully opaque) and that stays, with whether she still has it unconfirmed. She has ordered a set of several transparent PLAs (products not yet named). Job 2's PLA mixtures (CMY plus clear) wait for them, and the PLA plate B may gain clear-PLA tiles once they arrive and are named: pending, not designed now. Sealed-set rule: when they arrive the lead must check they are not part of the sealed Bambu PLA Palette set (`project/release-plan-v2.md:375-377`, `:388`) before any use. Whether the old "fully transparent PETG" is the Bambu Clear one: confirmed yes on Dec 18 (see above).

## 1. Code-gap inventory (main at bccd175)

What exists:

| Area                                 | Now                                                                                                                                                                                                                                                                                                             | Evidence                                                                                                                                                             |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Part assignment                      | Per-group `Transparency` (clear or tinted, tint, attenuation, thickness, background, slot), allowed only on `part` groups. Paint groups get a typed rejection. The slot is the user's pick or the first filament of the same kind.                                                                              | `app/src/lib/palette.ts:51-61`, `:483-514` (rejection `:500-502`); `app/src/lib/seeThrough.ts:48-55`                                                                 |
| Optics of a part                     | Prior only: absorption from the tint at the attenuation length (default 5 mm), scattering fixed at 0.14 /mm, g 0, index ratio fixed at 0.6. The filament's TD is never read, and neither are the set's estimate or calibrated optics. App calls `seeThroughColor(t, mm, fil)` without `optics`.                 | `app/src/lib/lightmodel/v2/transparent.ts:16-18`, `:35-53`; `app/src/lib/seeThrough.ts:22`, `:97-115`; `app/src/App.tsx:798-801`                                     |
| Optics of the same filament in mixes | `muPrior(hex, TD)` grey extinction (including the S4a high-TD blend, "validate in 3C"), albedo inverted so that a solid wall matches the hex. The `transparency` field is "stored input only".                                                                                                                  | `app/src/lib/filaments.ts:51-56`, `:439-452`, `:489-497`; `project/decisions.md` (S4a entry)                                                                         |
| Thickness                            | One number per group: the area-weighted median distance along inward normals, falling back to the smallest bounding-box side. It is not the path along the view direction.                                                                                                                                      | `app/src/lib/partThickness.ts:1-7`, `:68`, `:158`                                                                                                                    |
| Prediction geometry                  | 1D slab, one material (`stack.mat` = one entry). Kernel `top` mode over a Lambert backing that sits directly at the far face (no air gap). Kernel `transmit` mode with an escaping back for backlit. No specular or Fresnel surface term (doc), although the kernel already has a `cavity` (air-gap) backing.   | `app/src/lib/lightmodel/v2/transparent.ts:113-131`; `app/src/lib/lightmodel/v2/kernel.ts:6-8`, `:117-131`; `docs/transparency-model.md:26-31`                        |
| Preview                              | A flat predicted colour on the part, over one chosen background per group (white, black, backlit or scene). The transmissive material is skipped for see-through parts. Other translucent recipes use `previewOptics` with a hand constant `SCATTER_LOSS` 0.5.                                                  | `app/src/components/Viewer.tsx:372-373`; `app/src/lib/previewOptics.ts:24`; `app/src/components/SeeThrough.tsx`                                                      |
| Optimizer                            | A see-through group is fixed to `{slots:[slot], ratios:[1]}` and left out of cost and cap. Opaque groups may use a clear or tinted filament as an ordinary mix ingredient (no filter), predicted by the wall table.                                                                                             | `app/src/lib/palette.ts:309-314`, `:365`, `:406`                                                                                                                     |
| Export                               | Every part of a see-through extruder gets 100 % zig-zag infill and 999 top and bottom shells, in a single slot that is never a mixed slot. The checklist tells the user to check it in Studio. A headless slice showed that a neighbour's sparse infill still merges into the clear region on alternate layers. | `app/src/lib/threemf/export.ts:404-450`, `:631-632`; `app/src/lib/seeThrough.ts:11-20`; `app/src/lib/exportChecklist.ts:153-165`; `docs/transparency-model.md:54-55` |
| Surface-only paint                   | The lib rejects it (typed). The UI hides the control on paint rows without saying why.                                                                                                                                                                                                                          | `app/src/components/Inspector.tsx:186`; `app/src/lib/palette.ts:500-502`                                                                                             |
| Calibration                          | Clear and tinted filaments are "calibrated as a colour" (wall cells) and never used as a reference. There is no thickness, backing or transmission observable.                                                                                                                                                  | `app/src/lib/setNotes.ts:75-80`; `app/src/lib/filaments.ts:155-158`                                                                                                  |
| Scorecard                            | Transparent regions are `unsupported` in the benchmark arms.                                                                                                                                                                                                                                                    | `app/src/lib/benchmark/arms.ts:170`; `app/src/lib/benchmark/registry.ts:34`                                                                                          |
| Material rule and index              | A recipe mixes one material only. The generic index ratio uses the PLA refractive index for every material.                                                                                                                                                                                                     | `app/src/lib/materials.ts:14-21`; `app/src/lib/genericOptics.ts:10`, `:34`                                                                                           |

Gaps, most important first:

- **G1. Two material representations for one filament (plan §1A).** The part path ignores TD; the mix path ignores `transparency`. Section 4 shows they disagree by 6 to 54 ΔE00 over black for tinted and cloudy inputs. Fix: one representation, initialised from colour, TD and kind, then optionally refined by measurement. The part predictor must then take the same snapshot.
- **G2. No user-calibrated state for parts.** `predictPart` accepts `opts.optics`, but nothing supplies it, and no observable can fit it (calibration has no transmission or backing cells). §3 requires both workflows for every supported configuration.
- **G3. No surface term.** The kernel slab transmits more than a smooth dielectric slab can (section 4, H_F). It has no specular or ridge term, and it treats the backing as optically bonded, whereas "seen over" means an air gap.
- **G4. Scattering (cloudy) materials cannot be represented.** Kinds are clear and tinted only, and the scattering is a constant. Cloudy white PETG is neither.
- **G5. No transparent mixtures.** The part predictor has one material; the see-through slot is single; the export forbids a mixed slot. The kernel already supports a layered `stack` in top mode, so the gap is in `predictPart` and in the export. Studio splits a mixed slot's infill into sub-layers (`docs/bambu-studio-notes.md:145`, `:151`), which is not yet checked for PETG.
- **G6. Clear or tinted filaments in ordinary wall mixes** are predicted by an extrapolated prior: no fitting filament has TD above 7.6, and the S4a band is unvalidated. Nothing tells the user.
- **G7. The preview** is one flat colour and one background per group. Thickness is not along the view direction. The backlit case does not model a reflective diffuser (section 3).
- **G8. Print construction** is verified by one headless slice (two cubes), never printed. The merged-infill leak from neighbours is open.
- **G9. No measurement path.** There is no transmission intake, no transparent fixture in the scorecard, and no smoke-matrix entry.
- **G10. Surface paint** hides the control without an explanation. Making parts from surfaces is "in scope, later" (`docs/goals.md:45`).

Plan exit items (§3C, line 341) still missing: measured held-out results (none), transparent mixtures (not implemented), frozen tolerances for transmission and background contrast (none), verified print construction (slice only), and a usable preview (partial: flat colour, uncalibrated). The fourth bullet of §3C (assignment, thickness, preview, optimizer, sliced interior, surface paint, opaque fixtures unchanged) is partly met by the wiring above, but none of it has been measured.

## 2. Job 1: thickness and backing

**Decisions served.**

- D1: which representation predicts pure parts. The candidates are H_A (the part prior), H_B (the TD route) and either of them plus a surface term (H_F). A fitted representation is a fourth option. This decision is the input to G1.
- D2: whether the 1D slab form holds across thickness. Tested on a reserved thickness.
- D3: whether colour and TD alone give a usable estimate for a material the fit never saw (the S4a high-TD band is part of this).
- D4: the repeatability floor for transmission and background contrast, which is needed to freeze the gate's tolerances.

**Materials.** PLA and PETG are kept separate: two single-material plates in one session. The lead decides whether this counts as one job or two against the ceiling.

| Material                                          | Role                                                                        | Kind         |
| ------------------------------------------------- | --------------------------------------------------------------------------- | ------------ |
| Clear PETG (brand unknown)                        | Clear part                                                                  | clear        |
| SUNLU Transparent Mist Black PLA                  | Tinted part, the only absorbing tint the owner has                          | tinted       |
| Cloudy white PETG                                 | Material holdout (scattering translucent), and the pure component for Job 2 | neither (G4) |
| Black PETG                                        | Opacity check, and the pure component for Job 2                             | opaque       |
| Overture black PLA and Bambu PLA Basic Jade White | Backing boards and the transmission mask (not test materials)               | references   |

Bambu PLA Palette is not used. Plan §5: "Do not spend Bambu to validate transparency".

**Rev. Dec 17: materials.** The plan's caution concerns the sealed Bambu PLA Palette CMYKW set (`project/release-plan-v2.md:375-377`, `:388`). The two Bambu filaments below are PETG Translucent, a different product line and material, so they are not part of the sealed set and may be used.

| Material                                            | Role                                                                                             | Kind   | Status                    |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ------ | ------------------------- |
| Bambu PETG Translucent Clear (colourless)           | Clear part; pure component for Job 2                                                             | clear  | confirmed                 |
| Bambu PETG Translucent, "cyan" (Light Blue or Teal) | Tinted part with a chromatic tint; estimate-only material holdout (D3); pure component for Job 2 | tinted | confirmed, colour to name |
| SUNLU Transparent Mist Black PLA                    | Tinted part with a near-neutral tint (plate B, unchanged)                                        | tinted | confirmed                 |
| Cloudy white PETG, black PETG (brands unknown)      | Optional add-on: scattering translucent (G4) and opacity check, as in the original plate A       | -      | availability unconfirmed  |
| Overture black PLA and Bambu PLA Basic Jade White   | Backing boards and the transmission mask (not test materials)                                    | refs   | confirmed                 |

**Decisions the cyan PETG serves.**

- D1: the tinted case for the part predictor in a second material, with a chromatic tint. Mist Black is near-neutral, so it cannot test whether the per-channel absorption follows the hex; cyan can.
- D2: the slab form across thickness for a tinted material (reserved 3 mm tile).
- D3: whether colour and TD alone give a usable estimate. Cyan has a published hex and no published TD, which is the common customer case. Its fit tiles are scored once with the estimate-only route before any fit uses them; then they become development data. This replaces cloudy white as the D3 material when cloudy white is not confirmed.
- Job 2: the coloured component of the colourless-plus-cyan mixture.
- Not served: scattering materials (G4). Without the cloudy white PETG, G4 stays untested and the gate says so.

**Decisions the colourless PETG serves.** D1 for the clear case, including the surface term H_F (the only hypothesis that separates from the others when the TD is high), D2 (reserved 6 mm tile), D4 (placement repeats on a low-absorption sample), and the missing-TD route for a clear filament (section 4, Rev.).

**Coupons.** Flat square tiles printed flat and viewed through their layers, top side up and bed side down. Every coupon is a separate object, so no infill merges between them. Each uses the export's own construction (`SEE_THROUGH_PART_SETTINGS`: 100 % zig-zag, top and bottom shells 999, 3 walls), so the test checks what ships. Side length is max(20, 8 + 2t) mm. The measured window is the central 8 x 8 mm, which leaves a lateral margin of at least t for the 1D-slab assumption. Layers are 0.2 mm (the P3C "0.20mm CMYK" process), with flush into infill off, ironing off and the prime tower on.

| Plate    | Coupons (thickness, mm)                                                                                                                                                                                | Reserved                                                                |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------- |
| A (PETG) | Clear 1, 2, 4, 10 (fit); cloudy white 1, 2, 4; black PETG 2; clear 3 mm fin printed upright (orientation diagnostic, laid flat for photos)                                                             | Clear 6 (form test, D2); cloudy white, all three (material holdout, D3) |
| B (PLA)  | Mist Black 0.4, 1, 2, 4 (fit); Mist Black 1 mm fin upright; K board and W board (100 x 60 x 1.2 mm each); transmission mask (100 x 84 x 1.2 mm Overture black, nine 12 x 12 mm windows at pitch 28 mm) | Mist Black 3 (form test)                                                |

**Rev. Dec 17: plate A (PETG), replaces the row above.**

| Plate                          | Coupons (thickness, mm)                                                                                                                                            | Reserved                                     |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------- |
| A (PETG)                       | Colourless 1, 2, 4, 10 (fit); cyan 1, 2, 4, 6 (fit, first scored estimate-only for D3); colourless 3 mm fin upright (orientation diagnostic, laid flat for photos) | Colourless 6 (form test); cyan 3 (form test) |
| A+ (add-on, only if confirmed) | Cloudy white 1, 2, 4 (as before, all reserved for D3); black PETG 2                                                                                                | Cloudy white, all three                      |

Cyan stops at 6 mm: by the existing part prior its transmission at 6 mm is already low, and the 20 mm side holds up to 6 mm, so the mask layout of section 7 is unchanged (one 28 mm tile, colourless 10 mm). No cyan fin: the clear fin already serves the orientation diagnostic (minimal-print rule). Plate B (PLA) is unchanged.

Thicknesses are spaced roughly geometrically: ln T is about linear in t, and the hypotheses diverge most at the ends. The range covers the auto thickness of typical parts (1 to 10 mm). Mist Black stops at 4 mm because thicker tiles would fall below the transmission floor.

Reserved coupons are photographed with the others. The intake extracts only the fit regions. The reserved regions are extracted only after their predictions are committed and hashed. Cloudy white is scored once with the estimate-only route (D3), then becomes development data for Job 2.

**Cost.** Hand estimate using the method of `docs/print-estimates.md` (prepare 435 s, 8 s per change, 20.2 mm³ waste per change, an assumed PETG solid-fill rate of about 10 mm³/s). The band is ±30 %. Replace it with a Studio slice before the job.

| Plate   | Model                                              | Purge and tower | Total  | Machine time |
| ------- | -------------------------------------------------- | --------------- | ------ | ------------ |
| A, PETG | Clear 16.6 g, cloudy 3.6 g, black 1.0 g, fin 1.1 g | about 3 g       | ≈ 25 g | ≈ 55 min     |
| B, PLA  | Mist 5.6 g, boards 17.8 g, mask 7.0 g              | about 1 g       | ≈ 32 g | ≈ 45 min     |

**Rev. Dec 17: cost of plate A (ESTIMATE, not sliced).** Scaled from the sliced plate A of section 7 (same tile construction): colourless tiles and fin unchanged (about 16.4 g); cyan 1, 2, 3, 4, 6 mm on 20 mm tiles is 16 mm of tile thickness against cloudy white's 7 mm, so about 7.7 g; two PETG filaments instead of three, about 30 tool changes and about 0.8 g purge and tower. Total about 25 g and about 1 h 05 m machine time (model time scaled by mass, 48 min x 24.1 / 20.7, plus 7 min overhead), band ±30 %. With the add-on A+: about 29 g and about 1 h 15 m. Plate B stays at its sliced 1 h 04 m and 33.7 g. The re-slice replaces these figures; the 1.3 stop rule applies to the estimate until then.

Manual time: about 15 min to load the PETG spools, plus about 60 min of photography (section 3).

The boards and the mask can be reused for Job 2 and later checks. Both plates are under 2 h and every piece is under 130 mm. Run `tools/check_3mf.py` on each 3MF and check the layer preview against the checklist in `docs/bambu-studio-notes.md`: solid single-filament coupon interiors and no merged infill.

## 3. Measurement protocol

### Reflected appearance (background contrast)

Follow plan §4: RAW or DNG, filters off, the grey card in the plane. Add two conditions:

- Illuminate diffusely from the sides and keep the mirror direction dark (a black card around the phone, nothing bright overhead). This excludes the specular reflection, which the kernel does not model.
- Put the K board and the W board side by side in every frame. Coupons sit on one board while the bare other board is visible as that frame's reference. Then swap the boards. The boards lie on the same white paper every time.

Capture each coupon group over K and over W, then lift and replace every coupon and repeat. These placement repeats give σ_rep.

Normalise per frame with the bare boards (per-row K and W references, standing rules).

**Background contrast:**

- Primary metric: the contrast ratio CR = Y_overK / Y_overW of the same coupon, the established hiding-power measure (ISO 2814 / ASTM D2805).
- Also: ΔE00 between over-K and over-W, the opacity key of `app/src/lib/lightmodel/v2/opacity.ts`.
- Colour differences against the prediction are reported separately, as plan §3C requires.

### Transmission (phone)

**What the owner needs.**

- A diffuse backlight: an LED tracing light pad, or a tablet or laptop showing full white at maximum brightness with one sheet of plain printer paper on top.
- Something that holds the phone still between frames (a stand or a stack of books, and the self-timer).
- A dim room.
- A phone that shoots RAW with exposure lock or manual exposure.
- Nothing else. No ND filter, sphere or colorimeter.

**Geometry.**

- The mask lies on the diffuser; the coupons sit over its windows.
- The phone is parallel to the pad, at 25 cm or more, so the field angle stays within 12° or so. This is the near-normal camera cone that the kernel's reciprocal `transmit` estimator assumes: diffuse in, cone out (`app/src/lib/lightmodel/v2/kernel.ts:6-8`).
- One window always stays empty (the open control). The solid part of the mask is the blocked region.

**Frames, all at one fixed exposure** (lowest ISO, shutter 1/60 s or longer to average screen PWM, focus locked):

1. Open flat field: mask only, every window empty.
2. Dark: backlight off and room light unchanged. This measures the ambient reflection off the coupons and the black level, and is taken after the coupons are placed.
3. Samples: coupons over the windows, in up to eight groups. Each group is shot twice, re-placing the coupons in between.
4. The diffuser's reflectance r_d (rewritten Dec 18 2026; the model side is the kernel's `diffuser` terminal, below). Procedure, all at the exposure locked for frames 1 to 3:
   - Front-lit, backlight off: the front lighting of the reflected-appearance frames, the mirror direction dark.
   - A dark frame at the same exposure with the front lighting off as well (backlight off): D4, the black level and the ambient.
   - The K board and the W board in the shot, lying on the diffuser beside the window, with the open window between or next to them, so one frame carries the white reference, the black reference and the diffuser.
   - Per linear RAW channel c, read the centre of the empty window (the diffuser seen through the open mask window) and the W board: ratio_c = (S_win,c − D4_c) / (S_W,c − D4_c). The K board checks the stray light: its reading above D4 must be at most 0.5 % of the W board's.
   - Amended Dec 21 2026 (lead-accepted derivation; replaces "at most 0.5 %", which no black board can meet and which had no derivation): veiling glare is an additive offset V on every reading of the frame (ISO 18844 model). With v = V/(k r_W), the K board's excess over its own reflectance is e = kRatio − ρ_K = v(1 − ρ_K)/(1 + v), ρ_K = r_K/r_W, and the one-point r_d is biased by d_rd = e (r_W − r_d)/(1 − ρ_K). Predictor-free sensitivity bound dT/dr_d ≤ 1/(4(1 − r_d)). Budget b_max = Δ_T − MDE_T (project MDE rule, z0.95 + z0.80). Limit per channel: e_max(r_d,c) = 4 b_max (1 − ρ_K)(1 − r_d,c)/|r_W − r_d,c|, with r_W 0.85, r_K 0.022 (`BACK_K`). Provisional inputs: Δ_T = 0.067 (B0/BF, `pre-freeze-cancel-check.md`) and MDE_T = 0.025, until the freeze replaces Δ_T with the H2 reserved-tile prediction separation (predictions only, no data). Assumptions: glare at the window equals glare at the K board (checked by the mask's solid patch, same black: e = max(e_K board, e_mask)); true r_K ≥ 0.022; interpolation inside the fit ranges. The two-point r_d = r_K + (S_d − S_K)/(S_W − S_K)(r_W − r_K) is recorded beside the one-point value. A failure is a reshoot (shade or move the lamp, clean the lens; never a reprint); a second failure, or b_max ≤ 0, is a flag, not a block, and the decision is marked "r_d-sensitive" if the chosen cell changes between the two r_d values. Code: `kStrayLimit` in `app/src/lib/calibration/s3c/s3cIntake.ts`.
   - r_d,c = ratio_c × r_W,c. r_W is the W board's recorded reflectance (`opacity.ts:23-24`, BACK_W 0.85, a measured value of the plate that is never fitted), and its σ is propagated: (σ(r_d)/r_d)² = (σ_ratio/ratio)² + (σ(r_W)/r_W)². The provenance and σ of r_W are not recorded yet (open, `project/decisions.md`).
   - Requirement: |dT/dr_d| σ(r_d) ≤ MDE / 2 per tile and channel, with MDE the minimum detectable effect from the Job 1 repeats (f = 2.486 σ_rep above) and, for r_eff = F r_d and T = T_s / (1 − r_eff R_s), dT/dr_d = F T_s R_s / (1 − F r_d R_s)². If a tile fails it, its T is reported with the r_d band, never as a point.

**Normalised signal**, per window i and linear RAW channel c: T_ic = (S_ic − D_ic) / (O_ic − D_ic), with O from frame 1 (the same window, the same pixels) and D from frame 2. Divide by the open control's drift factor d = S_ctrl / O_ctrl.

**Requirements** (stated, to be frozen with the tolerances):

| Check                                          | Requirement                                                                  | Otherwise                          |
| ---------------------------------------------- | ---------------------------------------------------------------------------- | ---------------------------------- |
| Open window, brightest raw channel             | Between 50 % and 85 % of full scale                                          | Reshoot                            |
| Drift (\|d − 1\|)                              | At most 0.03                                                                 | Reshoot                            |
| Ambient (D − black level)                      | At most 5 % of O − D                                                         | Darken the room                    |
| Blocked region                                 | At most 0.5 % of open                                                        | Flare too high: shield and reshoot |
| Within-window non-uniformity of the open field | At most 2 %                                                                  | Use a more diffuse backlight       |
| Floor                                          | T below 3 x the dark-frame sd is reported as "below floor", never as a value | —                                  |

JPEG is not accepted for transmission (the tone curve is not sRGB; handoff open item).

**Known systematic: sample substitution.** Light that the coupon reflects back onto a reflective diffuser is re-emitted, so T reads high, by up to about R_coupon x r_d. Modelled since Dec 18 (G7, no fudge factor): the kernel's transmit terminal `{kind: 'diffuser', r}` scores every arrival at the back, then continues the photon with weight w r and a Lambert return, so that T(r) = T_s / (1 − r R_s) with the pair (T_s, R_s) reported per run (R_s needs r > 0); r = 0 is `escape` bit for bit. The tiles sit on a 1.2 mm mask over a 12 mm window, so the diffuser is seen only through the window: r_eff = r_d F, with F the view factor from the point of the underside to the window (Howell B-3, differential element to a parallel rectangle, by factor algebra; `viewFactor.ts`, about 0.97 at the centre), and the specular reflection of the underside is the same factor at twice the gap (image method), because the Fresnel round trip of the air gap is traced in the kernel. Robustness row only: the tiles for which 2 t tan θc is below half the window (`lateralSubset`), where the one-dimensional slab model holds for the window.

**Arrival-side window factor (Dec 18, lead decision).** The first arrival T_s also sees the window: a ray that leaves the underside at the air angle θ lands at the lateral distance L = g tan θ and hits the black wall of the mask unless it lands inside the 12 mm window. For the point at the window's centre the share of azimuths that stay inside the square is 1 for L ≤ W/2, 1 − (4/π) acos(W/2L) for W/2 < L < W/√2, and 0 beyond. The factor Φ is that share weighted by the exit-direction flux of the same kernel input (the adding-doubling oracle's per-state exit distribution `adExitDistribution`, Snell's law to air), and the reported T(r_d) = Φ T_s / (1 − r_d F R_s). For a Lambert exit distribution Φ is exactly F (Howell B-3), so no constant is added; Φ tends to 1 as the window grows; with Φ = 1 the curve is the earlier one (`windowFactor.test.ts`). The departure leg (r_eff = r_d F) is unchanged.

**No haze claims.** One cone and one geometry cannot separate direct from scattered transmission (no ASTM D1003). The fins and the over-K reflectance are diagnostics only.

### Tolerances (requirements; freeze before confirmation)

- **Floor.** f = 2.486 x σ_rep, where 2.486 is z(0.95) + z(0.80) (one-sided α 0.05, power 0.8, the factor used in S9, `project/decisions.md`). σ_rep comes from the Job 1 placement repeats. It is computed separately for T (per channel), CR, and ΔE00 of the reflected and transmitted colour (the transmitted colour is T_c with the open window as white).
- **Product tolerance.** Proposed: transmitted and reflected colour of a part, median ΔE00 ≤ 5, the same perceptual scale as the opaque-wall gate (the user compares the preview with the print); CR within ±0.05 absolute.
- **Freeze rule.** If f exceeds the product tolerance, the metric cannot be verified and the gate stays open (§6 "Transparency" row). Tolerances are committed before Job 2's held-out regions and before any confirmation reading.

## 4. Competing predictions (computed with the existing code; illustrative inputs)

Method: `transparentOptics` and `predictPart` (H_A, index ratio 0.6) against `modelFromSet` and `predictPart` with the set optics (H_B, generic index ratio 0.571), 4000 photons, seed 11. The owner's real hex and TD are not known yet, so the inputs are stand-ins: a near-white hex for clear, a dark grey hex for Mist Black, a light grey hex for cloudy white. The pre-registration must recompute with the real values. The Monte Carlo sd of Y is 0.001 to 0.004 everywhere. The script was a scratch vitest run and is not committed; reproduce it from this description.

| Case                                  | ΔE00(A,B) over W / over K                                 | Backlit T, A versus B      | CR, A versus B             |
| ------------------------------------- | --------------------------------------------------------- | -------------------------- | -------------------------- |
| Clear, TD 50, 1 to 12 mm              | 0.6-1.9 / 7.2-13.9                                        | 0.97→0.70 versus 0.94→0.51 | 0.06→0.42 versus 0.10→0.64 |
| Clear, TD 100                         | ≤ 0.5 / ≤ 1.1 (A and B coincide: both 0.14 /mm, albedo 1) | Within 0.012               | Within 0.01                |
| Mist Black, TD missing, 0.4 to 3.2 mm | 1.1-25.5 / 7.3-8.1                                        | 0.75→0.09 versus 0.19→0.00 | 0.06→0.94 versus 0.84→1.00 |
| Mist Black, TD 5 mm                   | 4.3-18.6 / 7.7-8.1                                        | 0.75→0.09 versus 0.41→0.00 | —                          |
| Cloudy white, TD 8 mm, 1 to 4 mm      | 6.4-18.5 / 45-54                                          | 0.94→0.74 versus 0.50→0.20 | 0.06→0.26 versus 0.65→0.93 |

**H_F (surface term).** (n of PETG is not known, see below.) A smooth, non-scattering slab viewed at normal through a diffuse backlight transmits at most (1 − R)/(1 + R), which is 0.906 for n 1.57 (PETG) and 0.923 for n 1.5 (with R = ((n−1)/(n+1))²). H_A and H_B predict 0.97 at 1 mm of clear, so H_F differs from both by about 0.06 to 0.07 in T at the thin end. The amount by which diffuser recycling (section 3) raises the measured T is not computed yet. It must be modelled before H_F is scored.

**Rev. Dec 17: competing predictions for the owner's PETG.** Same method and settings as above (4000 photons, seed 11, existing code at f9d6490). Inputs: the published hex of each Bambu product from the bundled OpenPrintTag snapshot (`project/test-prints/s3c-job1/filament-provenance.json`); no TD is published for either, so the missing-TD route is computed (the set then uses DEFAULT_TD 2.5), with TD stand-ins as sensitivity rows. H_A uses the default attenuation length of 5 mm for the cyan tint. Both cyan candidates are computed because the colour name is not confirmed. Differences between hypotheses only: ΔE00 of the reflected colour over W and over K, ΔE00 of the transmitted colour, and the A minus B difference in backlit luminance transmittance (ΔT) and in contrast ratio (ΔCR). The scratch script was not committed; reproduce it from this description.

| Case (thicknesses, mm)                         | ΔE00(A,B) over W / over K | ΔE00 transmitted | ΔT (A − B) | ΔCR (A − B)    |
| ---------------------------------------------- | ------------------------- | ---------------- | ---------- | -------------- |
| Colourless, TD missing (1, 2, 4, 6, 10)        | 3.5-7.5 / 26-58           | 21-77            | 0.60-0.78  | −0.63 to −0.83 |
| Colourless, TD 50 (sensitivity)                | 0.6-1.8 / 7.2-13.9        | 0.9-6.8          | 0.03-0.19  | −0.05 to −0.22 |
| Colourless, TD 100 (sensitivity)               | ≤ 0.5 / ≤ 1.1             | ≤ 0.4            | ≤ 0.011    | ≥ −0.008       |
| Cyan as Light Blue, TD missing (1, 2, 3, 4, 6) | 6.5-33 / 40-45            | 41-73            | 0.21-0.74  | −0.47 to −0.90 |
| Cyan as Light Blue, TD 10 (sensitivity)        | 11-34 / 40-42             | 23-49            | 0.20-0.48  | −0.47 to −0.76 |
| Cyan as Teal, TD missing                       | 8.3-29 / 46-58            | 27-45            | 0.39-0.58  | −0.53 to −0.79 |
| Cyan as Teal, TD 10 (sensitivity)              | 9.5-31 / 42-49            | 12-26            | 0.30-0.40  | −0.47 to −0.62 |

Reading: with the inputs a customer actually has (hex, no TD), the mix-path representation (H_B) treats both PETGs as nearly hiding, while the part prior (H_A) treats them as see-through; the two disagree by far more than the MDE on every coupon, so Job 1 decides D1 for both materials. Only the colourless TD 100 row is unresolved between A and B, and there H_F still separates (about 0.06 to 0.07 in T at 1 mm for n 1.57). Job 2's mixtures cannot be computed yet: no layered part predictor exists (G5).

## 5. Pre-job records

**Job 1.**

- Decisions served: D1 to D4 (section 2).
- Competing predictions: H_A, H_B, H_F (section 4). Predicted values go in `project/calibration/` (or the 3C intake folder) as a hashed pre-registration before printing.
- MDE: 2.486 x sqrt(σ_rep² + σ_pred²).
  - Transmission: with the required σ_T ≤ 0.01, the MDE is about 0.025 in T. That resolves H_F against H_A and H_B (0.06), and A against B for Mist Black, cloudy white and clear at TD 50 (0.03 to 0.56). Clear at TD 100 is resolved only by H_F.
  - Reflected: with σ of 1 to 3 ΔE00 (the Dec 3 wedge repeats, `project/calibration/wedge-results/README.md`), the MDE is 2.5 to 7.5 ΔE00. That resolves every A-versus-B row except clear at TD 100.
- Missing evidence: the owner's hex and TD for the four materials, the PETG brands, the diffuser reflectance r_d, and the slot or head plan for PETG.
- Rev. Dec 17, missing evidence: the colour name of the cyan PETG (Light Blue or Teal; the pre-registration needs its hex), whether the cloudy white and black PETG are still available (add-on A+), the owner's Bambu PETG Translucent preset in Studio (replaces the hand-written profile), and r_d. The published hexes are recorded; no TD is published for either Bambu PETG.
- Rev. Dec 17, MDE resolution with the owner's inputs: every colourless and cyan coupon separates A from B at the transmission MDE (about 0.025) and the reflected MDE (2.5 to 7.5 ΔE00), with the missing-TD inputs; at a TD stand-in of 50 the colourless 1 mm tile is below the reflected MDE over W, at the upper end of it over K, and resolved in T (0.034).
- References: the K and W boards in every reflected frame; the open control, flat field and dark frame in transmission; the grey card for drift only.
- Stop rules:
  - Cancel if, with the owner's real inputs, all hypotheses coincide within the MDE for every coupon (every outcome leads to the same decision).
  - Do not print if the slice shows a coupon interior that is not solid single-filament, or a cost above 1.3 x the estimate.
  - A failed capture check means a reshoot, never a reprint.
  - If σ_rep makes the MDE exceed the largest divergence, D1 is inconclusive and no second thickness job is booked.
- After scoring the reserved coupons once, record which decisions used them.
- Rev. Dec 17, added stop rules:
  - Do not print plate A until the cyan PETG's product colour is confirmed and its predictions are pre-registered with that hex.
  - Print the add-on A+ only if the owner confirms both the cloudy white and black PETG; its absence does not block plate A (G4 is then reported as untested).
  - The D3 estimate-only score of the cyan fit tiles is computed once, before any fit uses those tiles; the reserved cyan 3 mm tile stays unextracted until the fitted predictions are committed and hashed.

**Job 2 (outline, mixtures).**

- **Preconditions:**
  - Job 1's fit and decisions are committed.
  - G1 is resolved.
  - A layered `predictPart` exists (G5).
  - A mixed see-through slot is exported and checked in a headless slice for PETG sub-layers through a solid volume.
  - Predictions are pre-registered.
- **Mixtures:** unseen, at two dose levels each, chosen where the frozen predictors diverge by more than Job 1's MDE.
  - PETG: clear plus cloudy white (proposed 25 % and 50 %) and clear plus black (proposed 5 % and 15 %; possibly near-opaque from the top, which is itself a prediction to test).
  - PLA: Mist Black plus one chromatic PLA (tinted plus colour), or, if a clear PLA is bought, clear plus cyan and clear plus magenta.
- **Construction:** flat tiles (stacked view) and upright fins (striped view), 3 mm thick, plus one reserved thickness for one recipe.
- **Backing change:** the same coupons over K, over W and backlit.
- **Integration piece:** one app-exported model with a clear part next to an opaque part, to check the sliced interior and the neighbour-infill leak (G8).
- **Cost (rough):** about 20 g PETG and 15 g PLA, about 2 h of machine time over two plates, about 60 min of photography.
- **Can colour and TD alone give an estimate?** Not established, and not likely in general.
  - A hex and one TD do not determine per-channel absorption, scattering and the surface term.
  - TD meters saturate (100 = ceiling), and the hex of a clear filament carries no optical meaning.
  - The two current conventions differ by tens of ΔE00 (section 4).
  - An estimate is possible under disclosed assumptions: the hex is the colour over white at one TD of thickness (tint); scattering follows from the hex lightness through the solid-wall inversion; the surface term follows from the material's index; the part is solid.
  - Job 1's cloudy-white holdout and Job 2's estimate-only arm measure how good it is.
- **Stop rule:**
  - Cancel if Job 1 shows the pure-part predictor failing its tolerance (fix that first).
  - Cancel if no dose gives a divergence above the MDE.

**Job 2, Rev. Dec 17 (replaces the "Mixtures" and "Cost" bullets above).** The colourless PETG is PETG, not PLA (owner's correction, Dec 17), so CMY plus clear stays untestable and open question 1 stands.

- **Primary, PETG: colourless plus cyan.** A clear-plus-colour mixture within one material, mixed in one see-through slot. Two dose levels of cyan (proposed 25 % and 50 %, final values chosen where the frozen predictors diverge by more than Job 1's MDE, computed before printing). Flat 3 mm tiles (stacked view) and 3 mm upright fins (striped view); one reserved recipe at a second thickness (6 mm) for the form test. Backing change: the same coupons over K, over W and backlit.
- What it can and cannot claim: it tests dilution of a low-scattering tint by clear in sub-layers. It does not stand for CMY plus clear, whose colours are scattering pigmented PLA; that claim stays open.
- **Secondary, PLA: Mist Black plus one Snapmaker CMY PLA** (tinted plus a scattering colour), two doses, the same tile, fin and backing set.
- **Optional, PETG, only if confirmed:** colourless plus black PETG (proposed 5 % and 15 %) and colourless plus cloudy white (25 % and 50 %).
- **Integration piece (G8):** one app-exported model with a colourless PETG part next to a cyan PETG part (or black PETG if confirmed), to check the sliced interior and the neighbour-infill leak.
- **Construction check before printing:** a headless slice of a mixed see-through PETG slot through a solid volume (sub-layers, higher slot on top), as already required.
- **Cost (rough ESTIMATE, not sliced):** PETG plate about 20 g and about 1 h; PLA plate about 12 g and about 45 min; about 60 min of photography.

## 6. Open questions for the lead and the owner

1. Buy one clear PLA? Without it, "CMY plus clear" (`docs/goals.md:12`) cannot be tested on the owner's printer, because the same-material rule and the owner's stock (clear only in PETG) rule it out.
2. What is in head 6, and can three heads be switched to PETG for one session? (`project/handoff.md:90`)
3. The brands, hex and TD of the clear, cloudy white and black PETG, and the hex of Mist Black (no TD is published).
4. Does Job 1 (two plates) count as one job or two against the remaining ceiling of 10?
5. G1 choice of the single representation, before Job 2: a lead decision informed by D1.

**Rev. Dec 17: answers and remaining questions.** Answered by the owner on Dec 17: head 6 holds nothing relevant (question 2, first half); the PETG and PLA plates may be one job or two (question 4); transparent filaments are Mist Black PLA, Bambu PETG Translucent Clear and a Bambu PETG Translucent cyan (question 3, in part). Remaining:

1. Buy one clear PLA? Unchanged: without it CMY plus clear cannot be tested.
2. For the owner, in one message: "Which Bambu PETG Translucent colour is your cyan spool (the label says Light Blue or Teal)? Do you still have the cloudy white PETG, the black PETG and the other-brand clear PETG? If yes, can the cloudy white and black join the PETG session (two more heads), or only the two Bambu ones?"
3. The heads for the PETG session: head 6 is free, so one PETG can go there without unloading a CMYKW spool; the second (and any add-on) replaces a CMYKW head for the session.

## What was not checked

- No Studio slice of the proposed coupons and no generator, so the cost is a hand estimate.
- PETG sub-layer mixing through a solid volume on the P3C.
- The kernel's behaviour with an air-gap backing.
- Adding-doubling (AD) eligibility for the transmit observable.
- Whether three.js transmission could replace the flat colour.
- The size of the diffuser-recycling effect.
- The translucent black (TK) prints: this note reads only their legends. They remain a locked set for this question and could serve once as a bonded reflected test of a fitted Mist Black model, after pre-registration.

## 7. Sliced job-1 plates (Dec 17 2026, provisional, not to be printed now)

Generator: `app/sims/s3c_coupons_export.sim.ts` (same exporter as the app, `exportP3C` with `seeThroughExtruders`, so every tile has `SEE_THROUGH_PART_SETTINGS`: 100 % zig-zag infill, shells 999). Output and records: `project/test-prints/s3c-job1/` (two 3MFs through LFS, `assignment.json`, `sliced.json`, `solid_check.py` and `solid_check.txt`). `tools/check_3mf.py` prints OK for both. Reserved tiles carry `RESERVED` in the object and part name and `role: reserved` in `assignment.json` (clear 6 mm, cloudy white 1, 2, 4 mm, Mist Black 3 mm). The files hold no colour values. Sliced with `bambu-studio-cli` 02.09.02.62, `--slice 0`, the 0.20mm CMYK settings embedded in the 3MF, prime tower on, flush into infill, objects and support off.

**Rev. Dec 17: plate A below is superseded; regenerated Dec 18 with the revised plate A (colourless and Teal, `app/sims/s3c_coupons_export.sim.ts`, not yet re-sliced: time and mass need a slice)** (it uses clear, cloudy white and black PETG); the generator update and re-slice for the revised plate A are a later implementer step (list in the Dec 17 report and in `project/decisions.md`). Plate B stands.

**Placeholder slots (the owner's slot 6 and PETG heads are unknown).** Plate A: slot 1 clear PETG, slot 2 cloudy white PETG, slot 3 black PETG (the three heads switched to PETG). Plate B: slot 1 Mist Black PLA, slot 4 Overture black PLA (K board and mask), slot 5 Bambu Jade White PLA (W board). Slot 6 is unused. The PETG profile is hand-written (`PETG_PROFILE` in the generator: type PETG, 255 °C, density 1.27, max volumetric speed 10 mm³/s, bed 70, cooling slow-down 12 s) because the Flathub Studio build ships no system presets. The P3C flow ratios of the template are kept. Time and mass of plate A are therefore approximate until the owner's real PETG profiles are used (check `; filament_type = PETG` in the header).

| Plate   | Layers | Tool changes | Model time | Total time | Grams per slot (model, with purge and tower)               | Purge and tower | Total  | Estimate of section 2 |
| ------- | ------ | ------------ | ---------- | ---------- | ---------------------------------------------------------- | --------------- | ------ | --------------------- |
| A, PETG | 70     | 34           | 48 min     | 55 min     | clear 16.44 (16.87), cloudy 3.35 (3.55), black 0.95 (1.16) | 0.84 g          | 21.6 g | 25 g, 55 min          |
| B, PLA  | 70     | 16           | 57 min     | 64 min     | Mist 5.32 (5.49), Overture K 19.14 (19.20), W 8.89 (9.02)  | 0.36 g          | 33.7 g | 32 g, 45 min          |

Mass is within the estimate on plate A (0.86 of it) and 1.05 times it on plate B (33.7 against 32 g; the mask is larger since the Dec 17 re-layout, see below). Time of plate A equals the estimate. Time of plate B is 1.43 times the estimate (64:22 against 45 min), above the 1.3 stop rule of section 5, which is written for cost in general. Cause: the two 100 x 60 boards and the 100 x 84 mask are solid, with 9 min of bottom surface and 7 min of top surface (large flat areas at slow surface speed) and 26 min of solid infill; the hand estimate used one solid-fill rate. The lead decides whether the stop rule applies to time (open item).

**Solid-volume check (`solid_check.py`, on the G-code).** Every extruding move is assigned to the tile whose footprint contains it (prime tower and flush excluded). Results (`solid_check.txt`):

- No `Sparse infill` feature anywhere in either G-code (zero lines); the interior of every tile is `Internal solid infill` plus the three walls and the top and bottom surfaces.
- Each tile is printed by exactly one tool (clear 0, cloudy 1, black 2 on plate A; Mist 0 on plate B), so no neighbour's infill or flush reaches a tile (`flush_into_*` are 0).
- Layer counts equal thickness over 0.2 mm (1 mm: 5, 10 mm: 50, 0.4 mm: 2).
- Deposited filament volume over geometric volume is 0.94 to 0.96 for every tile from 0.4 to 10 mm, independent of thickness. A sparse interior would fall with thickness (5 % infill in the 10 mm tile would give about 0.3). The solid share stays below 1 because of the walls' overlap model.
- The thin fins are wall-dominated: the 3 mm fin is 46 % inner wall, 32 % outer wall and 21 % solid infill; the 1 mm Mist Black fin is 92 % outer wall (two lines wide, no infill) and gets an automatic brim (about 0.7 min).

**Construction findings.**

- Every tile as a separate object gives a separate single-filament solid, and PETG construction slices without error (stop condition not met).
- Part and object `extruder` values are source extruders that the exporter remaps. Plate A and plate B reuse source extruders 1 to 3 for different materials, so each plate builds its own slot map (a first build mixed them up and put the cloudy tiles in slot 4).
- Both plates stay inside the 130 mm piece limit: the largest pieces are the 100 x 60 boards and the mask, the largest tile is 28 mm (clear 10 mm), and the two plates spread over about 104 x 76 mm and 210 x 135 mm of bed. The sliced prime tower and flush stay outside every footprint (tool changes happen on the tower).
- The 1 mm Mist Black fin printed upright is 14 mm tall and 1 mm thick: two wall lines only, and the slicer adds a brim; it is a diagnostic piece and may be fragile.
- The mask (re-laid out Dec 17) is 100 x 84 x 1.2 mm with nine 12 x 12 mm windows at pitch 28 mm in x and y (centres x 22, 50, 78; y 14, 42, 70). Derivation from the tile sizes: tiles are 20 mm (up to 6 mm thick) or 28 mm (clear 10 mm only); plate A's gap between neighbouring 20 mm tiles is 8 mm, so the pitch is 20 + 8 = 28 mm. The margin is 28 - 28/2 - 12/2 = 8 mm: a 28 mm tile centred on its window clears the edge of every neighbouring window by 8 mm, neighbouring 20 mm tiles are 8 mm apart, and the rim around the outer windows is 8 mm in y (16 mm in x) so even a 28 mm tile stays on the mask. Every tile has its own window and no tile overlaps another window or touches another tile. Only one 28 mm tile is used (two would touch: 28 - 28 = 0). One mask is enough, so no second mask. The mask grew from 60 to 84 mm in y (the largest piece is still 100 mm, under 130 mm), which costs 3.5 g and 4.5 min on plate B (the figures above). `check_3mf.py`: OK for both plates (plate A unchanged; plate B object 9 is 100 x 84 x 1.2 mm, 288 triangles, bed footprint x 23..123, y 133..217, no overlap with the boards or tiles).
- `check_3mf.py` warns that slots 2 and 3 (plate B) and 4 and 5 (plate A) are listed in the project settings but unused: expected, harmless.
- Dec 17 2026, lead decision: the 1.3 stop rule guards hand estimates before slicing; the sliced time of plate B (1 h 04 m) replaces the estimate and is what the owner approves, so plate B is accepted.

## 8. The refractive index of PETG is estimated, not assumed (Dec 18 2026, lead decision)

- No citable PETG index exists; none is guessed. n is unknown within [PLA_INDEX 1.4591, 1.57], where 1.57 is the highest value found in any source (an uncited list row) and is used as a bound only.
- The hypotheses sim (`app/sims/s3c_hypotheses.sim.ts`) reports every surface cell over a grid of n across that band, as it does over r_d (`N_GRID`, default 5, ends included). The cells without a surface do not depend on n.
- n is inferred from the clear-PETG FIT coupons only, never the reserved ones (`indexEstimator.ts` refuses a reserved coupon). The non-absorbing plateau of a clear coupon is T = (1 − R)²/(1 − R²) = (1 − R)/(1 + R), with R the cone-averaged Fresnel reflectance; the estimator inverts the adding-doubling forward model of the same geometry (diffuser, window factor, view factor) by one-parameter weighted least squares, with the standard error from the Fisher information, scaled by sqrt(chi²/dof) when that is above 1, and a flag when the minimum sits at an end of the band. Unit-tested on synthetic data; not run on any real data.
- Pre-registration: predictions are registered as a function of (n, r_d) over the band, before the fit coupons are read; n is then estimated from the fit coupons, the predictions are evaluated at that n with its standard error, and the reserved coupons are scored once.
