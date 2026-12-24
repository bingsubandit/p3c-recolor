# P3C translucent black test (with wedge)

This plate is the 25-nub translucent black plate plus a TK top-down thickness wedge, as a second object on the same plate (same 0.20 mm layer height, so the prime tower is happy).

**Load TK (translucent black) in slot 4.** Slots: 1 C, 2 M, 3 Y, 4 TK, 5 W. There is no opaque black on this plate.

## Purpose: a blind test

TK's optics are learned ONLY from its solo nub (#1, K 100%) and the wedge. Then every TK mix on the plate (K+W, C/M/Y + TK, Navy, Forest) is predicted from that model and scored against the photo. Do not tune on the mixes.

## The wedge

One row, 70 x 12 mm, left of centre at the front of the bed (X 120-190, Y 40-52). 1.2 mm base: the back half (far from you) is solid White (slot 5), the front half (near you) is solid Cyan (slot 1). On top, 7 tiles each 10 mm wide, left to right: bare, then TK slabs of 0.2, 0.4, 0.6, 0.8, 1.2, 1.6 mm. Each slab spans both the white and cyan halves, so every thickness is seen over both backgrounds. Everything is solid via shell metadata (20 top/bottom layers on the object and each part).

## Photos

1. ONE straight-on front shot of the nubs, with a sheet of white paper in frame next to the plate.
2. ONE straight-down shot of the wedge lying on white paper.

Live Photo and filters off, even light, no sun glare.

---

# Nub plate (unchanged)

Load the TRANSLUCENT black in slot 4 (instead of the opaque black); slots 1 C, 2 M, 3 Y, 5 W as usual. Use your 0.20mm CMYK process with 3 walls, sublayer mixing on, flush into infill off. The base, backdrop and the small left-end posts print in slot 4 too.

25 round nubs (12 mm cylinders, 10 mm wall, 45 degree cone) in 2 rows: row 1 is the back, raised row. Each row ends with a White reference on the right; there is no black reference (the black is what we are measuring), so put a sheet of white paper in the photo, in the same light, next to the plate.

Photo: ONE shot straight on from the front, about 10-20 degrees above, both rows fully visible, Live Photo and filters off, even light, no sun glare. If you can, a second shot from about 45 degrees above (for the cone tops).

What it tests: translucent black alone and with white (its optics), C/M/Y each darkened with 5/10/20/35% black (where opaque black overpowered), and the Navy and Forest mixes that printed grey with opaque black. The "Predicted hex" column is what OPAQUE black was predicted to give, for comparison.

| #   | Row, col | Recipe               | Filament slot  | Predicted hex |
| --- | -------- | -------------------- | -------------- | ------------- |
| 1   | 1, 1     | K 100%               | 4              | #252B30       |
| 2   | 1, 2     | K 5% · W 95%         | 6 (mix K+W)    | #7777A3       |
| 3   | 1, 3     | K 10% · W 90%        | 7 (mix K+W)    | #64728B       |
| 4   | 1, 4     | K 20% · W 80%        | 8 (mix K+W)    | #586378       |
| 5   | 1, 5     | K 35% · W 65%        | 9 (mix K+W)    | #4C5E65       |
| 6   | 1, 6     | K 50% · W 50%        | 10 (mix K+W)   | #3C4558       |
| 7   | 1, 7     | C 85% · M 10% · K 5% | 11 (mix C+M+K) | #2E4163       |
| 8   | 1, 8     | C 55% · Y 40% · K 5% | 12 (mix C+Y+K) | #41494B       |
| 9   | 1, 9     | C 100%               | 1              | #3E92DF       |
| 10  | 1, 10    | M 100%               | 2              | #B64B86       |
| 11  | 1, 11    | Y 100%               | 3              | #E8D14C       |
| 12  | 1, 12    | C 95% · K 5%         | 13 (mix C+K)   | #2D4769       |
| 13  | 1, 13    | W 100%               | 5              | #ECE8ED       |
| 14  | 2, 1     | C 90% · K 10%        | 14 (mix C+K)   | #2D3C59       |
| 15  | 2, 2     | C 80% · K 20%        | 15 (mix C+K)   | #26353C       |
| 16  | 2, 3     | C 65% · K 35%        | 16 (mix C+K)   | #252B30       |
| 17  | 2, 4     | M 95% · K 5%         | 17 (mix M+K)   | #3D4052       |
| 18  | 2, 5     | M 90% · K 10%        | 18 (mix M+K)   | #343C46       |
| 19  | 2, 6     | M 80% · K 20%        | 19 (mix M+K)   | #2A313A       |
| 20  | 2, 7     | M 65% · K 35%        | 20 (mix M+K)   | #252B30       |
| 21  | 2, 8     | Y 95% · K 5%         | 21 (mix Y+K)   | #565A49       |
| 22  | 2, 9     | Y 90% · K 10%        | 22 (mix Y+K)   | #444944       |
| 23  | 2, 10    | Y 80% · K 20%        | 23 (mix Y+K)   | #3A3C3E       |
| 24  | 2, 11    | Y 65% · K 35%        | 24 (mix Y+K)   | #252B30       |
| 25  | 2, 12    | W 100%               | 5              | #ECE8ED       |

Plate: 193 x 35 mm, 25 nubs.
