# Print V (black physics plan, section 5.2): print instructions

File: `P3C black print V (app export).3mf` (in this folder). It is the app's own export (`app/src/lib/calibration/blackV/`, same exporter path as plate v3: `exportP3C`), one object of 99 solid parts, Bambu Studio 02.09.02.62 project, P3C, "0.20mm CMYK". Regenerate with `OUT=<dir> npx vitest run -c sims/vitest.sims.config.ts sims/black_v_make.sim.ts` (from `app/`); the legend and windows are in `../legend.md` and `../windows.json`.

`python3 tools/check_3mf.py` on this file: **OK** (object 100, 99 parts, 1188 triangles, bbox x 79.4..176.6, y 8..64, z 0..11). One warning, harmless: filament slot 2 (Magenta) is not used by any part (the plan does not need magenta; the P3C has no 6th head, so slot 2 stays loaded or empty). The headless slice (Bambu Studio 02.09.02.62 CLI) was done and checked with `tools/gcode_check.py` (see Estimates); the GUI preview has not been seen. **Do not print before the Studio GUI checks below are done.**

## What it is

Two separate pieces on one bed, each on its own K base with its own W and K reference pins, each photographed on its own (V1 97.2 x 25 mm, V2 73.2 x 25 mm; none longer than 130 mm):

- **Piece V1 (fit)**: units C, Y, W (single-filament skins) and K10 W90.
- **Piece V2 (held out)**: units C90 K10, Y90 K10 and C10 W90.

Each unit (one recipe, 18 mm wide) has at the front three vertical skin columns of 1, 2 and 3 loops (0.42, 0.84, 1.26 mm of the recipe) over a core that is Black in its lower half (z 1 to 6) and White in its upper half (z 6 to 11), and behind it a flat strip with a bare column and tiles of 0.4, 0.8 and 1.2 mm over a Black (front) and White (back) base. Pins between the units alternate White (6 mm) and Black (3 mm), with the face outline, so every unit has a K and a W pin of the same height and orientation beside it. Details: `../legend.md`.

## Filaments (P3C, Bambu Studio 2.9.2)

Slot 1 Cyan (Snapmaker CMYK PLA), 2 Magenta (not used), 3 Yellow, **4 OPAQUE Overture black (not SUNLU Transparent Mist Black: there is no 6th head, so swap it back before this print)**, 5 Bambu White. Mixed slots 6 to 9 print from the real slots (no extra spools):

| Mixed slot | Recipe  |
| ---------- | ------- |
| 6          | K10 W90 |
| 7          | C90 K10 |
| 8          | Y90 K10 |
| 9          | C10 W90 |

Write down which black was in slot 4 and the batch of each filament.

## Settings (already in the 3MF, check them after opening)

- Process 0.20 mm layers, 3 walls (arachne), top 5 / bottom 3 at the project level, prime tower on (exported position), prime volume mode Saving, `flush_into_infill = flush_into_objects = flush_into_support = 0`, `enable_mixed_color_sublayer` on, no supports, auto brim.
- Per part (do not change): every part is solid, 100% infill zig-zag with 60 top and 60 bottom shell layers (more than the tallest part, 55 layers), so every part is all shell and touching parts of the one object cannot merge infill into one filament. (An earlier note here said 20 shells left a 5% gyroid core: wrong, that infill was 100% dense and only labelled "Sparse infill"; see `docs/bambu-studio-notes.md`.)
- The mixed recipes have a 10% component: Bambu Studio may rewrite mixed ratios when the project is loaded or edited. After opening, compare the mixed filament list with the table above and do not edit the filaments.
- `slice_info.config`, the Application version (02.09.02.62) and `filament_settings_*.config` are kept from the template: if Studio shows a custom "project inside preset" printer, stop and tell the lead.

## Estimates (headless slice of this exact file, Dec 6)

Total estimated time **1 h 35 min** (model printing 1 h 28 min), 55 layers, **29.0 g** including the prime tower: Black 12.8 g, White 12.5 g, Cyan 1.9 g, Yellow 1.9 g (the mixed recipes print from these four; the part volumes alone are Black 11 g, White 10 g, the rest 0.4 g per unit). Have at least 20 g of Black and White on the spools. If your slice differs by more than 10%, open the file and look before printing. The Studio CLI prints `Invalid T command (T65535)` at the end (the P3C end gcode, harmless, exit 0).

