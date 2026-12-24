# Lateral-leakage test print: legend (current coupon)

> **Erratum (2026-12-04, before any photo exists):** the file list said `preview.png` may show the old geometry; it now points to `print-A/preview.png`, the corrected preview (render script commits 067b37c and 2d85390). The top-level `preview.png` is unchanged and may still show the old geometry. No other text, prediction or threshold changed. No photo of this print is in the repo (checked with git log).

The earlier four-piece geometry (A1, A2, B, C with skin over K|W cores, 13 mm tall) is superseded: its legend is `legend-superseded.md`, its predictions `predictions-superseded.md/json`.

Files (Bambu Studio 2.9.2, P3C; generator `project/calibration/generators/lateral_coupon_make.py`, layout `lateral_coupon_layout.py`, print instructions `print-A/PRINT-INSTRUCTIONS.md`, preview `print-A/preview.png`, rendered from the current layout):

- `P3C lateral leakage coupon A.3mf` (also in `print-A/`): coupon A, one piece. **Slots: 1 C (Snapmaker CMYK PLA), 2 M, 3 Y, 4 Overture opaque K, 5 Bambu White.**
- `P3C lateral leakage coupon C (translucent black, slot 4 swapped).3mf`: optional piece C. **Swap SUNLU Transparent Mist Black into slot 4**; print separately, later.

Study: `project/research/lateral-leakage.md`. Pre-registered predictions and the pass/fail table: `predictions.md` / `predictions.json` (written before any photo).

## What it tests

Does light leaking sideways between neighbouring features change a narrow feature's colour enough that the 1D (laterally infinite) kernel is wrong, so that the box kernel is needed? Every feature is solid single filament (no skin, no core, no cavity), 8 mm deep, 6 mm vertical wall (z 1-7), flat top at z 7, on a 1 mm K base; the whole piece is 7 mm high.

1. W pins of 1.1, 3, 6 and 12 mm between C units (width dependence), a W pin of 3 mm between M units and between Y units (neighbour dependence). The 15 mm W block is the wide-white reference.
2. A K pin of 3 mm between C and M units: opaque black should read like the 15 mm K block (control).
3. Units are 6 mm solid blocks read at their centre. Windows: wall = z 2-6 on the front face, top = y 2.8-5.2 of the flat top; pins have a 0.5 mm inset from each edge (0.15 mm for the 1.1 mm pin); 12 mm pin also has a centre 3 mm window (control, predicted at the W block value).

## Layout of piece A (bed 256 x 256 mm, base 116.3 x 20 mm, x 69.85-186.15, y 8-28; features start y 14; 19 parts including the base)

| #   | Feature          | Slot         | x range (bed mm) | Width (mm) |
| --- | ---------------- | ------------ | ---------------- | ---------- |
| 1   | W block          | 5 (White)    | 70.45-85.45      | 15         |
| 2   | C unit 1         | 1 (Cyan)     | 85.45-91.45      | 6          |
| 3   | W pin 1.1 [C\|C] | 5 (White)    | 91.45-92.55      | 1.1        |
| 4   | C unit 2         | 1 (Cyan)     | 92.55-98.55      | 6          |
| 5   | W pin 3 [C\|C]   | 5 (White)    | 98.55-101.55     | 3          |
| 6   | C unit 3         | 1 (Cyan)     | 101.55-107.55    | 6          |
| 7   | W pin 6 [C\|C]   | 5 (White)    | 107.55-113.55    | 6          |
| 8   | C unit 4         | 1 (Cyan)     | 113.55-119.55    | 6          |
| 9   | W pin 12 [C\|C]  | 5 (White)    | 119.55-131.55    | 12         |
| 10  | C unit 5         | 1 (Cyan)     | 131.55-137.55    | 6          |
| 11  | K pin 3 [C\|M]   | 4 (opaque K) | 137.55-140.55    | 3          |
| 12  | M unit 1         | 2 (Magenta)  | 140.55-146.55    | 6          |
| 13  | W pin 3 [M\|M]   | 5 (White)    | 146.55-149.55    | 3          |
| 14  | M unit 2         | 2 (Magenta)  | 149.55-155.55    | 6          |
| 15  | Y unit 1         | 3 (Yellow)   | 155.55-161.55    | 6          |
| 16  | W pin 3 [Y\|Y]   | 5 (White)    | 161.55-164.55    | 3          |
| 17  | Y unit 2         | 3 (Yellow)   | 164.55-170.55    | 6          |
| 18  | K block          | 4 (opaque K) | 170.55-185.55    | 15         |

## Layout of optional piece C (base 91.2 x 20 mm, centred on the bed)

Translucent black pins (3 and 12 mm) between W units, beside C, between C and M, between M and Y; 15 mm TK block. Predictions for its 28 windows are in `predictions.md`.

| #   | Feature          | Slot            | x range (bed mm) | Width (mm) |
| --- | ---------------- | --------------- | ---------------- | ---------- |
| 1   | W block          | 5 (White)       | 83.00-98.00      | 15         |
| 2   | W unit 1         | 5 (White)       | 98.00-104.00     | 6          |
| 3   | TK pin 3 [W\|W]  | 4 (TK, swapped) | 104.00-107.00    | 3          |
| 4   | W unit 2         | 5 (White)       | 107.00-113.00    | 6          |
| 5   | TK pin 12 [W\|W] | 4 (TK, swapped) | 113.00-125.00    | 12         |
| 6   | W unit 3         | 5 (White)       | 125.00-131.00    | 6          |
| 7   | TK pin 3 [W\|C]  | 4 (TK, swapped) | 131.00-134.00    | 3          |
| 8   | C unit 1         | 1 (Cyan)        | 134.00-140.00    | 6          |
| 9   | TK pin 3 [C\|M]  | 4 (TK, swapped) | 140.00-143.00    | 3          |
| 10  | M unit 1         | 2 (Magenta)     | 143.00-149.00    | 6          |
| 11  | TK pin 3 [M\|Y]  | 4 (TK, swapped) | 149.00-152.00    | 3          |
| 12  | Y unit 1         | 3 (Yellow)      | 152.00-158.00    | 6          |
| 13  | TK block         | 4 (TK, swapped) | 158.00-173.00    | 15         |

## Photos

White paper under the piece and in frame, Live Photo and filters off, RAW/ProRAW if possible. One straight-on wall photo (camera level, perpendicular, piece fills the frame width) and one overhead shot (flat tops), same light, no strong left-right falloff. Say which black was in slot 4. Readings are normalised to the W block of the same photo (rule in `predictions.md`).
