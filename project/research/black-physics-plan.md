# Black without band-aids: general physics plan (Dec 6 2026)

> Superseded: the black patch this plan set out to replace was removed on Dec 10 ([goals](../../docs/goals.md)); open work is only in [the tracker](../tracker.md). Kept for history.

Research and plan only. No code changed. Brief: replace every black-specific term of the light model (the ×3 patch with its 5 % floor in `model.ts::effectiveRatios`, the `dK`/`dC`/`hW`/`hC` terms of the `'physical'` black model in `lightmodel/v2/materials.ts`, the dark and white role lists they key on) with general, measurable physics. Owner decisions folded in (Maia, Dec 6): no material dispersal (`hW`, `hC` dropped: the previous sub-layer is solid when the next head arrives); no black-specific over-deposition (one general per-visit term for every component); no patchy-coverage term (one residual check only).

## 1. Conclusion

1. **The model to build has three general parts and nothing keyed to a role:**
   - the existing optics (μt, albedo, g per filament and channel, Ri, backings);
   - **one per-visit deposit `d`** (mm of extra thickness per head visit per layer, the same value for every component of every recipe, white and majority included; a per-head value only if a pre-registered test says so, section 5.3);
   - **reflecting interfaces** between beads: horizontal planes at layer boundaries (`R_layer`) and vertical planes between wall loops (`R_loop`), each a reflectance per crossing, shared by all PLA filaments (possibly zero).
     Black's large effect must then come from its absorption alone (opaque K μa about 15/mm against about 1-3/mm for C, M, Y in `project/research/joint-fit/README.md`).
2. **Existing data support `d` as general, not black-specific (exploratory).** In the sub-layer thickness test (`data/measurements/README.md`, "Sub-layer thickness test (Dec 3) — per-band values"), from 0.08 to 0.24 mm layers both 10 % columns get lighter in their absorbing channels by the same relative amount: C10+W90 R 0.371 → 0.440 (+19 %), K10+W90 R 0.168 → 0.198 (+18 %), K G +13 %, K B +10 %. Cyan's blue channel, which cyan barely absorbs, stays flat (0.660 → 0.643), so this is not the lighting gradient. A 1D stack with fixed optics predicts no change for cyan at these thicknesses (optical depth of a 0.024 mm cyan film is about 0.05), and the G-code minority flow is 9.8 % at every height (`docs/bambu-studio-notes.md`). Extra minority per visit (relative effect ∝ d/(rP)) explains the sign for both C and K. The dose floor (W+M 2 % ≈ 5 % in the lamp photos, Y+K 2 % ≈ 5 % ≈ 10 %) is also seen in magenta, not only in black. A crude cross-photo estimate gives d ≈ 0.006 mm per visit (section 3.1); it is not a fit.
3. **The black-in-colour vs K+W asymmetry is not explained by `d` alone.** `d` adds the same K to K+W as to C+K. Under the owner's constraints the remaining general candidate is **anisotropic transport through bead interfaces**. One mechanism fits two unexplained observations at once: (a) yellow two-loop walls over a black core do not show the core although the top-down wedge says yellow is very translucent (joint fit: 15 → 27 ΔE, `joint-fit/README.md`), and (b) black in translucent C, M, Y is darker than the stack predicts while K+W fits. Partially reflecting vertical loop interfaces would hold light in the outer loop of a wall, where it travels up and down across many K-bearing layer boundaries; in W light returns before it travels far. This is a hypothesis to test, not a finding.
4. **No existing print is clean for the black question.** Every black-related print has shaped either the patch, the `'physical'` model, the opacity key or the owner's hypotheses (section 4). Existing data are for exploration and for "must not get worse" checks. The decision to remove the patch must come from **standalone new prints with pre-registered predictions** (section 5), independent of plate v3-A: print V first (the cheapest that can reject the general model), then L, then the generality prints. Each fits `d` and R on columns chosen by a fixed rule and tests on others, or tests parameters frozen from an earlier print.
5. **Fix pure black first.** On bleed coupon A the single-filament K block and K pin controls fail by 3-14 ΔE00 even after lighting correction (`data/measurements/README.md`, exploratory section). That is surface reflection and photometry at low levels, not mixing. Any mix model scored on dark swatches inherits it. RAW photos and a same-orientation K reference are a precondition of every test below.

## 2. Candidate mechanisms (physics, parameters, generality, kernel form)

Literature opened for this note is marked [opened]; items cited only through our earlier research notes are marked [via repo]. Process: FDM or other.

| #   | Mechanism                                                                      | Physics                                                                                                                                                                                                                                                                                                                                                                                                                           | Parameters (units)                                                                                                                          | General?                                                                                                                                                                                                         | Kernel representation                                                                                                                                                       | Status in this plan                                                                                                                                                                                  |
| --- | ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M1  | Per-visit deposit                                                              | Each head visit adds material beyond the metered flow: pressure left in the melt after a park, de-retraction prime, ooze and strings during travel. Relative effect on a component ∝ d/(r·P), so it is largest for minorities at small layer heights and zero for a single-filament part.                                                                                                                                         | `d` mm per visit (thickness equivalent). Alternative form: V0 mm³ per extrusion start, with d = V0 / island area (section 5.1 tests which). | Yes: every head, every component. May depend on retraction and temperature settings (the low-retract print moved Y+K 2 % by 6 ΔE00), i.e. on the user's process, which the calibration measures.                 | Stack thicknesses r_i·P + d, renormalised to P: r_i' = (r_i·P + d)/(P + n·d), n = components. No virtual materials.                                                         | **Kept** (single general term)                                                                                                                                                                       |
| M2  | Interface reflection / anisotropic transport                                   | Beads are welded with a weak index step and voids at bead junctions (diamond voids where four rounded beads meet). Each crossing can reflect or scatter. Layer boundaries are horizontal planes every P; loop boundaries are vertical planes every line width w (0.42 mm). Transport across layers and across loops can then differ, and a wall face (crossing loops) can differ from a top (crossing layers) of the same recipe. | `R_layer`, `R_loop` (reflectance per crossing, 0-1, grey), optionally a roughness or diffuse fraction.                                      | Yes for one polymer family (PLA); possibly different for PETG. Number of layer crossings per mm ∝ 1/P, so it also depends on layer height, but it acts on single-filament parts too, which separates it from M1. | Reflecting planes in the kernel: z = j·P in face and top mode, x = k·w in face mode, y = k·w in top mode (top infill lines). Same Fresnel-sampling code as the outer facet. | **Kept** (may be fitted to ≈ 0)                                                                                                                                                                      |
| M3  | Patchy sub-layer coverage (within-layer optical dot gain)                      | A thin sub-layer laid as a non-uniform film. For a fixed amount of absorber, patchiness lowers absorption (Jensen), lateral scattering raises it back partly (Yule-Nielsen).                                                                                                                                                                                                                                                      | coverage f(t), t = r·P                                                                                                                      | Yes                                                                                                                                                                                                              | coverage fraction per sub-layer                                                                                                                                             | **Dropped** (owner). One residual check, section 5.4.                                                                                                                                                |
| M4  | Material dispersal (`hW`, `hC`)                                                | K mixed into the partner's volume                                                                                                                                                                                                                                                                                                                                                                                                 | h (fraction)                                                                                                                                | Was keyed to roles                                                                                                                                                                                               | virtual materials                                                                                                                                                           | **Dropped** (owner): the earlier sub-layer is solid when the head returns. K+W striping is resolved at ≥ 0.20 mm layers (std 21-26 vs about 8), which says K stays in layer-scale bands at the face. |
| M5  | Surface reflection and gloss                                                   | First-surface Fresnel reflection (about 4-5 % at normal incidence for n ≈ 1.5) and its direction depend on bead crowns and filament gloss. It adds a nearly constant term that dominates dark swatches (pure K reads L* 16-18). TK nubs were mirror-like (ledger section 11).                                                                                                                                                     | specular fraction per orientation (nuisance), per-filament roughness if needed                                                              | Yes                                                                                                                                                                                                              | Already handled as a nuisance by same-orientation K/W references (`calibration-print-design.md` §1 row 5)                                                                   | **Precondition**: fix and verify on pure K first                                                                                                                                                     |
| M6  | Camera photometry at low levels                                                | Phone tone curve, flare and black level compress dark values; unfiltered dark nubs read 8-11 L* lighter than filtered ones (`docs/standing-rules.md`)                                                                                                                                                                                                                                                                             | none in the optics: RAW decode plus a K anchor                                                                                              | n/a                                                                                                                                                                                                              | none (measurement side)                                                                                                                                                     | **Precondition**: RAW only for every scored photo                                                                                                                                                    |
| M7  | Line shape at the face (bead crowns, smear of the top sub-layer over the face) | The last sub-layer of a layer can be pressed over the face edge                                                                                                                                                                                                                                                                                                                                                                   | skin fraction                                                                                                                               | Was tested as a K or top-slot skin                                                                                                                                                                               | `film.py`                                                                                                                                                                   | **Rejected earlier**: wrecks K+W (2.7 → 15-28 ΔE00, `joint-fit/README.md`); slot-order test showed ~no effect on vertical faces                                                                      |
| M8  | Sieve (packaging) effect of thick absorbing films                              | Absorber packed in thicker films absorbs less than the same amount spread                                                                                                                                                                                                                                                                                                                                                         | none new                                                                                                                                    | Yes                                                                                                                                                                                                              | Already in the 1D stack (sub-layers are resolved in z)                                                                                                                      | Built in; no new term                                                                                                                                                                                |

