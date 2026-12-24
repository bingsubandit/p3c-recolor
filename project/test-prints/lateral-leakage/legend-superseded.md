# SUPERSEDED legend (first geometry: pieces A1, A2, B, C with skin over K|W cores, 13 mm tall). Kept for the record; the current legend is legend.md.

Files (Bambu Studio 2.9.2, P3C; generator `project/calibration/generators/lateral_coupon_make.py`, layout `lateral_coupon_layout.py`, preview `preview.png`):

- `P3C lateral leakage coupon (A1 A2 B).3mf`: pieces A1, A2, B on one bed. **Slots: 1 C, 2 M, 3 Y, 4 Overture opaque K, 5 Bambu W.**
- `P3C lateral leakage coupon C (translucent black, slot 4 swapped).3mf`: optional piece C. **Swap SUNLU Transparent Mist Black into slot 4** (the printer has 5 heads); everything else as above. Print it later, separately.

Study: `project/research/lateral-leakage.md`. Pre-registered predictions: `predictions.md` / `predictions.json` (written before any photo).

## What it tests

1. **White pins read darker than a wide white block** depending on width and neighbour: W pins 1.1, 3, 6, 12 mm between C units (A1), 3 mm between M units and between Y units (A2); the 20 mm W block is the infinite-white reference. The red channel beside cyan is the headline number (pin/block red ratio).
2. **Black pins are fine at any width:** K 3 mm pins (A1 between C, A2 between M and Y, B) read like the 20 mm K block.
3. **Vertical coupling:** piece B: a 0.42 mm W skin (and a C skin) over a K core and over a W core, side by side as in v3 (z 1-5, K half left), next to the W and K blocks. Skin windows z 2-4.
4. **Piece C (optional):** translucent black TK pins of 3 and 12 mm between W units, a TK 3 mm pin beside C, between C and M, between M and Y, and a 20 mm TK block. The base and K halves are TK too (slot 4).

Every feature has the v3 outer profile (flush wall z 1-9, 45 degree roof z 9-13, flat top y 4-8; the whole print is 13 mm high, base 1 mm), 8 mm deep, pins and fronts flush. Pins and blocks are solid; units are 3-wall towers over K|W cores. Windows: low z 2-4, mid z 6-8, top = flat top y 4.8-7.2; unit wall x 2-8.5 of the unit, skin windows 0.5 mm from the unit edge and 1.0 mm from the K|W seam.

## Layout (bed 256 x 256 mm, origin front-left)

### Piece A1 (129.3 x 20.0 mm base, x 63.35-192.65, y 8-28; features start y 14)

| # | Feature | Slot | x range (bed mm) | Tests |
|---|---|---|---|---|
| 1 | W block | 5 | 63.95-83.95 | reference: 20 mm solid block, read at its centre 6 mm |
| 2 | C unit 1 | 1 | 83.95-94.45 | v3 probe unit: skin over K|W cores (K half left), wall, flat top |
| 3 | W pin 1.1 [C|C] | 5 | 94.45-95.55 | solid pin, v3 outer profile; window inset 0.5 mm (0.15 mm for 1.1 mm) |
| 4 | C unit 2 | 1 | 95.55-106.05 | v3 probe unit: skin over K|W cores (K half left), wall, flat top |
| 5 | W pin 3 [C|C] | 5 | 106.05-109.05 | solid pin, v3 outer profile; window inset 0.5 mm (0.15 mm for 1.1 mm) |
| 6 | C unit 3 | 1 | 109.05-119.55 | v3 probe unit: skin over K|W cores (K half left), wall, flat top |
| 7 | W pin 6 [C|C] | 5 | 119.55-125.55 | solid pin, v3 outer profile; window inset 0.5 mm (0.15 mm for 1.1 mm) |
| 8 | C unit 4 | 1 | 125.55-136.05 | v3 probe unit: skin over K|W cores (K half left), wall, flat top |
| 9 | W pin 12 [C|C] | 5 | 136.05-148.05 | solid pin, v3 outer profile; window inset 0.5 mm (0.15 mm for 1.1 mm) |
| 10 | C unit 5 | 1 | 148.05-158.55 | v3 probe unit: skin over K|W cores (K half left), wall, flat top |
| 11 | K pin 3 [C|C] | 4 (opaque K) | 158.55-161.55 | solid pin, v3 outer profile; window inset 0.5 mm (0.15 mm for 1.1 mm) |
| 12 | C unit 6 | 1 | 161.55-172.05 | v3 probe unit: skin over K|W cores (K half left), wall, flat top |
| 13 | K block | 4 (opaque K) | 172.05-192.05 | reference: 20 mm solid block, read at its centre 6 mm |

### Piece A2 (92.2 x 20.0 mm base, x 81.90-174.10, y 36-56; features start y 42)

