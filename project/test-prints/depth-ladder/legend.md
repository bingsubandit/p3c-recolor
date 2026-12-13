# Depth ladder (1 h test print, Dec 13 2026)

File: `P3C depth ladder.3mf` (Bambu Studio 2.9.2, P3C, slots: 1 C, 2 M, 3 Y, 4 K Overture opaque black, 5 Bambu white; C and M are listed but unused). One piece, 127 x 40 mm on a 1.5 mm black foot, one row 119 mm long, faces 10 mm tall. Rebuild: `cd app && SIM_OUT=<dir> npx vitest run -c sims/vitest.sims.config.ts sims/depth_ladder_make.sim.ts`. Predictions: `sims/depth_ladder_pred.sim.ts` -> `predictions.json`/`.txt`.

Headless slice (CLI): exit 0, 58 layers, estimated 58 m, 20.1 g (Y 2.9, K 12.2, W 5.0), 103 tool changes. `tools/check_3mf.py`: OK (two unused-slot warnings, C and M).

Process: default "0.20mm CMYK" (0.2 mm layers, 3 walls arachne, 5 % infill, top 5, bottom 3), flush into infill, objects and support off. Nothing set per part: every cell has the process walls and the default sparse infill behind its face, as on the calibration card.

## Layout (left to right, mm from the left edge; face plane y = front)

K 3 | Y3 10 | W 6 | W3 10 | K 3 | Y6 10 | W 6 | W6 10 | K 3 | Y10 10 | W 6 | W10 10 | K 3 | Y20 10 | W 6 | W20 10 | K 3

(K strips are black, W strips white, as the slim card: K 3 mm, W 6 mm; every strip 10 mm deep like the card's. Cells: yellow `Y<d>` and white `W<d>`, d = depth behind the face in mm: 3, 6, 10, 20.) All faces are in one plane; deeper cells reach further back. Exact positions: `layout.json`. 127 mm foot width is under the 130 mm limit; the tallest unit is the same height as the rest (face 10 mm), so no shadows.

Checklist (`docs/bambu-studio-notes.md`): vertical wall only (the question is wall depth); Y and W are the filaments under test, K and W strips are references in every cell's neighbourhood; black foot to hold it; 127 mm; K and W references beside every cell; no repeats.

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
