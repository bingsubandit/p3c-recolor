# Lateral-leakage test print: legend

Files (Bambu Studio 2.9.2, P3C; generator `project/calibration/generators/lateral_coupon_make.py`, layout `lateral_coupon_layout.py`, preview `preview.png`):
- `P3C lateral leakage coupon A.3mf`: one piece, A. **Slots: 1 C, 2 M, 3 Y, 4 Overture opaque K, 5 Bambu W.**
- `P3C lateral leakage coupon C (translucent black, slot 4 swapped).3mf`: optional piece C. **Swap SUNLU Transparent Mist Black into slot 4** (the printer has 5 heads); everything else as above. Print it later, separately.

Study: `project/research/lateral-leakage.md`. Pre-registered predictions: `predictions.md` / `predictions.json` (written before any photo; the first set is `predictions-superseded.md/json`).

## What it tests (side-to-side bleed only)

Every unit, pin and block is **one solid filament all the way through**: no skin over cores, no multicolour cores, no cavity. Per-part infill is 100%, and the project settings never flush purge into infill, objects or support (`flush_into_infill = flush_into_objects = flush_into_support = 0`), so the interiors are clean. Plain boxes: 6 mm vertical wall (z 1-7 above the 1 mm K base), flat top at z 7, 8 mm deep, units 6 mm wide, blocks 15 mm.

1. **White pins read darker than a wide white block** depending on width and neighbour: W pins 1.1, 3, 6, 12 mm between C units, 3 mm between M units and between Y units; the 15 mm W block is the reference. The red channel beside cyan is the headline number (pin/block red ratio).
2. **Black pins are fine at any width:** the K 3 mm pin between C and M reads like the 15 mm K block.
3. **Piece C (optional):** translucent black TK pins of 3 and 12 mm between W units, a TK 3 mm pin beside C, between C and M, between M and Y, and a 15 mm TK block. The base is TK too (slot 4).

Shrinking was checked with the 3D model first: the W block centre window at 15 mm reads the same as at 45 mm (0.8447 vs 0.8442, within MC noise), and 6 mm C units give the same pin ratios as 10.5 mm units (1.1 mm 0.5705 vs 0.5695, 3 mm 0.8190 vs 0.8195, 6 mm 0.9121 vs 0.9115, 12 mm 0.9583 vs 0.9587). Windows: wall z 2-6, top = flat top (y 2.8-5.2); pin windows inset 0.5 mm from each edge (0.15 mm for 1.1 mm); blocks and units read at the centre 6 mm.

Piece B (vertical skin-over-core coupling) was dropped before printing, and the v3 unit internals (skin over K|W cores, 3-wall cavity) were replaced by solid single-filament units; no photo existed at either change.

## Layout (bed 256 x 256 mm, origin front-left)

### Piece A (116.3 x 20.0 mm base, x 69.85-186.15, y 8-28; features start y 14)

| # | Feature | Slot | x range (bed mm) | Role |
|---|---|---|---|---|
| 1 | W block | 5 | 70.45-85.45 | reference block, read at its centre 6 mm |
| 2 | C unit 1 | 1 | 85.45-91.45 | solid neighbour |
| 3 | W pin 1.1 [C|C] | 5 | 91.45-92.55 | solid pin |
| 4 | C unit 2 | 1 | 92.55-98.55 | solid neighbour |
| 5 | W pin 3 [C|C] | 5 | 98.55-101.55 | solid pin |
| 6 | C unit 3 | 1 | 101.55-107.55 | solid neighbour |
| 7 | W pin 6 [C|C] | 5 | 107.55-113.55 | solid pin |
| 8 | C unit 4 | 1 | 113.55-119.55 | solid neighbour |
| 9 | W pin 12 [C|C] | 5 | 119.55-131.55 | solid pin |
| 10 | C unit 5 | 1 | 131.55-137.55 | solid neighbour |
| 11 | K pin 3 [C|M] | 4 | 137.55-140.55 | solid pin |
| 12 | M unit 1 | 2 | 140.55-146.55 | solid neighbour |
| 13 | W pin 3 [M|M] | 5 | 146.55-149.55 | solid pin |
| 14 | M unit 2 | 2 | 149.55-155.55 | solid neighbour |
| 15 | Y unit 1 | 3 | 155.55-161.55 | solid neighbour |
| 16 | W pin 3 [Y|Y] | 5 | 161.55-164.55 | solid pin |
| 17 | Y unit 2 | 3 | 164.55-170.55 | solid neighbour |
| 18 | K block | 4 | 170.55-185.55 | reference block, read at its centre 6 mm |

### Piece C (91.2 x 20.0 mm base, x 82.40-173.60, y 8-28; features start y 14)

| # | Feature | Slot | x range (bed mm) | Role |
|---|---|---|---|---|
| 1 | W block | 5 | 83.00-98.00 | reference block, read at its centre 6 mm |
| 2 | W unit 1 | 5 | 98.00-104.00 | solid neighbour |
| 3 | TK pin 3 [W|W] | 4 (TK) | 104.00-107.00 | solid pin |
| 4 | W unit 2 | 5 | 107.00-113.00 | solid neighbour |
| 5 | TK pin 12 [W|W] | 4 (TK) | 113.00-125.00 | solid pin |
| 6 | W unit 3 | 5 | 125.00-131.00 | solid neighbour |
| 7 | TK pin 3 [W|C] | 4 (TK) | 131.00-134.00 | solid pin |
| 8 | C unit 1 | 1 | 134.00-140.00 | solid neighbour |
| 9 | TK pin 3 [C|M] | 4 (TK) | 140.00-143.00 | solid pin |
| 10 | M unit 1 | 2 | 143.00-149.00 | solid neighbour |
| 11 | TK pin 3 [M|Y] | 4 (TK) | 149.00-152.00 | solid pin |
| 12 | Y unit 1 | 3 | 152.00-158.00 | solid neighbour |
| 13 | TK block | 4 (TK) | 158.00-173.00 | reference block, read at its centre 6 mm |

## Photos

- Each piece on its own, white paper under it and in frame, Live Photo and filters off, RAW/ProRAW if possible.
- **Straight-on wall photo** (camera level with the wall, perpendicular, the piece filling the frame width), then an **overhead shot** (flat tops and base), both with white paper in frame.
- Same lighting and exposure for all pieces if you can; the pin/W-block ratio cancels exposure but not gradients, so keep the light even.
- Say which black was in slot 4.

## Print notes

Estimated (not sliced: no Bambu Studio here), from solid volumes at 1.24 g/cm3: file 1 about 10 g of filament (K 4, W 2.6, C 1.7, M 0.8, Y 0.8) plus the prime tower, roughly 1 h; file 2 about 8 g plus tower, roughly 50 min. Slice and check in Bambu Studio before printing (`tools/check_3mf.py` prints OK, no warnings, on both files).
