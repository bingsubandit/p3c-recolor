# P3C top-down translucency wedge

**Purpose:** measure how see-through each filament is when viewed from above. Every flat-top idea (painting tops with a different recipe, stacking layers HueForge-style) depends on this, and so far translucency has only been fitted from wall photos.

**Layout** (one object, about 70 × 72 mm and 2.8 mm tall, 0.2 mm layers, no mixed filaments):

- 5 rows, back to front: **Cyan, Magenta, Yellow, Black, White**. Each row sits on a 1.2 mm base that is **black on the front half and white on the back half**.
- Each row has 7 tiles, 10 mm wide. Thickness rises left to right: **bare base, 0.2, 0.4, 0.6, 0.8, 1.2, 1.6 mm** of that filament (1, 2, 3, 4, 6, 8 layers).
- The bare tile at the left of each row is the black/white reference for that row.

**What it tells us:** for each tile, how different the front (over black) and back (over white) halves look. The thickness where the two halves match is the filament's hiding thickness.

## Pre-registered model predictions

ΔE00 between the over-black and over-white halves, from the current fitted optics (written before printing):

| Filament | 0.2 mm | 0.4 mm | 0.6 mm | 1.0 mm |
| -------- | ------ | ------ | ------ | ------ |
| Cyan     | 40     | 25     | 16     | 12     |
| Magenta  | 62     | 46     | 35     | 22     |
| Yellow   | 54     | 34     | 25     | 13     |
| Black    | 0.4    | –      | –      | –      |
| White    | 31     | 20     | 15     | 9      |

So the model expects you can still clearly tell black from white under 1 mm of cyan, magenta, yellow or white, and not at all under 0.2 mm of black. If the real halves match by about 0.4 mm, the filaments are much more opaque than the model thinks, and the flat-top ideas lose most of their power.

## Settings

- Top and bottom shells are set to 20 layers, so the whole print is solid shell. Leave this as set: with normal shells Bambu prints the inner infill of touching parts with one filament for everything, alternating black and white by layer.
- Turn off ironing. If Bambu Studio offers it, leave the top surface pattern at its default.
- Layer height 0.2 mm, as set in the file.

## Photo

- Straight down from above, under even diffuse white light (no direct lamp glare). Live Photo and filters off.
- Whole plate in frame, lying on plain white paper. The 1.2 mm white base is slightly see-through, so what's under it matters.
- If you can, also take one backlit photo: hold it up to a window or a phone screen.