Checked in the G-code: no sparse infill anywhere (every part is solid), the 1-, 2- and 3-loop skins print as 1, 2 and 3 beads of about 0.42 mm (outer wall beads at y 11.21, 11.62 and 12.05 for the three columns), the 10% sub-layer of K10 W90 is a separate thin layer (K at z = layer - 0.18, extrusion per mm 0.0031 against 0.0277 for the White, 10 : 90) and no filament prints in another part's area.

## Checks before printing

1. (Done, see Estimates.) Headless slice with `bambu-studio-cli` and `python3 tools/gcode_check.py`.
2. For Maia in the Studio GUI: open, slice, preview. (a) The first layers show the Black base, then the Black and White cores and pins, and each skin in its own filament, no merged infill between parts; (b) the four mixed filaments list the recipes above; (c) prime tower on, flush into infill off, volume Saving; (d) slot 4 is the opaque black.

## Photos (calibration photo protocol)

The app copes with ordinary careful photos: it measures the lighting from the white pins and attaches an uncertainty to every window, so there is no paper-evenness gate and no strip to leave.

- **RAW (DNG)**, the **same capture app for every shot** (as for plate v3 A'; the app decodes the vignetting correction the DNG carries). HDR, Live Photo and all filters off. Exposure about +1 stop; do not clip the white.
- **Light**: one lamp or a window (no direct sun), high and to one side at about 45 degrees, **not behind the camera**, nothing bright opposite it (no lamp, window, white sheet or shiny object where the black pin tops and faces would mirror it).
- **Framing**: the piece centred, at about half the frame width, focus tapped on the piece.
- **T**: overhead, straight down. **F**: front, square-on (a front view about 1 cm above the bed is fine).
- **3 frames per view**, moving the phone a few cm between frames (not the lamp). Keep all DNGs.
- **Paper only under tile pieces** (it shows through thin tiles); nothing special in front of the piece.
- **`FLAT`**: one photo of blank flat paper, same camera, settings and light, as a decoder check only. It is not a gate.
- **Poorer-light set**: after the normal V1 views, one extra set of the V1 views in deliberately poorer light (a window to the side, or the lamp moved somewhere worse), for the agreement test.

| File name   | Piece | Photo                                            |
| ----------- | ----- | ------------------------------------------------ |
| `FLAT`      | none  | blank flat paper (decoder check only)            |
| `V1_T`      | V1    | overhead, 3 frames (`V1_T_2`, `V1_T_3`)          |
| `V1_F`      | V1    | front, 3 frames                                  |
| `V1_T_poor` | V1    | overhead in poorer light, 3 frames               |
| `V1_F_poor` | V1    | front in poorer light, 3 frames                  |
| `V2_T`      | V2    | overhead, 3 frames (held back, see Order)        |
| `V2_F`      | V2    | front, 3 frames (held back, see Order)           |

## Order: V1 is measured before V2 predictions are committed

1. Print everything (one print). Photograph all of them.
2. **Send V1_T and V1_F first** (and slice time, grams, the black used, anything odd). V1 is measured and its values go into the ledger. The shipped-model predictions (P0, `../predictions-P0.json`) are already committed and cover V1 and V2.
3. The general-model and P0r predictions for V2 are then written from the V1 fit and committed (`../post-V1/README.md`). **Do not send, open or measure the V2 photos before that commit exists**, and do not look at `V2_T` and `V2_F` measurements; they are the held-out test.
4. Then V2_T and V2_F are measured and scored once.

## What to send back

- The DNG (or HEIC/JPEG if no RAW) originals, unedited and not re-exported by a photo app, with the names above (all frames, `_2`, `_3`). V1 first, V2 held back until told.
- Which black was in slot 4, filament batches, slice time and grams of the actual slice, and anything unusual (stringing, blobs, a layer shift, a skin that looks wrong, warping of the pins).
- Where the lamp stood and its height, the phone and camera app, the zoom and the distance.
- Nothing else is needed: the windows are in `../windows.json`, the score is `../predictions-P0.md` and the post-V1 predictions. Do not look at or edit the predictions after the photos are taken.
