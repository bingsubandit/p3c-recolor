# Top-down translucency wedge: results (Dec 3, photos IMG_2785-2787)

ΔE00 between the over-black and over-white half of each tile, mean ± sd over 3 photos (median patch per half, raw sRGB → Lab; overlays show the sample boxes).

| Filament | 0.2  | 0.4  | 0.6  | 0.8  | 1.2  | 1.6 mm | model at 0.2/0.4/0.6/1.0 |
| -------- | ---- | ---- | ---- | ---- | ---- | ------ | ------------------------ |
| Cyan     | 46±7 | 33±2 | 24±2 | 16±1 | 8±0  | 5±4*   | 40/25/16/12              |
| Magenta  | 36±3 | 23±2 | 16±1 | 12±1 | 7±0  | 4±0    | 62/46/35/22              |
| Yellow   | 47±5 | 37±3 | 29±3 | 24±3 | 16±3 | 11±3   | 54/34/25/13              |
| White    | 26±2 | 17±2 | 11±1 | 9±1  | 6±1  | 4±1    | 31/20/15/9               |
| Black    | 1    | 3    | 1    | 2    | 1    | 2      | 0.4 at 0.2               |

*photo 3's cyan 1.6 mm box clipped the tile edge (outlier).

Findings: the filaments really are translucent from above. Even at 1.6 mm the black/white backing is still visible for C, M, W (ΔE 4-5, above the 0-2 noise floor) and Y (ΔE 12); full hiding needs well over 1.6 mm (roughly 2.5+ mm, yellow 3+ mm, extrapolated). Black hides at 0.2 mm. The wall-fitted model is close for cyan and white, overestimates magenta's translucency (~2x) and underestimates yellow's at depth. Photo-to-photo spread is 0–3 ΔE for most tiles (up to 5–7 on the thinnest, highest-contrast tiles).

## Re-measure (tighter boxes, glare-resistant)

Boxes shrunk to the middle 36% of each tile and 19% of its depth (overlays *_ov2.png). Each box's value is the mean of the pixels between the 10th and 50th luminance percentile, which drops glare highlights (glare only adds light) and the darkest groove shadows. Script m2.py.

| Filament | 0.2  | 0.4  | 0.6  | 0.8  | 1.2  | 1.6 mm |
| -------- | ---- | ---- | ---- | ---- | ---- | ------ |
| Cyan     | 49±6 | 33±2 | 23±4 | 17±1 | 7±2  | 5±2    |
| Magenta  | 39±0 | 22±3 | 17±1 | 12±1 | 7±0  | 5±0    |
| Yellow   | 58±4 | 41±3 | 33±2 | 24±3 | 18±3 | 12±2   |
| White    | 31±2 | 17±3 | 11±1 | 9±1  | 6±1  | 4±0    |
| Black    | 0    | 2    | 1    | 1    | 1    | 1      |

The black row (identical halves) is the method's noise floor: 0-3 ΔE.
