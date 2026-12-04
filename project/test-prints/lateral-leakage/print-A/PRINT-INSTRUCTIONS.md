# Lateral-bleed coupon A: print instructions

File: `P3C lateral leakage coupon A.3mf` (one piece, base 116.3 x 20 mm, 7 mm high, one object of 19 solid single-filament parts; prime tower on).

## Filaments (P3C, Bambu Studio 2.9.2)
Slot 1 Cyan (Snapmaker CMYK PLA), 2 Magenta, 3 Yellow, **4 Overture OPAQUE black (not SUNLU Transparent Mist Black)**, 5 Bambu White.

## Settings (already in the 3MF, check after opening)
0.20 mm layers, 3 walls arachne, 100% per-part infill (solid parts), top 5 / bottom 3 shell layers, flush into infill off, prime volume Saving. Slice and look at the preview before printing (the slice was NOT verified here: no Bambu Studio on the dev box). Estimated 1.5-2 h.

## Layout (left to right, features start 6 mm behind the front edge, each 8 mm deep, 6 mm wall z 1-7, flat top)
W block 15 | C unit 6 | W pin 1.1 | C unit | W pin 3 | C unit | W pin 6 | C unit | W pin 12 | C unit | K pin 3 | M unit | W pin 3 | M unit | Y unit | W pin 3 | Y unit | K block 15 (units 6 mm). Blocks are the white and black references.

## Photos (calibration photo protocol)
Live Photo and filters off, RAW/ProRAW if possible, white paper under and in frame. One straight-on wall photo (camera level, piece fills the frame width), one overhead shot (flat tops). Same light for both; even light, no strong left-right falloff. Write down which black was in slot 4.

## Predictions
`project/test-prints/lateral-leakage/predictions.md` / `.json`. WARNING: these were computed for the earlier geometry (pieces A1/A2/B/C, 13 mm tall, 20 mm blocks, 10.5 mm units over K|W cores). They do not cover this 7 mm solid coupon (windows list for it: `scripts/windows.json`, ids `A|...`, 68 windows). Regenerate with `scripts/predict_3d.py` and commit BEFORE any photo is looked at.
