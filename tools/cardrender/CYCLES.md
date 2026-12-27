# Blender Cycles accuracy check: criteria

Written Dec 27, before the first Cycles render. Reference: Mitsuba 3.10 volpath without a depth limit (rr_depth so
high that no roulette runs). Blender 5.3.1 (`bpy`), unbiased volumes.

**Pass, for every quantity:** the 95 % interval of the relative difference Cycles / Mitsuba - 1 lies within +-0.3 %,
each renderer's standard error is at most 0.1 %, from at least 16 independent seeds.

| order | test                                                                                                                                                                                                                                                            | quantities                                                            |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| 1     | slabs, smooth surface: 6 mm white (its three channels) with the bounce cap at 256, 512, 1024 and 4000; then the six slabs of `check_slabs.py` at the cap that passes                                                                                            | radiance per slab                                                     |
| 2     | white and black touching in one block: A = one glass shell (1.459) without volume and one volume-only solid per filament inset 1 um (also 0.5 and 2 um); B = one mesh, coefficients a step on position; coincident faces as a negative control that should fail | white and black away from the seam, white and black within 1 mm of it |
| 3     | each filament, smooth and rough (alpha 0.2), under a small lamp and a window                                                                                                                                                                                    | radiance per case                                                     |
| 4     | the same crop on her PC: CPU against AMD GPU, hardware ray tracing on and off                                                                                                                                                                                   | radiance per region                                                   |
| 5     | settings frozen, then one scoring on a layout and lights not used before; time to 0.1 % against Mitsuba                                                                                                                                                         | per region                                                            |

Settings: unit 1 mm; "Volume Coefficients" node; clamps 0; filter glossy 0; light threshold 0; no adaptive sampling,
denoiser, guiding, fast GI, shadow caustics or light tree; 32-bit linear EXR; no subsurface node. Caps above 1024 by
raising the limit in our own copy of Blender's `properties.py`, checked by reading the value back and by the result
moving. Rough surfaces use the distribution the Mitsuba renderer uses (Beckmann, `render.py`), alpha = Blender
roughness squared.

Decision: 1 to 3 and 4 pass: her GPU. Only 4 fails: Cycles or Mitsuba on her processor, the faster one. 1 to 3 fail:
Mitsuba. Every Cycles result is reported, the bad ones too.

Changed after the first renders (the setup, not the criterion): the test slabs are 60 mm across, not 2 m. At 2 m
Mitsuba's white came out 0.5 to 1.0 % low (single precision; at 60 mm it agrees with `cardtrace.c` and Cycles). The
low-albedo slabs take more samples so that the standard error can reach 0.1 %.
