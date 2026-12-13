# Depth ladder (1 h test print, Dec 13 2026)

File: `P3C depth ladder.3mf` (Bambu Studio 2.9.2, P3C, slots: 1 C, 2 M, 3 Y, 4 K Overture opaque black, 5 Bambu white; C and M are listed but unused). One piece, 129 x 40 mm on a 1.5 mm black foot, one row 123 mm long, faces 10 mm tall. Rebuild: `cd app && SIM_OUT=<dir> npx vitest run -c sims/vitest.sims.config.ts sims/depth_ladder_make.sim.ts`. Predictions: `sims/depth_ladder_pred.sim.ts` -> `predictions.json`/`.txt`.

Headless slice (CLI, version 2, Dec 13): exit 0, 58 layers, estimated 65 m, 22.1 g (Y 2.9, K 13.6, W 5.6), 103 tool changes. Version 1 (superseded, W cells touched the W strips): 58 m, 20.1 g. `tools/check_3mf.py`: OK (two unused-slot warnings, C and M).

Process: default "0.20mm CMYK" (0.2 mm layers, 3 walls arachne, 5 % infill, top 5, bottom 3), flush into infill, objects and support off. Nothing set per part: every cell has the process walls and the default sparse infill behind its face, as on the calibration card.

## Layout (version 2, Dec 13: no white touches white)

Left to right, strips 10 mm deep, cells 10 x 10 mm face (K strips 3 mm, W reference strips 4 mm):

K | Y3 | W | K | W3 | K | W6 | K | W | Y6 | K | Y10 | W | K | W10 | K | W20 | K | W | Y20 | K

Every white cell (W3, W6, W10, W20) has a K strip on both sides, so no white cell touches white and there is a visible edge (and no sideways diffusion) between a white cell and any white reference; the W reference sits one K strip away from each white cell (W3: left; W6: right; W10: left; W20: right). Y cells touch a W strip on one side and a K strip on the other (Y3 and Y20 have the piece end on the other side). Depths d = 3, 6, 10, 20 mm behind the face; all faces in one plane. The card's 6 mm W strips do not fit a 130 mm piece with nine K strips, so the W references are 4 mm (2 mm window). Positions: `layout.json`; views: `depth-ladder-top.png`, `depth-ladder-front.png`. Piece 129 mm (foot side margin 3 mm).

**Superseded version 1** (K | Y3 | W | W3 | K | Y6 | W | W6 | ...): each W cell touched a W strip (one L-shaped white body from above). Replaced the same day before printing. Its predictions are unchanged in value (the models do not see neighbours; `predictions.json` is the same set of numbers).

Checklist (`docs/bambu-studio-notes.md`): vertical wall only (the question is wall depth); Y and W cells are the filaments under test, K and W strips are references; black foot to hold it; 129 mm; no repeats; no tall units.

## Question

How deep must the wall behind a calibration cell be? Does the face colour of Y and W change with depth 3 to 20 mm (the sparse infill and the far wall return light through the translucent face)? The card now uses 10 mm; 6 mm saves print time.

## Pre-registered predictions (committed before the print)

Shipped v1 optics, `{...v1ToV2(m), interior: cavity, blackModel: 'physical', black: NO_BLACK, deposit: 0}`, face at 90 degrees, adValue (seed 7), 3 walls of 0.42 mm, cell face 10 mm wide. Values in `predictions.json` (lin, hex, Lab per depth) and `predictions.txt`.

| Model                                                  | Y D3 / D6 / D10 / D20 (hex)           | W D3 / D6 / D10 / D20 (hex)           | dE00(6, 20) Y / W |
| ------------------------------------------------------ | ------------------------------------- | ------------------------------------- | ----------------- |
| empty planar cavity (no infill, depth does not matter) | #CFBF47 all                           | #E9ECEE all                           | 0.00 / 0.00       |
| planar 5 % infill                                      | #BEB747 / #C1B847 / #C4B947 / #CABB47 | #E7EBEE / #E8EBEE / #E9ECEE / #EAEDEE | 2.09 / 0.65       |
| enclosure box (10 mm wide, 5 % infill)                 | #CFBF47 / #C9BB47 / #C5B947 / #C2B847 | #E8EBEE / #E5E8EC / #E3E7EB / #E1E5EA | 1.42 / 0.97       |

The models disagree in sign (planar: brighter with depth; box: darker with depth), so the print chooses between them. L* range 3 to 20 mm: Y planar 73.0 to 75.1, Y box 76.7 to 73.6; W planar 92.8 to 93.5, W box 93.0 to 90.9.

## Decision rule (fixed now)

Use depth 6 if |c(6) - c(20)| < 0.75 dE00 (mean of 3 photos) for BOTH Y and W; otherwise keep 10. c(d) is the window colour of the cell of depth d after the card's normalisation (the cell against the K and W strips beside it, flat-fielded along the row). Not a score of any model: the predictions above only say which backing model the print favours (cavity: both pass; planar 5 %: Y fails, W passes; box: both fail).

## Secondary readout: edge bleed

For every cell read the window at several insets from the cell edge (square patches 2, 3, 4 mm wide centred in the cell, and strips of the cell 1, 2, 3 mm wide at 1.5, 2.5, 3.5 mm from the left and the right edge, K side and W side). Report colour against inset for each depth. No prediction; it informs the patch size of the card.

## Photo protocol

3 photos straight on, frontal (camera axis normal to the face, card filling the frame), diffuse light with no lamp at the mirror angle, white paper in frame, RAW/ProRAW if possible, Live Photo and filters off. Take each photo afresh (re-aim between them) so the mean of 3 averages the camera pose and exposure. Say which black is in slot 4.

## Result (Dec 13)

Depth 6 rejected: c(6) - c(20) is 2.0 (Y) and 1.8 (W) dE00, rule threshold 0.75; the card keeps depth 10. Photos hand-held and oblique with clipped and glared references, noise about 1 dE00. See `RESULTS.md`.
