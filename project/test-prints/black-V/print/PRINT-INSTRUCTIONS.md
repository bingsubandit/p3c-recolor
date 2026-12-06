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

Live Photo and all filters off, **RAW (DNG)** (tell the app it is RAW: the tone curve is then known), no HDR, fixed exposure and white balance if the phone allows it, the same settings for every photo. **Use the same capture app for every photo (Lightroom DNG, as for plate v3 A')**: the app decodes the vignetting correction that this DNG carries (the phone lens darkens the corners up to 4x; a different app may carry it differently). **Exposure about +1 stop** (a white pin sits at only about 28% of the raw range at the default exposure; do not clip the white paper). **Flat-field shot first**: a photo of blank, flat white paper filling the frame, same camera position, settings, light and capture app as the piece photos, before the first piece photo (name `FLAT`).

**Paper.** White paper under the pieces and in frame (paper shows through the thin tiles), taped down flat on the bed plane. **At least 30 mm of flat, taped paper in front of each piece** (the camera side of its base front edge), as long as the piece, with nothing else on it. The scoring reads the paper strip in plate mm at the bed plane (z = 0): x from the centre of the first pin to the centre of the last pin, y from 8 to 14 mm in front of the base front edge, in both T and F, projected with the camera fitted from the corner clicks, never placed by hand (rule of `../../plate-v3-A/predictions.md`, "Erratum of 2026-12-06"); a cell within 2 mm of any piece's base outline is dropped, and with fewer than 6 of 8 cells the strip is "not evaluable, retake". **Pieces at least 30 mm apart, or photographed separately** (best: separately, one piece in the frame, so no neighbour's base falls on the strip). The paper strip of this print is the same as the plate's: its lighting evenness control is the same 3% rule.

**Camera and light.** **One diffuse source about 45 degrees off the camera axis**, high and far (a bounce off a white wall or ceiling is good), **with nothing bright where the black pin tops and the walls would mirror it** (no lamp, window, white sheet or shiny object in the mirror direction of the pin tops and faces: a black pin that mirrors a bright source reads far too bright; the K pins of plate v3 A' read 0.085 to 0.094 of the W pins against 0.027 predicted). Do not use two lamps at both ends. **Each piece at most about 60% of the frame width, centred** (the corners of the frame are dark and the vignetting correction is least certain there; the piece and its paper strip stay near the centre). No glare on the tiles (move the lamp, no flash). The same light for all photos; do not move the plate between them.

Per piece two photos:

- **T**: straight-down overhead, camera level and square above the piece, the piece (at most about 60% of the frame width, centred) with its 30 mm of paper in front of it, sharp on the tile surface (tap to focus on the tiles, not the paper).
- **F**: straight-on front shot of the faces: the camera at about the height of the unit faces (about 1 cm above the bed), level, pointing at the middle of the piece, square to the front edge, the piece at most about 60% of the frame width and centred, sharp on the face.

| File name | Piece | Photo                                          |
| --------- | ----- | ---------------------------------------------- |
| `FLAT`    | none  | blank flat paper, before the first piece photo |
| `V1_T`    | V1    | overhead                                       |
| `V1_F`    | V1    | front                                          |
| `V2_T`    | V2    | overhead                                       |
| `V2_F`    | V2    | front                                          |

Take 2-3 frames of each (same framing) and keep the DNG originals (`V1_T_2`, ...).

## Order: V1 is measured before V2 predictions are committed

1. Print everything (one print). Photograph all four.
2. **Send V1_T and V1_F first** (and slice time, grams, the black used, anything odd). V1 is measured and its values go into the ledger. The shipped-model predictions (P0, `../predictions-P0.json`) are already committed and cover V1 and V2.
3. The general-model and P0r predictions for V2 are then written from the V1 fit and committed (`../post-V1/README.md`). **Do not send, open or measure the V2 photos before that commit exists**, and do not look at `V2_T` and `V2_F` measurements; they are the held-out test.
4. Then V2_T and V2_F are measured and scored once.

## What to send back

- The DNG (or HEIC/JPEG if no RAW) originals, unedited and not re-exported by a photo app, with the names above (one best frame per name, the others `_2` ...). V1 first, V2 held back until told.
- Which black was in slot 4, filament batches, slice time and grams of the actual slice, and anything unusual (stringing, blobs, a layer shift, a skin that looks wrong, warping of the pins).
- Where the lamp stood and its height, the phone and camera app, the zoom and the distance.
- Nothing else is needed: the windows are in `../windows.json`, the score is `../predictions-P0.md` and the post-V1 predictions. Do not look at or edit the predictions after the photos are taken.