Literature:

- Vochozka, Černý, Šramhauser et al., 2024, "Fused Filament Fabrication 3D Printing Parameters Affecting the Translucency of Polylactic Acid Parts", Polymers 16(20) 2862, https://pmc.ncbi.nlm.nih.gov/articles/PMC11511128/ [opened; FDM]. Transmitted illuminance of 1 mm PLA plaques: flat orientation 194 lx vs portrait 246 lx (the flat one has more layer boundaries in the light path); extrusion multiplier 0.75 → 1.5 drops 256 → 223 lx; layer height effect small and not monotone (0.10 mm lowest, 0.05 and 0.30 highest). The authors attribute orientation to interfaces and air gaps between layers, without measuring void fractions. Supports M2 as plausible and measurable by orientation, and says over-extrusion changes optics, which matters for M1.
- Pranovich, Gooran, Frisvad, Nyström, 2021, "Optical properties and appearance of fused deposition modelling filaments", Advances in Printing and Media Technology 47 (IARIGAI), 134-140, https://orbit.dtu.dk/en/publications/optical-properties-and-appearance-of-fused-deposition-modelling-f/ [opened, abstract only; FDM]. Apparent extinction and scattering of commercial PLA fitted from reflectance vs printed thickness over a background, ΔE00 < 2. Supports the thickness-wedge approach; says nothing on anisotropy.
- Song, Martínez, Bedell, Vennin, Lefebvre, 2019, "Colored Fused Filament Fabrication", ACM Transactions on Graphics 38(5) 141, https://arxiv.org/abs/1709.09689 [opened, abstract only; FDM with a mixing nozzle]. Perceived colour is set by stratum thickness within each layer, the same principle as Bambu sub-layers. I did not read the full paper, so I cannot say what it reports on minimum stratum thickness or transients.
- Kuipers, Elkhuizen, Verlinden, Doubrovski, 2018, "Hatching for 3D prints: line-based halftoning for dual extrusion fused deposition modeling", Computers & Graphics 74, 23-32, https://arxiv.org/abs/1805.01375 [opened, abstract; FDM, dual extrusion]. States that perceived tone still needs calibration (future work): no tone model to borrow.
- Kazmer, Colon, Peterson, Kim, 2021, Additive Manufacturing (listed on https://par.nsf.gov/biblio/10552494 with Colon, Kazmer, Peterson 2023, "Transient modeling of material extrusion by system identification", Research Square preprint) [opened, listing and abstract; FDM]. Process faults include "delays and reduced melt pressures due to drool prior to extrusion"; extrusion is "a transient process with a high frequency of starts, stops". Supports M1 being a transient at every start, with a sign that depends on settings (drool can also under-deliver), so `d` must be fitted, not assumed positive.
- Hébert, Hersch, 2004, "Classical print reflection models: a radiometric approach", Journal of Imaging Science and Technology 48(4) 363-374, https://lspwww.epfl.ch/publications/colour/cprmara_04.html [opened, abstract; paper printing, not FDM]. Framework for interface reflections and multiple internal reflections between a surface and a substrate; the radiometric template for treating M2 as interfaces with a reflectance per crossing.
- Brunton, Arikan, Urban 2015 (material arrangement a few mm below the surface changes colour; optical dot gain) and Babaei et al. 2017 (colour contoning by stacked layers) [via repo, `project/research/flat-surfaces.md` §2.2; material jetting, not FDM]. Not reopened.

Not found: any FDM study that measures reflectance per bead or layer interface, or per-visit over-deposition in tool-changer sub-layer printing. Both must be measured by us.

## 3. Existing prints: what each can isolate, and its status

Status words: **fit** (may be used to fit), **locked** (held-out test, scored once), **seen** (has influenced a black decision; exploratory only for black).

| Print (ledger section)                                         | Data available                                                                                                        | Can isolate                                                                                           | Cannot isolate                                                      | Status for the black question                                                                                                                            |
| -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sub-layer thickness test (9, per-band table)                   | IMG_2784, per-band lin RGB, paper beside each band ×0.85; 0.28 band excluded                                          | M1 vs layer height for C and K (same r, P varied); generality C vs K                                  | M2 (no solo column at several heights); K and C at only one r       | seen (motivated the "0.08 more saturated" note and the owner's M1)                                                                                       |
| Quick low-dose (3, B and C)                                    | Lamp photos (baseplate-normalised), top-down photos; Y+K and W+M at 2/5/10/20 %; default vs low-retract               | dose floor shape for K and M (generality); retraction sensitivity of M1                               | P fixed (0.2), so M1 vs a minimum-dose law only through the r shape | seen (dose-floor rule, patch floor)                                                                                                                      |
| Model test print (1)                                           | IMG_2751 overhead, W-nub ×0.85; K+W 5-50 %, Y+K 2-50 %, C/M/Y walls over white/black core, Y 2 walls over black core  | M2 exploratory (walls over cores vs wedge tops); K in a translucent partner (Y) vs in W               | M1 (one P)                                                          | seen (patch design; not clean for muPrior)                                                                                                               |
| Quick black with C and M (6)                                   | IMG_2768 one photo, paper-normalised; C+K, M+K 5/20/50 %                                                              | K in translucent C, M                                                                                 | M1 (one P); dark values most exposed to M6                          | seen (patch, `'physical'` model)                                                                                                                         |
| Calibration check (5, A)                                       | c70d9b10 paper and paper+K normalised per nub; Navy, Forest K5                                                        | none in isolation                                                                                     | everything (mixed geometry)                                         | locked for general model changes, but seen for black (its Navy/Forest errors motivated the patch work); report, do not decide                            |
| TK v2, SUNLU translucent black (11)                            | 6 nub photos + sharp wedge, W-nub, base and paper variants; K+W ramp, C/M/Y+K 5-35 %, Navy, Forest, K solid vs 3-wall | generality of M1 and M2 to a translucent dark filament (TK optics come from its wedge, not its mixes) | M1 vs P (one P)                                                     | seen (the opacity key; not clean for the patch question). Its mixes were not used to fit any dose term: usable as a secondary check with that disclosure |
| Top-down wedge (10, `wedge-results/`)                          | 3 photos, per tile p30 stat                                                                                           | transport across layers (z) per filament, tops                                                        | loops (x)                                                           | fit (already used by the joint fit)                                                                                                                      |
| Bleed coupon A (lateral leakage sections)                      | 7 RAW faces + 4 JPG, per window                                                                                       | pure K control: M5/M6 on single-filament black                                                        | mixes                                                               | seen; pure-K residual is the precondition test (exploratory)                                                                                             |
| Slot-order tests (4, E)                                        | per-strip numbers, which strip is swapped is unknown                                                                  | nothing reliably                                                                                      | order effect                                                        | unusable for decisions                                                                                                                                   |
| Low-dose full, interior test, TK v1                            | no numbers                                                                                                            | nothing                                                                                               | everything                                                          | unusable                                                                                                                                                 |
| Plate v3-A (pre-registered, `project/test-prints/plate-v3-A/`) | mid-print (Dec 6)                                                                                                     | not used by this plan (owner decision)                                                                | n/a                                                                 | not used here; unchanged; its own pre-registration stands                                                                                                |
| Prusa fitting set / holdout                                    | third-party swatches                                                                                                  | base optics priors                                                                                    | P3C sub-layer mechanics (other printer and process)                 | fit / locked as in `docs/goals.md`; not informative for M1 or M2                                                                                         |

### 3.1 Tests possible now on existing data (all exploratory)

- **X1, M1 generality from the sub-layer test.** Fix the optics (joint model), fit one shared `d` to the 10 bands of both columns, then fit `d_C` and `d_K` separately. Report both, and the cyan blue channel as the lighting control. Crude estimate to beat: the K column lightens by 6.5 L* from 0.08 to 0.24 mm; the model test K+W slope (10 → 20 %: L* 59.3 → 44.5) makes that about 4.4 % effective K, so 0.9·d·(1/0.08 − 1/0.24) ≈ 0.044 and d ≈ 0.006 mm per visit. Different photos and normalisations: order of magnitude only.
- **X2, dose floor.** With `d` from X1, predict quick low-dose Y+K and W+M 2/5/10/20 % at 0.2 mm (lamp 1 primary). Additive `d` predicts 2 % and 5 % still apart (about 5 % vs 8 % effective); a measured 2 % ≈ 5 % means the transient is not purely additive. Report the residual shape; do not add a floor term.
- **X3, anisotropy.** With the joint optics (fit on walls + wedge), compare model test row 1 (C, M, Y walls over white and black cores, Y 2 walls over black core) and the TK solid vs 3-wall nubs with the kernel at `R_loop` = 0, 0.1, 0.2, 0.3 and `R_layer` = 0. The wedge already constrains `R_layer` through the optics; a fitted `R_loop` > 0 that also lowers the Y-over-black-core error is a lead, not a result.
- **X4, K in partners.** With X1's `d` and X3's `R_loop`, no other refit, predict C+K, M+K, Y+K, K+W and Navy/Forest (model test, quick black, check print) with the patch off. Report against the patch and the old `'physical'` model. This tells whether the general model is worth the new prints; it decides nothing.
- **X5, pure K.** Bleed coupon A K block and K pin per face: is the error an additive offset (M5, M6) or a gain? If additive and orientation-dependent, the same-orientation K references of the new prints cancel it; if not, stop and report before scoring any dark mix.

Run X1-X5 on the dev box only if under 10 minutes in total; otherwise as one `app/sims/black-explore.sim.ts` job per test on `.github/workflows/sim.yml`.

## 4. Honest-evaluation roles

- **Base optics (C, M, Y, K, W):** start from the current shipped calibration (`model_cone.json` / joint model, fitted on earlier walls and the wedge). They may be refined only on the fit pieces of each print (solos, tiles, ramps), never on held-out pieces.
- **Fit and selection:** the fit pieces of each standalone print (section 5.0), plus the Prusa fitting set for base-optics priors only. Model-family choice (variants in 5.3) is made on fit pieces only and committed before any held-out window is measured.
- **Fresh test sets (pre-registered, scored once):** the held-out pieces of V; all of L (parameters frozen from V); the mixes of L-BG and L-TK (parameters frozen from V + L, each filament's optics from its own solos).
- **Seen sets (report only, labelled "seen"):** every existing print in section 3. The check print, model test print and Prusa holdout stay locked for the general model and are scored once at the end, but for this question their result is disclosed as influenced.
- **Lead decisions (Dec 6; Maia may still overrule):**
  - (a) withdrawn (Maia, Dec 6): plate v3-A is mid-print and not used or changed by this plan until its results exist.
  - (b) Plate v3-A stays unchanged (no 0.08 band). The layer-height ladder L covers the 1/P dependence.
- Fit black's optics excluding swatches at ≤ 10 % K (`docs/standing-rules.md`). With M1 in the model the floor region is now explained by `d`, not modelled separately; the exclusion still applies to the optics fit, and the ≤ 10 % swatches become the test of `d`.

## 5. Minimal new prints

All files: pieces ≤ 130 mm, each on its own plain rounded-rectangle base with its own K and W reference pins (W 6 mm, K 3 mm as in plate v3 A'), every solid part 100 % zig-zag infill and top/bottom shells about 20, `flush_into_infill = flush_into_objects = flush_into_support = 0`, `tools/check_3mf.py` OK with no warnings, slice checked with `tools/gcode_check.py` (sub-layer Z offsets, flows, no merged infill). Slot 4 = Overture opaque black unless a run says otherwise. Process "0.20mm CMYK" except the layer bands. Photos: RAW (ProRAW or DNG), Live Photo and filters off, white paper in frame, one straight-on wall shot and one overhead.

### 5.0 Order and fit/test structure

Choice: **a fit print followed by fresh test prints, with a fixed within-print split in the first one.** Reasoning:

- `R_loop` (wall face crossing loops) is only identified where the same recipe is seen as a vertical skin and as a flat tile: print V. `d` is identified at one layer height once K's optics are frozen (a K10 W90 swatch then fixes the effective dose). So V alone can fit `d` and `R_loop` and still hold out the black-in-translucent-colour case that the general model must explain. If those held-out pieces fail, no general term is left to rescue them: V can reject the general model, and it is the cheapest print that can (one layer height, one tool set of C, Y, K, W, two small pieces).
- The 1/P law of `d` and `R_layer` need several layer heights: print L. Testing it with `d` and `R` frozen from V is a stronger test than a split inside L, because every L window is out of sample, including the two layer heights V never saw.
- A within-print split is used only where a print has to fit something new: in V (`d`, `R_loop`) and in the generality prints (each test filament's own optics from its solos and ramps).

| Order | Print | Fit pieces (rule fixed now)                                                                                      | Held-out pieces                                                                                      | Parameters frozen from                                                           |
| ----- | ----- | ---------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| 1     | V     | piece V1: every single-filament piece (C, Y, W skins and tiles) and the one K mix with a white partner (K10 W90) | piece V2: every mix whose partner is not white (K10 C90, K10 Y90) and the non-black minority C10 W90 | base optics (refined on V1 solos only)                                           |
| 2     | L     | none (only the per-head and per-area secondary tests of 5.3 use the 0.16 band)                                   | every window                                                                                         | V                                                                                |
| 3     | L-BG  | brown and grey solo columns and wedge tiles (their own optics only)                                              | every brown and grey mix; anchors K10 W90, K10 C90                                                   | V + L (general terms refitted on V and L fit data, committed before L-BG photos) |
| 4     | L-TK  | TK solo pieces (and the TK v2 wedge)                                                                             | every TK mix                                                                                         | V + L                                                                            |

Rule for the split, stated once: **single-filament pieces and white-partner mixes of one reference minority are fit; mixes with a translucent or coloured partner and every other minority are held out.** It is fixed before printing and does not depend on any measured value. If V rejects the general model (5.4, stop rule), stop and report to the lead before printing L.

### 5.1 Print L: layer-height ladder (isolates M1, separates it from M2, tests generality)

- One multi-part object (prime tower on), height bands by `Metadata/layer_config_ranges.xml`: **P = 0.08, 0.16, 0.28 mm**, 3 mm per band, 0.6 mm K divider stripes as in the sub-layer test (they worked). Sample band centres only, at least 0.8 mm from a divider (lateral bleed).
- Columns 8 mm wide × 4 mm deep, solid, 2 mm gaps, a W pin and a K pin at each end of the piece:

| Column | Recipe              | What it isolates                                                                                                                                                                  |
| ------ | ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1      | C solo              | M2 only: a single filament cannot show M1; any change with P is interfaces (R_layer) or photo                                                                                     |
| 2      | C10 W90             | M1 on a translucent minority                                                                                                                                                      |
| 3      | C90 W10             | M1 on a white minority (the old "not white" rule removed)                                                                                                                         |
| 4      | M10 W90             | M1 on a second colour head                                                                                                                                                        |
| 5      | K10 W90             | M1 on black, scattering partner                                                                                                                                                   |
| 6      | K30 W70             | separates sub-layer thickness t = r·P from 1/P (residual check 5.4)                                                                                                               |
| 7      | K10 C90             | K in a translucent partner: M1 plus M2 (the asymmetry)                                                                                                                            |
| 8      | K10 Y90             | second translucent partner                                                                                                                                                        |
| 9      | C50 M50             | M1 cancels in the ratio at 50/50 with a shared `d` (r' stays 0.5): control for M2 in a mix and a direct test of shared vs per-head `d` (per-head values shift the ratio with 1/P) |
| 10     | K10 W90, 16 mm wide | per-area vs per-start form of M1: a fixed volume per start gives half the thickness on twice the area                                                                             |

- Size: 10 columns (one 16 mm) ≈ 106 mm + gaps and pins ≈ 128 mm. If over 130 mm or the slice is over about 75 min, drop column 4 first, then the 0.16 band.
- **Run L-TK:** the same file with SUNLU Transparent Mist Black in slot 4 (section 5.5 gives what that run cannot test). Its optics come from the TK v2 wedge and solo nubs plus the solo pieces of this run, never from its mixes.

### 5.2 Print V: orientation pair (isolates M2, vertical vs horizontal)

- 0.2 mm layers, two pieces of ≤ 130 mm (V1 fit, V2 held out), each on its own base with W and K pins, C, Y, K, W loaded (M not used).
- One unit per recipe, about 20 mm wide: the front face shows vertical skins of 1, 2 and 3 loops (0.42, 0.84, 1.26 mm) over a core that is K in its lower half and W in its upper half (one face shows both backings); the top shows flat tiles of 0.4, 0.8 and 1.2 mm over a K|W split base (the existing wedge geometry). Same recipe, thickness and backing in two orientations.
- V1 (fit): C, Y, W solo units and K10 W90. V2 (held out): K10 C90, K10 Y90, C10 W90.
- Fitted on V1: `d` (shared, per-area form; K optics frozen), `R_loop`, and refinements of C, Y, W optics. `R_layer` is fixed at 0 in V: at one layer height it cannot be told from the filaments' own scattering, which the earlier top-down wedge already absorbed; L's solo C column tests it.
- Isotropic transport predicts the K-vs-W contrast of a vertical skin close to the tile of equal thickness (kernel geometry only); `R_loop` > 0 predicts less contrast on the vertical skins and a darker K10 C90 skin.
- Clear add-on dropped: Maia has no clear PLA (Dec 6).
- Optional cheap measurement (not required, coverage is out of scope): a cut cross-section of a K30 W70 column under a phone macro, to see whether the K films are continuous layer-scale bands and how thick they are relative to nominal (bears on M1 only if resolved).
- Optional cheap measurement for M1: two 20 × 20 × 4 mm solid K10 W90 blocks, one at 0.08 and one at 0.28 mm (two prints, or one object with two bands cut apart), weighed on a 0.01 g scale. The extra mass per extra visit gives `d` directly (expected order 0.1 g at d ≈ 0.006 mm); flow calibration cancels in the difference only roughly, so this is a sanity check, not a fit input.

### 5.3 Predictions to pre-register (before photos), model variants

For each print, fit every variant on the fit pieces named in 5.0 (for L, L-BG and L-TK: on all fit data of the earlier prints), then write predictions for every held-out window into `project/test-prints/black-physics/predictions-<print>-<variant>.json` with the commit hash, before the held-out windows are measured. Fit pieces may be photographed and measured first; the held-out windows are measured only after the commit.

| Variant | Content                                                                                                              |
| ------- | -------------------------------------------------------------------------------------------------------------------- |
| P0      | shipped model as it is: shipped optics + ×3 patch (reported)                                                         |
| P0r     | patch model refitted fairly: same fit pieces, same optics refinement, patch on, no `d`, no R (the comparator in 5.4) |
| G0      | optics only, no patch (raw physics)                                                                                  |
| G1      | G0 + shared `d` (per-area form)                                                                                      |
| G1s     | G0 + shared `d` (per-start form, V0)                                                                                 |
| G1h     | G0 + per-head `d` (5 values)                                                                                         |
| G2      | G1 + `R_layer`, `R_loop`                                                                                             |
| G2h     | G1h + `R_layer`, `R_loop`                                                                                            |
| Ref     | old `'physical'` (dK, dC, hW, hC), comparison only, cannot ship                                                      |

For L-TK and L-BG, the TK, Brown and Grey optics come from their own wedges and solo pieces only (section 5.5); `d` and R are frozen from the V + L fit. P0 and P0r get the same test-filament optics with the patch on (the patch applies only to opaque dark filaments, so for TK it is off by the opacity key, as shipped). Commit those solo-only fits with the predictions; the solo photos may be taken first, the mix windows must not be looked at before the commit.

**Shared vs per-head (pre-registered test).** Per-head `d` is adopted only if all of: (1) per-head values fitted on L's 0.16 band (columns 2-5, 9) predict the 0.08 and 0.28 bands of those columns better than V's shared value by ≥ 0.3 median ΔE00 (the photo noise floor); (2) at least one head's 95 % interval excludes the shared value; (3) column 9 (C50 M50) moves with P as the per-head values predict and not as a shared value predicts (a shared value keeps it fixed). This secondary test runs after the primary L score is recorded. Otherwise one shared value. The same rule decides per-area vs per-start (column 10 vs column 5).

### 5.4 Accept rules for removing the patch

**Stop rule on V (print 1).** The general model is rejected, and L is not printed before the lead decides, if on V2 the selected general variant has median ΔE00 > max(P0r + 0.5, 5) on the K10 C90 and K10 Y90 pieces.

Comparisons use P0r (fair refit); P0 is reported beside it. The general model (the best of G1/G2 chosen on V1 fit pieces before V2 is measured) replaces the patch if, on the held-out windows of V2 and all of L (Overture black):

1. median ΔE00 ≤ P0r median + 0.3 and p90 ≤ P0r p90 + 1.0 on all held-out windows;
2. on the black-in-colour windows (L columns 7, 8 and the V2 K10 C90, K10 Y90 skins and tiles) median ≤ P0r + 0.5, and on K+W windows no worse than G0 + 0.3;
3. on L-TK with frozen `d` and R: median ΔE00 ≤ 5 on the TK mixes and not worse than G0, and on L-BG the Brown and Grey rules of 5.5 hold (the patch must not be needed for any dark filament);
4. the code has no role list in the optics: no `dark`, `white` or opacity key in `materials.ts` or `effectiveRatios`, and no threshold on ratio (the `< 0.5` and not-white rules gone).

Then remove the patch, the black-in-colours optimiser rule and the opaque-dark role together, and rerun the benchmark with and without each (`data/benchmark/results.md`). If rule 1 or 2 fails, the patch stays and the result is reported as it came out. Locked sets (check print, model test, Prusa holdout) are scored once at the end and disclosed as seen for black.

**Residual check (coverage, finding only).** After fitting G1/G2, regress the residuals of print L on sub-layer thickness t = r·P with 1/P as a covariate: K10 vs K30 at the same P separates them. M1 predicts no t-dependence once 1/P is in; coverage would predict a residual that grows as t shrinks. The averaging argument (many layers in the window) is strongest on wall faces (a 3 mm band window covers 10-37 layers) and weakest on tops and thin skins, where one last sub-layer or a few layers make the colour: run the check on the V tiles and skins as well, and report a slope with its interval. No coverage term is added in this plan.

### 5.5 Generality prints: test filaments and the 5-head limit

The P3C had five heads (1 C, 2 M, 3 Y, 4 K, 5 W), so a test filament replaced a slot for one print. **Update Dec 6: Maia now has 6 heads; the slot plan for L, L-BG and L-TK below predates that and is to be revised (print V is unaffected).** Maia has (Dec 6) an **opaque brown PLA** (dark, not black) and the **Snapmaker Grey** from the CMYK set (believed slightly translucent, like C, M, Y). No clear PLA, so the clear add-on of print V is dropped.

Rule for every test filament: only its own optics (μt and albedo per channel) are fitted, and only from its solo pieces (wedge tiles over K|W, solo wall columns). Frozen from the V + L fit (Overture black): `d` (shared, or per head if 5.3 adopted it; a test filament in a swapped slot inherits the shared value), `R_layer`, `R_loop`, Ri, g, rback and the optics of C, M, Y, K, W. Its mixes are never fitted; they are the test.

| Print | Slot changes                        | Tests                                                                                                           | Cannot test in that print                                                                                                                                   |
| ----- | ----------------------------------- | --------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L-TK  | 4: K → SUNLU Transparent Mist Black | a translucent dark filament with the same general terms                                                         | anything with opaque K, including the K reference pins (normalise with the W pins, paper and the C solo column; say so in the ledger); K-vs-TK side by side |
| L-BG  | 2: M → Grey; 3: Y → Brown           | an opaque dark non-black (Brown) and a moderately absorbing translucent (Grey), next to opaque K kept in slot 4 | magenta and yellow mixes, K in Y (column 8 of L), C50 M50                                                                                                   |

Why these slots in L-BG: Brown in slot 3 sits above C and below W in every layer, the same stacking as K (slot 4), so Brown mixes copy the black geometry exactly. Grey in slot 2 also sits above C and below W. K and W stay loaded, so every piece keeps its K and W reference pins and the K10 W90 anchor.

**Print L-BG** (one multi-part object, the ladder heights 0.08, 0.16, 0.28 mm as in 5.1, same rules, piece ≤ 130 mm), 10 columns of 8 mm:

| Column | Recipe      | Purpose                                                                           |
| ------ | ----------- | --------------------------------------------------------------------------------- |
| 1      | Brown solo  | Brown optics (wall); interfaces in an opaque dark filament                        |
| 2      | Brown10 W90 | absorption-only darkening in a scattering partner (pair of K10 W90)               |
| 3      | Brown30 W70 | second dose; t vs 1/P residual check                                              |
| 4      | Brown10 C90 | dark-in-translucent-colour (pair of K10 C90): the asymmetry case                  |
| 5      | Grey solo   | Grey optics (wall); interfaces in a translucent filament                          |
| 6      | Grey10 W90  | weak absorber in white: `d` must carry over                                       |
| 7      | Grey30 W70  | second dose                                                                       |
| 8      | Grey10 C90  | translucent-in-translucent                                                        |
| 9      | K10 W90     | anchor: same window as print L column 5 (cross-print check of `d` and photometry) |
| 10     | K10 C90     | anchor: same as print L column 7                                                  |

Plus a separate wedge piece (≤ 130 mm, 0.2 mm layers, solid, own K and W pins): Grey tiles 0.2, 0.4, 0.8, 1.6, 3.2 mm and Brown tiles 0.2, 0.4, 0.8 mm (opaque, so it hides early) over K|W split bases, as in `P3C top-down translucency wedge`. Solo pieces = columns 1 and 5 plus these tiles. If slice time is over about 75 min, drop column 3, then column 7, then the 0.16 band.

**Pre-registered accept rules** (predictions for G-variants, P0 and P0r committed as in 5.3; the general model is scored against P0r, same thresholds style as L-TK):

- **Brown (opaque dark, not black).** With the frozen general terms and Brown's optics from its solos only: median ΔE00 ≤ 5 on columns 2-4 (all bands) and no worse than G0 on them; column 4 (Brown10 C90) within 0.5 ΔE00 of the error on K10 C90 in the same print (column 10), so the black explanation by absorption alone carries over. A residual on Brown10 C90 that matches the K10 C90 residual would mean the K-in-colour problem is not about black at all.
- **Grey (moderately absorbing, translucent).** Same: median ΔE00 ≤ 5 on columns 6-8 and no worse than G0; the wedge tiles not fitted at 3.2 mm (held back from the optics fit) predicted within 3 ΔE00.
- **Anchors.** Columns 9 and 10 must agree with print L columns 5 and 7 within 1.5 ΔE00 band by band, or the L-BG photo set is judged unusable (not a verdict).
- Any failure is reported as it comes out; nothing is refitted on these mixes.

## 6. Plan for the implementer (numbered)

1. Runner: re-photograph in RAW, with paper and K/W references, the prints that still exist (sub-layer test, quick black C/M, quick low-dose, TK v2); add every value to the ledger and `measurements.json` with the normalisation. Exploratory only.
2. Implementer: precondition X5 on bleed coupon A and the new RAW photos; stop and report if pure K cannot be predicted within about 3 ΔE00 with same-orientation references.
3. Implementer: add the general per-visit deposit to `composeMaterials` behind a new `blackModel`-independent option (e.g. `deposit: { form: 'area' | 'start', d: number[] }`, one value or one per filament), applied to every component of every multi-component recipe, renormalised to P. Unit tests: single filament unchanged; d = 0 identical to G0; C50 M50 unchanged with a shared d.
4. Implementer: add interface planes to the kernel (layer boundaries every P; loop boundaries every line width in face mode; line boundaries in top mode) with reflectance `R_layer`, `R_loop`, CRN finite-difference gradients like the current dose terms. Verify: R = 0 reproduces the current kernel bit for bit; lossless test (albedo 1, Rb 1) still returns 1.000.
5. Researcher or implementer: run X1-X4 (section 3.1) as exploratory, one sim job each if long; report, decide nothing.
6. Generator agent: build print V first (pieces V1, V2); after V passes, L, then L-BG (with its wedge piece) and L-TK with the checklist of `docs/bambu-studio-notes.md`; `check_3mf.py` OK, slice time and grams reported, G-code checked for sub-layer offsets and flows at each band.
7. For each print in the order of 5.0: measure the fit pieces, fit G0, G1, G1s, G1h, G2, G2h, P0r on them (and on earlier prints' fit data), commit predictions for every held-out window (section 5.3) before the held-out windows are measured. Apply the V stop rule before printing L.
8. Runner: collect the V, L, L-BG and L-TK RAW photos, measure, fill the ledger the same day.
9. Score once with the accept rules of 5.4; run the shared-vs-per-head test and the coverage residual check; report as it comes out, with and without each band-aid.
10. If accepted: remove the patch, the black-in-colours rule, the opaque-dark role and the `'physical'` dK/dC/hW/hC code; update `docs/goals.md` band-aid list.

## 7. Risks and open questions

- **`d` and K's absorption trade off at one layer height.** V fits `d` at 0.2 mm with K's optics frozen, so an error in K's optics goes into `d`. L tests that out of sample (0.08 and 0.28 mm); plate v3-A stays unchanged (decision (b)), so it cannot help here.
- **Few held-out windows in V2** (3 recipes × 6 thicknesses × backings). The stop rule is coarse by design; a pass on V is not acceptance.
- **The interface mechanism may not explain the asymmetry.** If G2 fits `R_loop` ≈ 0 and black-in-colour still fails, the remaining candidates are outside this plan (coverage, or something unknown). Then the patch stays and that is the finding.
- **Interfaces in the kernel are a real change** (surface crossings inside the medium, gradients by finite differences). Cost: more steps per photon; check the browser fit time.
- **Per-start vs per-area.** If `d` is a fixed volume per start, calibration on small nubs overstates it for large model areas. Column 10 tests this; real models have long islands.
- **`d` depends on settings** (retraction, temperature, prime volume). It belongs to the user's process and must be re-fitted when those change.
- **Photometry at low levels** can mimic "black too dark". RAW only; if a scored photo is JPEG, say so.
- **Lighting gradient along the band height** (the sub-layer test photo brightened toward the bottom). Every band needs paper or a reference at the same height; the cyan or W column is the in-photo control.
- **Print time.** L at 0.08 mm with 5 heads can exceed an hour; cut order is in 5.1.
- **Prusa data cannot inform M1 or M2** (other printer, no Bambu sub-layers), so the "fit on Prusa only" rule cannot cover these terms; this plan fits them on the fit pieces of the standalone prints and tests them on held-out pieces and later prints (section 5.0).

## 8. What I did not check

- I ran no kernel and no fit; every number in section 1 and 3.1 is read from the ledger or is back-of-envelope.
- I did not read the full texts of Song et al. 2019, Pranovich et al. 2021 or Hébert and Hersch 2004 (abstracts only), nor reopen Brunton 2015 or Babaei 2017.
- I did not find the source of the note "layer height alone doesn't change a flush wall's colour" (`docs/bambu-studio-notes.md`); no ledger entry supports it. Print L column 1 tests it.
- I did not check whether the physical prints named in step 1 still exist.
- I did not open the per-photo entries of `measurements.json` for TK v2 or the low-dose prints, nor the G-code of the earlier sub-layer test (the 9.8 % flow is quoted from `docs/bambu-studio-notes.md`).
- I did not inspect P3C tool-change, prime and wipe settings that set the size and sign of `d`.

## Decision on interface reflection (Dec 7, Maia and lead)

`rLayer` and `rLoop` are each one global grey scalar per polymer and process profile, never per filament or per channel. **Default 0 in the shipped model.** Literature and first-principles estimate (researcher, Dec 7): welded PLA seams have no index step; the reflection comes from bead-junction voids (CT: 1-5% void fraction in desktop solid PLA), giving R_eff about 0.01-0.05 per layer crossing in pigmented PLA (upper bound about 0.1-0.15 from clear-PLA transmission studies, e.g. Vochozka 2024, PMC11511128). The 0.25 used in recovery tests is a test value only. Void size shrinks with layer height, so the effect may scale per mm (then it is absorbed by bulk scattering at a fixed layer height) rather than per crossing.

Adoption rule, fixed now: print L gets solo C, M, Y, W tiles of equal total thickness at 0.08, 0.16 and 0.28 mm layers (printed upside down, bed face viewed, black and white backing above, K and W pins per piece). Over black, a constant R per crossing predicts the 0.08 vs 0.28 difference rising with the number of crossings (expected +1 to +5 L* for R 0.01-0.05 in CMYW); a per-mm effect predicts a flat trend. `rLayer` > 0 is adopted only if: the 0.08 vs 0.28 difference over black is at least twice the paired photo noise, with the same sign in at least 3 of 4 filaments; leave-one-filament-out error improves; and one final score on the held-out pieces confirms it. Otherwise it stays 0. `rLoop` follows the same rule, from the orientation print only. Predictions for R = 0 and fitted R are pre-registered before the photos.

## Revision for 6 heads (Dec 7)

Supersedes the slot plan of 5.5 and the layouts of 5.1 (L), L-TK and L-BG, and adds the interface-reflection ladder of the Dec 7 decision. Print V (5.2) is unchanged. Everything above stays as written; where this section differs, this section applies. Research only: no file generated, nothing measured.

New facts: the P3C has 6 heads. Slots 1-5 are C, M, Y, K (opaque Overture) and W (Bambu White) in every print below. Slot 6 holds the test filament (SUNLU Transparent Mist Black "TK", an opaque brown PLA "Brown", or the Snapmaker Grey "Grey"); it is support for normal prints. Mixed slots now start at 7 (`docs/bambu-studio-notes.md`, "6-head P3C"). No clear PLA.

### R.1 Conclusion

1. **Three jobs after V instead of six:** L (now with TK in slot 6 and the 0.28 mm ladder plate riding on its bed range), a short ladder job R08 (0.08 mm), and one L-BG (Grey replaces M in slot 2, Brown in slot 6). L-TK as a separate print is gone. Estimated machine time after V: about 3 h 45 min, against about 7 h for the 5-head plan with the same time model (R.3).
2. **The ladder cannot be part of L's columns.** A tile viewed through its bed face needs its own layer height at z = 0, and one object with a prime tower has one layer height per z range. So each ladder layer height is a bed range of a different job. The 0.28 mm plate rides on L (L's bed range is 0.28 mm, about 3 min extra), the 0.08 mm plate is its own 30 min job.
3. **One L-BG, not two.** Information per hour: the same windows cost about 6 head changes per layer in one print, against 2 × 5 in two prints. Two prints would add about 60 min (two sets of layers and start-up) and no information. Y stays loaded, so Brown and Grey each get a Y-partner mix next to the black anchors.
4. **Design by information (R.2) changed four things the hand design had:**
   - An opaque test filament's absorption is not identified by its solos. With the solos only, Brown mixes have a predictive sd of about 7-9 Lab from Brown's own optics. Adding Brown10 W90 at the 0.16 band as a fit piece brings that to 3-4. So every test filament now also fits its white-partner reference mix at the 0.16 band, which is the 5.0 split rule applied as stated.
   - For `rLayer`, the 0.16 mm ladder level adds nothing (sd 0.0047 against 0.0048 without it). A second tile thickness adds a lot (0.0036). The ladder becomes 2 layer heights × 2 thicknesses.
   - L gets K10 M90, the second-best patch-vs-general discriminator after K10 Y90.
   - Band heights shrink to 2.0 / 2.4 / 2.8 mm with notch dividers. Head changes per layer dominate the time.
5. **What 6 heads make testable that the 5-head plan gave up:** opaque K and TK side by side in one photo, with K reference pins in the TK print; TK mixed with opaque K (K10 TK90, K50 TK50), two dark filaments in one recipe, where the shipped patch acts on K only; TK mixes normalised by K and W pins of the same piece; and Brown or Grey in Y (pairs of K10 Y90) with M the only colour lost in L-BG (M is covered in L).

### R.2 Experimental design: method and numbers (local, exploratory)

Method. Local Fisher information at nominal parameters, computed with the v2 kernel (`predictObs`). The nominal model is the shipped optics with the patch off, d = 0.006 mm, `rLayer` = `rLoop` = 0.03, and test-filament optics guessed:

| Filament | mu_t (1/mm) | albedo           |
| -------- | ----------- | ---------------- |
| Brown    | 15          | 0.80, 0.55, 0.40 |
| Grey     | 2.5         | 0.93             |
| TK       | 1.2         | 0.40             |

The TK values are deliberately not taken from any predictions file.

Observation model:

- Each window is normalised by K and W references of the same orientation and layer height: q = (x - K)/(W - K).
- The window is mapped to Lab, with sigma 1 per Lab coordinate (about the 1 dE00 photo floor).
- Gradients:
  - optics: kernel score-function terms, in log mu_t and logit albedo;
  - d: CRN central differences;
  - `rLayer` and `rLoop`: CRN differences between 0.01 and 0.05.
- Run size: 10 000 photons, one seed, 544 candidate windows.

Nuisance optics carry priors: C, Y, K, W at sd 0.15 (log mu_t) and 0.3 (logit albedo); M at 0.3 and 0.5.

Criteria:

- **Ds-optimal** (Schur complement) for the parameters a print fits;
- **T-optimal** discrimination for held-out windows, ranked by (dE between rival predictions)^2 / (3 sigma^2 + predictive variance). The rivals are P0 (patch) against G (general), and G0 (no d) against G.

Cost model: about 13 s per head change per layer plus about 1.4 min per gram plus 6 min start-up. This is a rough split of V's headless slice (1 h 28 min, 55 layers × 4 heads, 29 g) and must be replaced by each file's own headless slice.

Scratch script, not committed: `app/sims/zz_fim.sim.ts` in a scratch clone. The local run took about 35 min on the shared 4-core box under load 11-13, longer than the 10 min rule allows. The confirmation run goes to GitHub (R.6 step 1).

| Question                                            | Result (local, 10 000 photons)                                                                                                                                                                                                                                             |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `d` per L band, per layer                           | precision gain per layer: 0.08 band 16 300, 0.16 band 14 000, 0.20 band 9 800, 0.28 band 8 000. The fine band is the most efficient even per layer.                                                                                                                        |
| L bands                                             | sd(d) with 10 columns: 3 bands 0.00094, 0.08 + 0.28 only 0.00102, 0.16 + 0.28 0.00164, 0.20 alone 0.00253                                                                                                                                                                  |
| L columns, Ds on `d` given 5 fixed columns          | fixed (K10 Y90, K10 M90, K10 C90, K10 W90, C50 M50): sd 0.00169; greedy adds M10 W90, C90 W10, C10 W90, (C90 W10 again), C: 0.00087. Old 5.1 table: 0.00093.                                                                                                               |
| Patch vs general (P0 vs G, dE76 per window)         | K10 Y90 9-12, K10 M90 5-8, K10 C90 5-7, K10 W90 1.3-5 (larger at 0.08)                                                                                                                                                                                                     |
| `rLayer` from L face columns                        | sd 0.020 (faces barely see layer planes)                                                                                                                                                                                                                                   |
| `rLayer` ladder (C, M, Y, W tiles, K and W backing) | one thickness 1.32 mm: sd 0.0047 at 3 heights, 0.0048 at 0.08 + 0.28; two thicknesses (0.8 + 1.32): 0.0036 / 0.0035. Per filament, best tile: C 1.32, M 0.8-1.32, Y 0.2, W weak (sd 0.03). Expected L*(0.08) - L*(0.28) over K at R = 0.03: C +3.3, M +3.1, Y +2.0, W +0.3 |
| Test-filament solos, greedy D (6 optics parameters) | Brown: tile 0.2, tile 0.8, face; Grey: tiles 0.4, 0.8, 0.2, face, 1.32; TK: tiles 0.4, 0.2, 0.8, face, 1.32                                                                                                                                                                |
| Predictive sd of test mixes from own optics         | Brown, solos only: 7-9 Lab; with Brown10 W90 at 0.16 fitted: 3-4. Grey and TK, solos only: 0.5-1.2 (2-3 for K10 TK90). The partner's optics (C, Y) add up to 5-7 Lab with these priors: the V + L refits must tighten them.                                                |
| Best held-out mixes per test filament               | Brown: T10 Y90, K10 T90, T10 C90, T10 W90. Grey: K10 T90, T10 W90, T10 C90, T10 Y90. TK: T10 W90, T10 Y90, T10 C90, K10 T90; K50 T50 discriminates the patch only (P0 vs G 1.2-14, G0 = G there by construction)                                                           |

MC noise is visible in single windows (for example `rLayer` sensitivity of C30 W70 at 0.20). The ordering of choices, not single values, is what is used, and the GitHub run decides (R.6 step 1).

### R.3 The prints

Common to all:

- every rule of 5 (pieces of at most 130 mm, each on its own base with W 6 mm and K 3 mm pins; solid parts 100 % zig-zag, shells 60; flush into infill, objects and support off; `check_3mf.py` OK with the 6-head checks; `gcode_check.py`; RAW photos);
- the 6-head P3C profile with slot 6 as a colour filament (`P3C_6HEAD_COLOUR_PROFILE`).

Layer-height bands, in one object per job:

- bottom-up 0.28 (bed range, base included), then 0.16, then 0.08 mm;
- band heights 2.8, 2.4 and 2.0 mm;
- dividers are 0.3 mm deep, 0.4 mm tall notches in the face instead of 0.6 mm K stripes;
- windows keep 0.4 mm from a notch: at least 1.2 mm tall, 7-15 layers.

Columns are 7 mm wide × 4 mm deep, with 2 mm gaps. Bed-face tiles are printed upside down with a 1.2 mm K or W backing above and an initial layer of 0.2 mm, so tile thicknesses are 0.2 + n × 0.28: 0.2, 0.48, 0.76, 1.32, 3.28 mm.

**Print L, about 1 h 40 min.** Slots: 1 C, 2 M, 3 Y, 4 K (Overture), 5 W, 6 TK. One object, three pieces.

- **L1, 126 mm, general model, all windows held out.** Columns:
  1. C
  2. C10 W90
  3. C90 W10
  4. M10 W90
  5. K10 W90
  6. K30 W70
  7. K10 C90
  8. K10 Y90
  9. C50 M50
  10. K10 W90, 14 mm wide (per area vs per start)
  11. K10 M90 (new)
- **L2, about 90 mm, TK.** Columns:

  1. TK (fit)
  2. K (reference beside TK)
  3. TK10 W90 (fit at 0.16 only)
  4. TK10 C90
  5. TK10 Y90
  6. K10 TK90
  7. K50 TK50
  8. K10 W90 (anchor to L1 in another photo)

  TK wedge tiles of 0.2, 0.48 and 0.76 mm over K and W (fit) sit in the bed range of L2's base.

- **R28, ladder at 0.28 mm, fit for `rLayer`.** C, M, Y, W tiles of 0.76 and 1.32 mm, each over a K half and a W half, plus bare K and W bed-face references. It lies wholly in L's 0.28 bed range. TK is not in the ladder.

**Print R08, about 30 min.** Same slots, slot 6 empty. One piece identical to R28 at 0.08 mm: tile zone at 0.08, backing at 0.28 through a z range. R08 and R28 are photographed together, bed face up, in 3 frames that rotate their positions.

**Print L-BG, about 1 h 35 min.** Slots: 1 C, 2 Grey (M out), 3 Y, 4 K, 5 W, 6 Brown. Same bands.

- **LBG1:** Brown, B10 W90 (fit at 0.16 only), B10 C90, B10 Y90, K10 B90, K10 W90 (anchor), K10 C90 (anchor).
- **LBG2:** Grey, G10 W90 (fit at 0.16 only), G10 C90, G10 Y90, K10 G90, K10 Y90 (anchor, new).
- **Wedge piece (bed range):** Brown tiles 0.2 and 0.76 mm; Grey tiles 0.2, 0.48, 0.76 and 1.32 mm (fit) and 3.28 mm (held back as in 5.5).

Brown in slot 6 sits above C and Y in every layer as K does, so the held-out pairs B10 C90 / K10 C90 and B10 Y90 / K10 Y90 keep K's stacking. Brown also lands above W, while K is below W. Only the fit piece B10 W90 sees that difference, and the model carries the order explicitly.

Cut order if a headless slice exceeds 1 h 50 min:

1. Bands to 2.4 / 2.0 / 1.8 mm.
2. L2's K50 TK50, or LBG2's K10 Y90 anchor.
3. Print R28 as its own job.
4. TK out of L, back to a separate L-TK.

Columns cost little time. Heads × layers cost the time.

### R.4 Fit and held-out split, fixed now

| Print     | Fit pieces                                                                                                                                      | Held out                                                                                         | Frozen from                                                          |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------- |
| V         | as 5.0                                                                                                                                          | as 5.0                                                                                           | as 5.0                                                               |
| R08 + R28 | every ladder tile: `rLayer` by the Dec 7 rule, with leave-one-filament-out                                                                      | none inside the ladder                                                                           | optics refined on V1                                                 |
| L1        | none for the primary score; the 0.16 band of columns 2, 3, 4, 5 and 9 for the per-head secondary test only, after the primary score is recorded | every window                                                                                     | V (`d`, `rLoop`, optics) and the ladder (`rLayer`, 0 if not adopted) |
| L2        | TK optics only: TK column (all bands), TK wedge tiles, TK10 W90 at 0.16                                                                         | every other window, including TK10 W90 at 0.08 and 0.28; column 2 (K) is a reference, not scored | V and the ladder                                                     |
| L-BG      | Brown and Grey optics only: solo columns, wedge tiles (not Grey 3.28), B10 W90 and G10 W90 at 0.16                                              | every other window and the anchors                                                               | V + L (refitted on V and L fit data, committed before L-BG photos)   |

Order:

1. Measure R08 + R28 and decide `rLayer`.
2. Measure L2's fit pieces and fit TK.
3. Commit the L predictions (variants of 5.3, plus R = 0 and the fitted R).
4. Measure L's held-out windows.

### R.5 Rules: kept and changed

Kept unchanged:

- the 5.0 split rule;
- the V stop rule;
- the accept rules 1-4 of 5.4 with their thresholds;
- the shared vs per-head test and the per-area vs per-start test of 5.3, with the same columns under new numbers: L1 2-5 and 9; L1 10 vs 5;
- the coverage residual check (K10 vs K30, L1 5 and 6);
- Brown and Grey accept rules and the anchor rule of 5.5, using columns B10 C90 vs K10 C90 in LBG1, and the anchors K10 W90 and K10 C90 against L1 columns 5 and 7 band by band;
- the Dec 7 adoption rule for `rLayer` (twice the paired photo noise, the same sign in 3 of 4 filaments, leave-one-filament-out, one final held-out score), and `rLoop` from V only;
- the photo and ledger rules.

Changed. Each reason is a design or feasibility argument from the model at nominal values, made before any print of this series exists.

1. **L-TK is merged into L**, so TK mixes are predicted with `d` and R frozen from V (plus the ladder), not from V + L. Reason: slot 6 makes it one job. Accept rule 3's TK clause applies to L2's held-out windows.
2. **Each test filament also fits its white-partner reference mix at the 0.16 band.** 5.5's "its mixes are never fitted" becomes "never, except T10 W90 at the 0.16 band". Reason: the 5.0 split rule already names white-partner mixes of one reference minority as fit. The design computation shows the absorption of an opaque filament is not identified by solos: predictive sd 7-9 Lab, against the accept threshold of 5.
3. **Ladder: 0.08 and 0.28 mm only, two thicknesses (0.76 and 1.32 mm), one plate riding on L.** Reason: D-optimality for an effect linear in 1/P puts the points at the extremes (computed sd 0.0047 vs 0.0048). The adoption criterion already compares 0.08 with 0.28 only. This changes Maia's Dec 7 text ("0.08, 0.16 and 0.28"), so it needs her or the lead's sign-off. If refused, add a third 0.16 plate (about 25 min) and nothing else changes.
4. **L-BG slots:** Grey in 2 (M out), Brown in 6 (5.5 had Brown in 3, Grey in 2), Y kept. **Bands and band geometry:** 2.8 / 2.4 / 2.0 mm with notch dividers (5.1 had 3 mm bands and K stripes). **Columns** 7 mm wide, and K10 M90 added. Reasons: 6 heads; time is set by heads × layers; K stripes bleed into the windows. These are design changes, not accept rules.
5. **Wedge thicknesses follow the 0.28 mm bed range** (Grey 3.28 replaces 3.2 as the held-back tile).

### R.6 Plan for the implementer and runner

1. **Implementer: commit the design run.** Put the scratch design script in the repo as `app/sims/print_design_6h.sim.ts`, extended to three draws of each test filament's nominal optics (Bayesian D: average log det).
   - Runner: run it on GitHub with `sim.yml`, one shard per job, 100 000 photons, 2 seeds.
   - Pre-registered: if the confirmed greedy orders or thickness choices differ from R.2, use the confirmed ones and record them here before any file is built.
2. **Generator:** build L (L1, L2, R28), R08 and L-BG with the checklist and the 6-head colour profile. Report the headless slice time, grams and layers, and apply the cut order of R.3.
3. **Then as in 5.3, 5.4 and 6,** in the order V → (stop rule) → R08 + L → L-BG, with the commit order of R.4.

### R.7 Not checked

- No slice of any of these layouts. The times use one rough split of V's slice, about 13 s per head change, which is unmeasured.
- Whether a 0.28 mm bed range under 0.08 mm bands slices cleanly with notch dividers.
- Whether Studio's initial layer stays 0.2 mm under a 0.28 range at z = 0.
- **Print V's file is a 5-head export with mixed slots 6-9.** On the 6-head printer mixed slots start at 7. V is not modified here, but the lead must decide whether V is re-exported with the 6-head profile (same parts, recipes and settings) or printed with the 5-head profile.
- The test-filament nominal optics are guesses. Nuisance priors stand in for the V refit, which does not exist yet.
- Per-head `d` and the per-start form of `d` had no gradients in the run, so their columns are kept by the pre-registered rules, not chosen by information.
- Face windows constrain `rLayer` weakly (sd 0.020). The Dec 7 rule's "final held-out score" for `rLayer` therefore has little power on L's faces. Disclosed, not changed.

### Lead decisions on the 6-head revision (Dec 7)

- **Interface-reflection ladder (R08, R28) deferred.** Maia (Dec 7): rLayer and rLoop stay 0 for now and are not worked on. R08 and R28 are not printed in this round, and rule change 3 of the revision does not apply. If L's layer-height bands show a residual trend with layer height that the general terms do not explain, the ladder is revisited as its own decision.
- **Print V is re-exported for 6 heads** (same parts, windows and per-part settings; slot 6 empty and not used for colour; mixed slots 7-10), checked with `tools/check_3mf.py` and a headless slice. Nothing else in V changes, and its registered predictions refer to recipes, not slot numbers.
- The revision's design run (about 35 min on the dev box) is to be confirmed on GitHub (step R.6.1) before L is built.