| # | Feature | Slot | x range (bed mm) | Tests |
|---|---|---|---|---|
| 1 | W block | 5 | 82.50-102.50 | reference: 20 mm solid block, read at its centre 6 mm |
| 2 | M unit 1 | 2 | 102.50-113.00 | v3 probe unit: skin over K|W cores (K half left), wall, flat top |
| 3 | W pin 3 [M|M] | 5 | 113.00-116.00 | solid pin, v3 outer profile; window inset 0.5 mm (0.15 mm for 1.1 mm) |
| 4 | M unit 2 | 2 | 116.00-126.50 | v3 probe unit: skin over K|W cores (K half left), wall, flat top |
| 5 | K pin 3 [M|Y] | 4 (opaque K) | 126.50-129.50 | solid pin, v3 outer profile; window inset 0.5 mm (0.15 mm for 1.1 mm) |
| 6 | Y unit 1 | 3 | 129.50-140.00 | v3 probe unit: skin over K|W cores (K half left), wall, flat top |
| 7 | W pin 3 [Y|Y] | 5 | 140.00-143.00 | solid pin, v3 outer profile; window inset 0.5 mm (0.15 mm for 1.1 mm) |
| 8 | Y unit 2 | 3 | 143.00-153.50 | v3 probe unit: skin over K|W cores (K half left), wall, flat top |
| 9 | K block | 4 (opaque K) | 153.50-173.50 | reference: 20 mm solid block, read at its centre 6 mm |

### Piece B (65.2 x 20.0 mm base, x 95.40-160.60, y 64-84; features start y 70)

| # | Feature | Slot | x range (bed mm) | Tests |
|---|---|---|---|---|
| 1 | W block | 5 | 96.00-116.00 | reference: 20 mm solid block, read at its centre 6 mm |
| 2 | K pin 3 [W|W] | 4 (opaque K) | 116.00-119.00 | solid pin, v3 outer profile; window inset 0.5 mm (0.15 mm for 1.1 mm) |
| 3 | W unit 1 | 5 | 119.00-129.50 | v3 probe unit: skin over K|W cores (K half left), wall, flat top |
| 4 | C unit 1 | 1 | 129.50-140.00 | v3 probe unit: skin over K|W cores (K half left), wall, flat top |
| 5 | K block | 4 (opaque K) | 140.00-160.00 | reference: 20 mm solid block, read at its centre 6 mm |

### Piece C (128.2 x 20.0 mm base, x 63.90-192.10, y 8-28; features start y 14)

| # | Feature | Slot | x range (bed mm) | Tests |
|---|---|---|---|---|
| 1 | W block | 5 | 64.50-84.50 | reference: 20 mm solid block, read at its centre 6 mm |
| 2 | W unit 1 | 5 | 84.50-95.00 | v3 probe unit: skin over K|W cores (K half left), wall, flat top |
| 3 | TK pin 3 [W|W] | 4 (TK) | 95.00-98.00 | solid pin, v3 outer profile; window inset 0.5 mm (0.15 mm for 1.1 mm) |
| 4 | W unit 2 | 5 | 98.00-108.50 | v3 probe unit: skin over K|W cores (K half left), wall, flat top |
| 5 | TK pin 12 [W|W] | 4 (TK) | 108.50-120.50 | solid pin, v3 outer profile; window inset 0.5 mm (0.15 mm for 1.1 mm) |
| 6 | W unit 3 | 5 | 120.50-131.00 | v3 probe unit: skin over K|W cores (K half left), wall, flat top |
| 7 | TK pin 3 [W|C] | 4 (TK) | 131.00-134.00 | solid pin, v3 outer profile; window inset 0.5 mm (0.15 mm for 1.1 mm) |
| 8 | C unit 1 | 1 | 134.00-144.50 | v3 probe unit: skin over K|W cores (K half left), wall, flat top |
| 9 | TK pin 3 [C|M] | 4 (TK) | 144.50-147.50 | solid pin, v3 outer profile; window inset 0.5 mm (0.15 mm for 1.1 mm) |
| 10 | M unit 1 | 2 | 147.50-158.00 | v3 probe unit: skin over K|W cores (K half left), wall, flat top |
| 11 | TK pin 3 [M|Y] | 4 (TK) | 158.00-161.00 | solid pin, v3 outer profile; window inset 0.5 mm (0.15 mm for 1.1 mm) |
| 12 | Y unit 1 | 3 | 161.00-171.50 | v3 probe unit: skin over K|W cores (K half left), wall, flat top |
| 13 | TK block | 4 (TK) | 171.50-191.50 | reference: 20 mm solid block, read at its centre 6 mm |

Piece sizes (base): A1 129.3 x 20, A2 92.2 x 20, B 65.2 x 20, C 128.2 x 20 mm (all at most 130). Pieces at y 8, 36, 64 (file 1). Prime tower at x 98, y 120. Spec change from the brief: A needed two pieces (A1 + A2) because C, M and Y series do not fit 130 mm; a 3 mm K divider separates the M and Y units in A2 and a K 3 mm pin separates the W block from the W unit in B (so the two whites can be told apart); piece C also carries the C|M|Y trio with TK 3 mm pins so that slots 1-3 are used (no unused filament entries). Height is the v3 profile (13 mm from the bed, 12 above the base) rather than 10 mm, to match the study's geometry exactly.

## Photos

- Each piece on its own, white paper under it and in frame, Live Photo and filters off, RAW/ProRAW if possible.
- **Straight-on wall photo** (camera level with the wall, perpendicular, the piece filling the frame width), then an **overhead shot** (flat tops and base), both with white paper in frame.
- Same lighting and exposure for all pieces if you can; the pin/W-block ratio cancels exposure but not gradients, so keep the light even.
- Say which black was in slot 4.

## Print notes

Estimated (not sliced: no Bambu Studio here): file 1 about 34 g of filament (K 17 g, W 12 g, C 3 g, M 0.9 g, Y 0.9 g) plus prime tower, roughly 2-3 h; file 2 about 15 g plus tower, roughly 1.5-2 h. Slice and check in Bambu Studio before printing (`tools/check_3mf.py` prints OK, no warnings, on both files).
