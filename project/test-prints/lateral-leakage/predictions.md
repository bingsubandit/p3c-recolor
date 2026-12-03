# Lateral-leakage test print: pre-registered predictions

- **Commit:** `the commit that adds this file` (predictions and coupon files are in the commit that adds this file; the model/scripts state they were computed from is this commit's parent tree plus the files listed here).
- **Date:** 2026-12-03. **Written before any photo of this print exists (this version replaces predictions-superseded.md/json, made for the first geometry: v3 units with skin over K|W cores and a cavity, two pieces A1 A2 plus B, 10.5 mm units, 20 mm blocks; the geometry was changed to solid single-filament units, one smaller piece, 6 mm units, 15 mm blocks, 6 mm wall, with no photo existing). Nothing here may be edited after the first photo is seen.**
- 1D: app model as in data/measurements/calv3_predict.ts (shipped app/src/assets/model_cone.json, reflectSlope), data/measurements/lateral_coupon_predict_1d.ts; 100000 photons, 1D MC noise max dE00 2.13
- 3D: project/research/lateral-leakage-scripts/mc3d.py via scripts/predict_3d.py; same optics, 19.47 deg camera cone, Ri 0.6, paper 0.9; N=300000 photons per window and channel, 2 seeds averaged
- Values: linear RGB, white-normalised as the app (W reference 0.85), sRGB hex; ratio_to_W_block = window / the 20 mm W block centre window of the same piece and height (cancels lighting and exposure). TK in piece C = SUNLU translucent black optics of the lateral-leakage study.
- 1D predicts ratio 1.000 for every W pin by construction (neighbours are invisible to it). Heights: wall = z 2-6 (6 mm vertical wall, 8 mm deep), top = flat top at z 7. Pin windows: inset 0.5 mm from each pin edge (0.15 mm for the 1.1 mm pin); pins >= 6 mm and blocks also have a centre window.

## Pass criteria

- CONFIRMED if, for the W pins of 1.1 and 3 mm beside C, the measured pin/W-block red ratio is closer to the 3D prediction than to the 1D prediction (i.e. below the midpoint) AND the 1.1 mm ratio is below 0.85.
- REFUTED if the 1.1 mm pin red ratio is above 0.95.
- Anything else (between 0.85 and 0.95, or the 3 mm pin closer to 1D): inconclusive, report as measured.

Primary window: W pin, inset window, wall (z 2-6); red channel; ratio = pin / W block of the same piece and height.

| W pin beside C | 1D red ratio | 3D red ratio | midpoint |
|---|---|---|---|
| 1.1 mm | 1.000 | 0.570 | 0.785 |
| 3 mm | 1.000 | 0.819 | 0.909 |
| 6 mm | 1.000 | 0.913 | 0.957 |
| 12 mm | 1.000 | 0.959 | 0.980 |

Claims also tested (no pass/fail threshold, scored as measured): W pins of 3 mm beside M and Y read less dark than beside C; 6 and 12 mm pins approach 1.0; K pins (opaque) read like the K block; M and Y units are solid single-filament blocks.

## Piece A

Each cell: 1D hex (ratio r g b) | 3D hex (ratio r g b). Linear RGB in predictions.json.

| Feature | Window | Height | x (mm) | 1D | 3D |
|---|---|---|---|---|---|
| W block | centre6 | wall | 4.5-10.5 | #EDF0ED (1.000 1.000 1.000) | #EDEEEF (1.000 1.000 1.000) |
| W block | centre6 | top | 4.5-10.5 | #E8EBEC (1.000 1.000 1.000) | #EEEFEF (1.000 1.000 1.000) |
| C unit 1 | centre6 | wall | 15.0-21.0 | #3B82D0 (0.051 0.258 0.740) | #408BD2 (0.060 0.299 0.747) |
| C unit 1 | centre6 | top | 15.0-21.0 | #3B81C1 (0.054 0.264 0.631) | #3F88D3 (0.059 0.285 0.753) |
| W pin 1.1 [C|C] | inset | wall | 21.15-21.95 | #EDF0ED (1.000 1.000 1.000) | #B8D3ED (0.570 0.758 0.982) |
| W pin 1.1 [C|C] | inset | top | 21.15-21.95 | #E8EBEC (1.000 1.000 1.000) | #B8D2ED (0.563 0.749 0.986) |
| C unit 2 | centre6 | wall | 22.1-28.1 | #3B82D0 (0.051 0.258 0.740) | #408BD2 (0.060 0.299 0.748) |
| C unit 2 | centre6 | top | 22.1-28.1 | #3B81C1 (0.054 0.264 0.631) | #3F88D3 (0.059 0.285 0.755) |
| W pin 3 [C|C] | inset | wall | 28.6-30.6 | #EDF0ED (1.000 1.000 1.000) | #D9E5EF (0.819 0.910 1.002) |
| W pin 3 [C|C] | inset | top | 28.6-30.6 | #E8EBEC (1.000 1.000 1.000) | #D8E4EF (0.806 0.901 1.005) |
| C unit 3 | centre6 | wall | 31.1-37.1 | #3B82D0 (0.051 0.258 0.740) | #408BD2 (0.061 0.302 0.746) |
| C unit 3 | centre6 | top | 31.1-37.1 | #3B81C1 (0.054 0.264 0.631) | #4088D2 (0.060 0.288 0.752) |
| W pin 6 [C|C] | inset | wall | 37.6-42.6 | #EDF0ED (1.000 1.000 1.000) | #E3EAEF (0.913 0.957 1.001) |
| W pin 6 [C|C] | inset | top | 37.6-42.6 | #E8EBEC (1.000 1.000 1.000) | #E3EAEF (0.904 0.952 1.003) |
| W pin 6 [C|C] | centre3 | wall | 38.6-41.6 | #EDF0ED (1.000 1.000 1.000) | #E7ECEF (0.950 0.977 1.001) |
| W pin 6 [C|C] | centre3 | top | 38.6-41.6 | #E8EBEC (1.000 1.000 1.000) | #E7ECEF (0.942 0.973 1.002) |
| C unit 4 | centre6 | wall | 43.1-49.1 | #3B82D0 (0.051 0.258 0.740) | #418BD2 (0.062 0.303 0.745) |
| C unit 4 | centre6 | top | 43.1-49.1 | #3B81C1 (0.054 0.264 0.631) | #4089D2 (0.060 0.289 0.752) |
| W pin 12 [C|C] | inset | wall | 49.6-60.6 | #EDF0ED (1.000 1.000 1.000) | #E8ECEF (0.959 0.980 1.000) |
| W pin 12 [C|C] | inset | top | 49.6-60.6 | #E8EBEC (1.000 1.000 1.000) | #E9ECEF (0.955 0.977 1.001) |
| W pin 12 [C|C] | centre3 | wall | 53.6-56.6 | #EDF0ED (1.000 1.000 1.000) | #ECEEEF (0.995 0.997 0.999) |
| W pin 12 [C|C] | centre3 | top | 53.6-56.6 | #E8EBEC (1.000 1.000 1.000) | #EDEEEF (0.994 0.997 1.000) |
| C unit 5 | centre6 | wall | 61.1-67.1 | #3B82D0 (0.051 0.258 0.740) | #3E84C4 (0.057 0.271 0.640) |
| C unit 5 | centre6 | top | 61.1-67.1 | #3B81C1 (0.054 0.264 0.631) | #3D82C4 (0.055 0.258 0.638) |
| K pin 3 [C|M] | inset | wall | 67.6-69.6 | #282A2C (0.025 0.026 0.029) | #28292C (0.025 0.026 0.029) |
| K pin 3 [C|M] | inset | top | 67.6-69.6 | #25282A (0.023 0.025 0.027) | #28292C (0.025 0.026 0.029) |
| M unit 1 | centre6 | wall | 70.1-76.1 | #A84778 (0.461 0.072 0.222) | #A6477B (0.451 0.074 0.229) |
| M unit 1 | centre6 | top | 70.1-76.1 | #9F467A (0.432 0.074 0.231) | #A44779 (0.435 0.073 0.223) |
| W pin 3 [M|M] | inset | wall | 76.6-78.6 | #EDF0ED (1.000 1.000 1.000) | #E5DFE9 (0.931 0.863 0.945) |
| W pin 3 [M|M] | inset | top | 76.6-78.6 | #E8EBEC (1.000 1.000 1.000) | #E5DFE9 (0.924 0.856 0.944) |
| M unit 2 | centre6 | wall | 79.1-85.1 | #A84778 (0.461 0.072 0.222) | #B54A7B (0.548 0.079 0.230) |
| M unit 2 | centre6 | top | 79.1-85.1 | #9F467A (0.432 0.074 0.231) | #B44979 (0.535 0.078 0.224) |
| Y unit 1 | centre6 | wall | 85.1-91.1 | #EDBE47 (0.996 0.593 0.075) | #D5B948 (0.785 0.569 0.074) |
| Y unit 1 | centre6 | top | 85.1-91.1 | #BBB645 (0.619 0.563 0.070) | #D6B848 (0.792 0.558 0.075) |
| W pin 3 [Y|Y] | inset | wall | 91.6-93.6 | #EDF0ED (1.000 1.000 1.000) | #ECEAE7 (0.995 0.961 0.924) |
| W pin 3 [Y|Y] | inset | top | 91.6-93.6 | #E8EBEC (1.000 1.000 1.000) | #EDEAE6 (0.999 0.957 0.922) |
| Y unit 2 | centre6 | wall | 94.1-100.1 | #EDBE47 (0.996 0.593 0.075) | #C7B848 (0.677 0.559 0.074) |
| Y unit 2 | centre6 | top | 94.1-100.1 | #BBB645 (0.619 0.563 0.070) | #C8B748 (0.676 0.550 0.075) |
| K block | centre6 | wall | 104.6-110.6 | #282A2C (0.025 0.026 0.029) | #28292C (0.025 0.026 0.029) |
| K block | centre6 | top | 104.6-110.6 | #25282A (0.023 0.025 0.027) | #28292C (0.025 0.026 0.029) |

## Piece C

Each cell: 1D hex (ratio r g b) | 3D hex (ratio r g b). Linear RGB in predictions.json.

| Feature | Window | Height | x (mm) | 1D | 3D |
|---|---|---|---|---|---|
| W block | centre6 | wall | 4.5-10.5 | #EDF0ED (1.000 1.000 1.000) | #EEEFEF (1.000 1.000 1.000) |
| W block | centre6 | top | 4.5-10.5 | #E8EBEC (1.000 1.000 1.000) | #EEEFEF (1.000 1.000 1.000) |
| W unit 1 | centre6 | wall | 15.0-21.0 | #EDF0ED (1.000 1.000 1.000) | #E8EAEC (0.945 0.957 0.973) |
| W unit 1 | centre6 | top | 15.0-21.0 | #E8EBEC (1.000 1.000 1.000) | #E8EAEC (0.941 0.955 0.972) |
| TK pin 3 [W|W] | inset | wall | 21.5-23.5 | #494A4C (0.078 0.079 0.084) | #63625F (0.147 0.143 0.132) |
| TK pin 3 [W|W] | inset | top | 21.5-23.5 | #454247 (0.074 0.066 0.074) | #5C5B58 (0.127 0.122 0.113) |
| W unit 2 | centre6 | wall | 24.0-30.0 | #EDF0ED (1.000 1.000 1.000) | #E2E6E9 (0.890 0.914 0.945) |
| W unit 2 | centre6 | top | 24.0-30.0 | #E8EBEC (1.000 1.000 1.000) | #E1E5E9 (0.880 0.908 0.943) |
| TK pin 12 [W|W] | inset | wall | 30.5-41.5 | #494A4C (0.078 0.079 0.084) | #5C5D5B (0.126 0.126 0.122) |
| TK pin 12 [W|W] | inset | top | 30.5-41.5 | #454247 (0.074 0.066 0.074) | #565655 (0.108 0.109 0.105) |
| TK pin 12 [W|W] | centre3 | wall | 34.5-37.5 | #494A4C (0.078 0.079 0.084) | #5B5B5A (0.122 0.122 0.120) |
| TK pin 12 [W|W] | centre3 | top | 34.5-37.5 | #454247 (0.074 0.066 0.074) | #545554 (0.105 0.106 0.103) |
| W unit 3 | centre6 | wall | 42.0-48.0 | #EDF0ED (1.000 1.000 1.000) | #E1E6E9 (0.884 0.913 0.948) |
| W unit 3 | centre6 | top | 42.0-48.0 | #E8EBEC (1.000 1.000 1.000) | #E0E5E9 (0.876 0.906 0.944) |
| TK pin 3 [W|C] | inset | wall | 48.5-50.5 | #494A4C (0.078 0.079 0.084) | #575E64 (0.112 0.130 0.148) |
| TK pin 3 [W|C] | inset | top | 48.5-50.5 | #454247 (0.074 0.066 0.074) | #51575D (0.095 0.110 0.128) |
| C unit 1 | centre6 | wall | 51.0-57.0 | #3B82D0 (0.051 0.258 0.740) | #3F86C2 (0.059 0.278 0.622) |
| C unit 1 | centre6 | top | 51.0-57.0 | #3B81C1 (0.054 0.264 0.631) | #3E82BF (0.057 0.261 0.604) |
| TK pin 3 [C|M] | inset | wall | 57.5-59.5 | #494A4C (0.078 0.079 0.084) | #59535F (0.117 0.101 0.133) |
| TK pin 3 [C|M] | inset | top | 57.5-59.5 | #454247 (0.074 0.066 0.074) | #524C58 (0.100 0.084 0.113) |
| M unit 1 | centre6 | wall | 60.0-66.0 | #A84778 (0.461 0.072 0.222) | #A6487D (0.448 0.076 0.235) |
| M unit 1 | centre6 | top | 60.0-66.0 | #9F467A (0.432 0.074 0.231) | #A1487A (0.420 0.075 0.228) |
| TK pin 3 [M|Y] | inset | wall | 66.5-68.5 | #494A4C (0.078 0.079 0.084) | #695850 (0.164 0.114 0.093) |
| TK pin 3 [M|Y] | inset | top | 66.5-68.5 | #454247 (0.074 0.066 0.074) | #625149 (0.144 0.095 0.078) |
| Y unit 1 | centre6 | wall | 69.0-75.0 | #EDBE47 (0.996 0.593 0.075) | #C3B747 (0.641 0.546 0.074) |
| Y unit 1 | centre6 | top | 69.0-75.0 | #BBB645 (0.619 0.563 0.070) | #C0B447 (0.618 0.527 0.074) |
| TK block | centre6 | wall | 79.5-85.5 | #494A4C (0.078 0.079 0.084) | #5C5D5B (0.126 0.127 0.121) |
| TK block | centre6 | top | 79.5-85.5 | #454247 (0.074 0.066 0.074) | #565755 (0.109 0.111 0.106) |


Note (Dec 3): the earlier 3MF had 5% sparse infill and flush_into_infill = 1; the corrected file has solid 100% parts and no flushing, matching this geometry.
