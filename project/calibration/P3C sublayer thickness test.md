# P3C sub-layer thickness test

**Purpose:** find how thin Bambu's mixed-filament sub-layers can get before the minority color stops showing. In sub-layer mode each layer is split by the mix ratio, so a 10% component prints a sub-layer that is 10% of the layer height.

One object (Bambu only allows different layer heights within a single object when the prime tower is on): two square columns, 10 mm wide and about 25 mm tall. **Left: C10+W90. Right: K10+W90.**

Each column has a black base, then six colored bands separated by thin black stripes (0.6 mm). Count bands from the bottom:

| Band       | Layer height | 10% sub-layer                  |
| ---------- | ------------ | ------------------------------ |
| 1 (bottom) | 0.08 mm      | 0.008 mm                       |
| 2          | 0.12 mm      | 0.012 mm                       |
| 3          | 0.16 mm      | 0.016 mm                       |
| 4          | 0.20 mm      | 0.020 mm (your normal setting) |
| 5          | 0.24 mm      | 0.024 mm                       |
| 6 (top)    | 0.28 mm      | 0.028 mm                       |

Slots: 6 = Cyan 10% + White 90%, 7 = Black 10% + White 90% (sub-layer mode on). 3 walls, 15% infill.

## What to look for

Compare each band with band 4. A band that is paler (the 10% sub-layer missing), streaky or blotchy marks where sub-layers get too thin.

## Photo

Straight on at the front faces, Live Photo and filters off, even white light, both columns in frame.
