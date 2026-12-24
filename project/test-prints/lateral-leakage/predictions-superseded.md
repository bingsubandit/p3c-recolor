> **SUPERSEDED (old geometry A1/A2/B/C, 13 mm tall, skin over K|W cores). Kept unchanged below for the record; do not use it for the current coupon. Current: `predictions.md`.**

# Lateral-leakage test print: pre-registered predictions

- **Commit:** `ca7e0e9` (predictions and coupon files are in the commit that adds this file; the model/scripts state they were computed from is this commit's parent tree plus the files listed here).
- **Date:** 2026-12-03. **Written before any photo of this print exists. Nothing here may be edited after the first photo is seen.**
- 1D: app model as in data/measurements/calv3_predict.ts (shipped app/src/assets/model_cone.json, reflectSlope), data/measurements/lateral_coupon_predict_1d.ts; 100000 photons, 1D MC noise max dE00 2.13
- 3D: project/research/lateral-leakage-scripts/mc3d.py via scripts/predict_3d.py; same optics, 19.47 deg camera cone, Ri 0.6, paper 0.9; N=300000 photons per window and channel, 2 seeds averaged
- Values: linear RGB, white-normalised as the app (W reference 0.85), sRGB hex; ratio_to_W_block = window / the 20 mm W block centre window of the same piece and height (cancels lighting and exposure). TK in piece C = SUNLU translucent black optics of the lateral-leakage study.
- 1D predicts ratio 1.000 for every W pin by construction (neighbours are invisible to it). Pin windows: inset 0.5 mm from each pin edge (0.15 mm for the 1.1 mm pin); pins >= 6 mm and blocks also have a centre window.

## Pass criteria

- CONFIRMED if, for the W pins of 1.1 and 3 mm beside C, the measured pin/W-block red ratio is closer to the 3D prediction than to the 1D prediction (i.e. below the midpoint) AND the 1.1 mm ratio is below 0.85.
- REFUTED if the 1.1 mm pin red ratio is above 0.95.
- Anything else (between 0.85 and 0.95, or the 3 mm pin closer to 1D): inconclusive, report as measured.

Primary window: W pin, inset window, wall mid height (z 6-8); red channel; ratio = pin / W block of the same piece and height.

| W pin beside C | 1D red ratio | 3D red ratio | midpoint |
| -------------- | ------------ | ------------ | -------- |
| 1.1 mm         | 1.000        | 0.558        | 0.779    |
| 3 mm           | 1.000        | 0.804        | 0.902    |

Claims also tested (no pass/fail threshold, scored as measured): W pins of 3 mm beside M and Y read less dark than beside C; 6 and 12 mm pins approach 1.0; K pins (opaque) read like the K block; a 0.42 mm W skin over K vs over W core differ in the 3D prediction by the amount shown in the skin rows of piece B.

## Piece A1

Each cell: 1D hex (ratio r g b) | 3D hex (ratio r g b). Linear RGB in predictions.json.

| Feature | Window | Height | x (mm) | 1D | 3D |
|---|---|---|---|---|---|
| W block | centre6 | low | 7.0-13.0 | #EDF0ED (1.000 1.000 1.000) | #E6EAED (1.000 1.000 1.000) |
| W block | centre6 | mid | 7.0-13.0 | #EDF0ED (1.000 1.000 1.000) | #EFF0EF (1.000 1.000 1.000) |
| W block | centre6 | top | 7.0-13.0 | #E8EBEC (1.000 1.000 1.000) | #E9ECED (1.000 1.000 1.000) |
| C unit 1 | skinK | low | 20.5-24.25 | #375E77 (0.046 0.128 0.219) | #395E79 (0.051 0.136 0.229) |
| C unit 1 | skinW | low | 26.25-30.0 | #67C1E9 (0.158 0.615 0.963) | #64B5E0 (0.161 0.566 0.882) |
| C unit 1 | wall | mid | 22.0-28.5 | #4098E1 (0.060 0.360 0.884) | #3F8ED1 (0.057 0.312 0.736) |
| C unit 1 | top | top | 22.0-28.5 | #4585AF (0.073 0.282 0.511) | #4190CE (0.065 0.331 0.725) |
| W pin 1.1 [C|C] | inset | low | 30.65-31.45 | #EDF0ED (1.000 1.000 1.000) | #BBD2E3 (0.629 0.783 0.907) |
| W pin 1.1 [C|C] | inset | mid | 30.65-31.45 | #EDF0ED (1.000 1.000 1.000) | #B8D3ED (0.558 0.752 0.980) |
| W pin 1.1 [C|C] | inset | top | 30.65-31.45 | #E8EBEC (1.000 1.000 1.000) | #B8D3EC (0.587 0.777 0.984) |
| C unit 2 | skinK | low | 32.1-35.85 | #375E77 (0.046 0.128 0.219) | #395E7A (0.051 0.136 0.230) |
| C unit 2 | skinW | low | 37.85-41.6 | #67C1E9 (0.158 0.615 0.963) | #65B6E0 (0.163 0.570 0.886) |
| C unit 2 | wall | mid | 33.6-40.1 | #4098E1 (0.060 0.360 0.884) | #3E8ED1 (0.057 0.313 0.738) |
| C unit 2 | top | top | 33.6-40.1 | #4585AF (0.073 0.282 0.511) | #418FCE (0.065 0.331 0.727) |
| W pin 3 [C|C] | inset | low | 42.6-44.6 | #EDF0ED (1.000 1.000 1.000) | #D7E2EA (0.861 0.926 0.978) |
| W pin 3 [C|C] | inset | mid | 42.6-44.6 | #EDF0ED (1.000 1.000 1.000) | #D9E5EF (0.804 0.903 1.001) |
| W pin 3 [C|C] | inset | top | 42.6-44.6 | #E8EBEC (1.000 1.000 1.000) | #D7E3EE (0.835 0.923 1.005) |
| C unit 3 | skinK | low | 45.6-49.35 | #375E77 (0.046 0.128 0.219) | #395E79 (0.051 0.136 0.228) |
| C unit 3 | skinW | low | 51.35-55.1 | #67C1E9 (0.158 0.615 0.963) | #65B6E0 (0.164 0.572 0.886) |
| C unit 3 | wall | mid | 47.1-53.6 | #4098E1 (0.060 0.360 0.884) | #3F8FD1 (0.057 0.314 0.737) |
| C unit 3 | top | top | 47.1-53.6 | #4585AF (0.073 0.282 0.511) | #418FCE (0.065 0.331 0.724) |
| W pin 6 [C|C] | inset | low | 56.1-61.1 | #EDF0ED (1.000 1.000 1.000) | #DFE6EC (0.934 0.967 0.990) |
| W pin 6 [C|C] | inset | mid | 56.1-61.1 | #EDF0ED (1.000 1.000 1.000) | #E4EBEF (0.901 0.952 1.000) |
| W pin 6 [C|C] | inset | top | 56.1-61.1 | #E8EBEC (1.000 1.000 1.000) | #E1E8EE (0.919 0.963 1.003) |
| W pin 6 [C|C] | centre3 | low | 57.1-60.1 | #EDF0ED (1.000 1.000 1.000) | #E3E8EC (0.965 0.982 0.997) |
| W pin 6 [C|C] | centre3 | mid | 57.1-60.1 | #EDF0ED (1.000 1.000 1.000) | #E9EDEF (0.939 0.973 1.001) |
| W pin 6 [C|C] | centre3 | top | 57.1-60.1 | #E8EBEC (1.000 1.000 1.000) | #E5EAEE (0.956 0.982 1.003) |
| C unit 4 | skinK | low | 62.1-65.85 | #375E77 (0.046 0.128 0.219) | #395E79 (0.051 0.137 0.229) |
| C unit 4 | skinW | low | 67.85-71.6 | #67C1E9 (0.158 0.615 0.963) | #65B6E0 (0.164 0.572 0.886) |
| C unit 4 | wall | mid | 63.6-70.1 | #4098E1 (0.060 0.360 0.884) | #3F8ED1 (0.057 0.313 0.736) |
| C unit 4 | top | top | 63.6-70.1 | #4585AF (0.073 0.282 0.511) | #418FCE (0.064 0.331 0.726) |
| W pin 12 [C|C] | inset | low | 72.6-83.6 | #EDF0ED (1.000 1.000 1.000) | #E3E8EC (0.968 0.984 0.996) |
| W pin 12 [C|C] | inset | mid | 72.6-83.6 | #EDF0ED (1.000 1.000 1.000) | #EAEDEF (0.954 0.977 0.999) |
| W pin 12 [C|C] | inset | top | 72.6-83.6 | #E8EBEC (1.000 1.000 1.000) | #E5EAED (0.962 0.982 1.001) |
| W pin 12 [C|C] | centre3 | low | 76.6-79.6 | #EDF0ED (1.000 1.000 1.000) | #E6EAED (0.997 0.999 1.000) |
| W pin 12 [C|C] | centre3 | mid | 76.6-79.6 | #EDF0ED (1.000 1.000 1.000) | #EEEFEF (0.992 0.997 0.999) |
| W pin 12 [C|C] | centre3 | top | 76.6-79.6 | #E8EBEC (1.000 1.000 1.000) | #E9EBED (0.996 0.998 0.999) |
| C unit 5 | skinK | low | 84.6-88.35 | #375E77 (0.046 0.128 0.219) | #395E79 (0.051 0.138 0.228) |
| C unit 5 | skinW | low | 90.35-94.1 | #67C1E9 (0.158 0.615 0.963) | #62B0D9 (0.154 0.531 0.825) |
| C unit 5 | wall | mid | 86.1-92.6 | #4098E1 (0.060 0.360 0.884) | #3F8DCD (0.057 0.308 0.704) |
| C unit 5 | top | top | 86.1-92.6 | #4585AF (0.073 0.282 0.511) | #418FCA (0.065 0.326 0.694) |
| K pin 3 [C|C] | inset | low | 95.1-97.1 | #282A2C (0.025 0.026 0.029) | #28292C (0.027 0.027 0.029) |
| K pin 3 [C|C] | inset | mid | 95.1-97.1 | #282A2C (0.025 0.026 0.029) | #28292C (0.025 0.026 0.029) |
| K pin 3 [C|C] | inset | top | 95.1-97.1 | #25282A (0.023 0.025 0.027) | #28292C (0.026 0.026 0.029) |
| C unit 6 | skinK | low | 98.1-101.85 | #375E77 (0.046 0.128 0.219) | #385D78 (0.051 0.134 0.223) |
| C unit 6 | skinW | low | 103.85-107.6 | #67C1E9 (0.158 0.615 0.963) | #62B0D9 (0.154 0.531 0.825) |
| C unit 6 | wall | mid | 99.6-106.1 | #4098E1 (0.060 0.360 0.884) | #3F8DCA (0.057 0.305 0.681) |
| C unit 6 | top | top | 99.6-106.1 | #4585AF (0.073 0.282 0.511) | #418EC7 (0.065 0.323 0.670) |
| K block | centre6 | low | 115.1-121.1 | #282A2C (0.025 0.026 0.029) | #28292C (0.027 0.027 0.029) |
| K block | centre6 | mid | 115.1-121.1 | #282A2C (0.025 0.026 0.029) | #28292C (0.025 0.025 0.029) |
| K block | centre6 | top | 115.1-121.1 | #25282A (0.023 0.025 0.027) | #28292C (0.026 0.026 0.029) |

## Piece A2

Each cell: 1D hex (ratio r g b) | 3D hex (ratio r g b). Linear RGB in predictions.json.

| Feature | Window | Height | x (mm) | 1D | 3D |
|---|---|---|---|---|---|
| W block | centre6 | low | 7.0-13.0 | #EDF0ED (1.000 1.000 1.000) | #E6EAED (1.000 1.000 1.000) |
| W block | centre6 | mid | 7.0-13.0 | #EDF0ED (1.000 1.000 1.000) | #EFF0EF (1.000 1.000 1.000) |
| W block | centre6 | top | 7.0-13.0 | #E8EBEC (1.000 1.000 1.000) | #E9ECED (1.000 1.000 1.000) |
| M unit 1 | skinK | low | 20.5-24.25 | #614464 (0.140 0.067 0.151) | #634466 (0.157 0.071 0.157) |
| M unit 1 | skinW | low | 26.25-30.0 | #DE59A6 (0.858 0.115 0.450) | #CC58A3 (0.766 0.120 0.437) |
| M unit 1 | wall | mid | 22.0-28.5 | #C8477F (0.683 0.072 0.251) | #B6477E (0.544 0.071 0.242) |
| M unit 1 | top | top | 22.0-28.5 | #965085 (0.379 0.096 0.280) | #B54780 (0.563 0.075 0.252) |
| W pin 3 [M|M] | inset | low | 31.0-33.0 | #EDF0ED (1.000 1.000 1.000) | #DEDEE8 (0.919 0.893 0.959) |
| W pin 3 [M|M] | inset | mid | 31.0-33.0 | #EDF0ED (1.000 1.000 1.000) | #E7DFE9 (0.923 0.853 0.943) |
| W pin 3 [M|M] | inset | top | 31.0-33.0 | #E8EBEC (1.000 1.000 1.000) | #E4DEE8 (0.947 0.875 0.952) |
| M unit 2 | skinK | low | 34.0-37.75 | #614464 (0.140 0.067 0.151) | #634466 (0.158 0.071 0.156) |
| M unit 2 | skinW | low | 39.75-43.5 | #DE59A6 (0.858 0.115 0.450) | #C357A0 (0.692 0.117 0.417) |
| M unit 2 | wall | mid | 35.5-42.0 | #C8477F (0.683 0.072 0.251) | #B2467E (0.518 0.071 0.242) |
| M unit 2 | top | top | 35.5-42.0 | #965085 (0.379 0.096 0.280) | #B1477F (0.539 0.075 0.252) |
| K pin 3 [M|Y] | inset | low | 44.5-46.5 | #282A2C (0.025 0.026 0.029) | #28292C (0.027 0.027 0.029) |
| K pin 3 [M|Y] | inset | mid | 44.5-46.5 | #282A2C (0.025 0.026 0.029) | #28292C (0.025 0.025 0.029) |
| K pin 3 [M|Y] | inset | top | 44.5-46.5 | #25282A (0.023 0.025 0.027) | #28292C (0.026 0.026 0.029) |
| Y unit 1 | skinK | low | 47.5-51.25 | #6B7947 (0.172 0.219 0.075) | #6D7847 (0.192 0.228 0.075) |
| Y unit 1 | skinW | low | 53.25-57.0 | #EDE347 (1.001 0.881 0.075) | #DCD547 (0.900 0.816 0.075) |
| Y unit 1 | wall | mid | 49.0-55.5 | #EDD147 (0.999 0.730 0.075) | #D2C247 (0.746 0.617 0.074) |
| Y unit 1 | top | top | 49.0-55.5 | #A6AC45 (0.472 0.493 0.071) | #CEBF47 (0.756 0.625 0.074) |
| W pin 3 [Y|Y] | inset | low | 58.0-60.0 | #EDF0ED (1.000 1.000 1.000) | #DFE4E6 (0.934 0.944 0.938) |
| W pin 3 [Y|Y] | inset | mid | 58.0-60.0 | #EDF0ED (1.000 1.000 1.000) | #EDEBE7 (0.981 0.956 0.921) |
| W pin 3 [Y|Y] | inset | top | 58.0-60.0 | #E8EBEC (1.000 1.000 1.000) | #E9E9E6 (1.000 0.972 0.931) |
| Y unit 2 | skinK | low | 61.0-64.75 | #6B7947 (0.172 0.219 0.075) | #6E7947 (0.197 0.232 0.075) |
| Y unit 2 | skinW | low | 66.75-70.5 | #EDE347 (1.001 0.881 0.075) | #D1CE47 (0.804 0.754 0.075) |
| Y unit 2 | wall | mid | 62.5-69.0 | #EDD147 (0.999 0.730 0.075) | #D0C147 (0.728 0.612 0.073) |
| Y unit 2 | top | top | 62.5-69.0 | #A6AC45 (0.472 0.493 0.071) | #CDBF47 (0.745 0.622 0.074) |
| K block | centre6 | low | 78.0-84.0 | #282A2C (0.025 0.026 0.029) | #28292C (0.027 0.027 0.029) |
| K block | centre6 | mid | 78.0-84.0 | #282A2C (0.025 0.026 0.029) | #28292C (0.025 0.025 0.029) |
| K block | centre6 | top | 78.0-84.0 | #25282A (0.023 0.025 0.027) | #28292C (0.026 0.026 0.029) |

## Piece B

Each cell: 1D hex (ratio r g b) | 3D hex (ratio r g b). Linear RGB in predictions.json.

| Feature | Window | Height | x (mm) | 1D | 3D |
|---|---|---|---|---|---|
| W block | centre6 | low | 7.0-13.0 | #EDF0ED (1.000 1.000 1.000) | #E6EAED (1.000 1.000 1.000) |
| W block | centre6 | mid | 7.0-13.0 | #EDF0ED (1.000 1.000 1.000) | #EFF0EF (1.000 1.000 1.000) |
| W block | centre6 | top | 7.0-13.0 | #E8EBEC (1.000 1.000 1.000) | #E9ECED (1.000 1.000 1.000) |
| K pin 3 [W|W] | inset | low | 20.5-22.5 | #282A2C (0.025 0.026 0.029) | #28292C (0.027 0.027 0.029) |
| K pin 3 [W|W] | inset | mid | 20.5-22.5 | #282A2C (0.025 0.026 0.029) | #28292C (0.025 0.025 0.029) |
| K pin 3 [W|W] | inset | top | 20.5-22.5 | #25282A (0.023 0.025 0.027) | #28292C (0.026 0.026 0.029) |
| W unit 1 | skinK | low | 23.5-27.25 | #B2C0D0 (0.526 0.604 0.741) | #B2BFD0 (0.565 0.635 0.751) |
| W unit 1 | skinW | low | 29.25-33.0 | #EDF0ED (0.997 0.999 1.000) | #DFE5EA (0.930 0.953 0.979) |
| W unit 1 | wall | mid | 25.0-31.5 | #ECEFED (0.991 0.988 0.999) | #E7EAEE (0.923 0.950 0.985) |
| W unit 1 | top | top | 25.0-31.5 | #DBE1E8 (0.873 0.900 0.956) | #E4E8EC (0.948 0.965 0.988) |
| C unit 1 | skinK | low | 34.0-37.75 | #375E77 (0.046 0.128 0.219) | #395E79 (0.051 0.136 0.228) |
| C unit 1 | skinW | low | 39.75-43.5 | #67C1E9 (0.158 0.615 0.963) | #62B0D9 (0.154 0.531 0.826) |
| C unit 1 | wall | mid | 35.5-42.0 | #4098E1 (0.060 0.360 0.884) | #3E8DCD (0.057 0.309 0.705) |
| C unit 1 | top | top | 35.5-42.0 | #4585AF (0.073 0.282 0.511) | #418FCA (0.065 0.328 0.694) |
| K block | centre6 | low | 51.0-57.0 | #282A2C (0.025 0.026 0.029) | #28292C (0.027 0.027 0.029) |
| K block | centre6 | mid | 51.0-57.0 | #282A2C (0.025 0.026 0.029) | #28292C (0.025 0.025 0.029) |
| K block | centre6 | top | 51.0-57.0 | #25282A (0.023 0.025 0.027) | #28292B (0.026 0.026 0.029) |

## Piece C

Each cell: 1D hex (ratio r g b) | 3D hex (ratio r g b). Linear RGB in predictions.json.

| Feature | Window | Height | x (mm) | 1D | 3D |
|---|---|---|---|---|---|
| W block | centre6 | low | 7.0-13.0 | #EDF0ED (1.000 1.000 1.000) | #E8EBED (1.000 1.000 1.000) |
| W block | centre6 | mid | 7.0-13.0 | #EDF0ED (1.000 1.000 1.000) | #EFF0EF (1.000 1.000 1.000) |
| W block | centre6 | top | 7.0-13.0 | #E8EBEC (1.000 1.000 1.000) | #E9ECED (1.000 1.000 1.000) |
| W unit 1 | skinK | low | 20.5-24.25 | #B5C2D1 (0.545 0.617 0.749) | #BAC4D3 (0.608 0.666 0.767) |
| W unit 1 | skinW | low | 26.25-30.0 | #EDF0ED (0.997 0.999 1.000) | #E2E7EB (0.945 0.961 0.982) |
| W unit 1 | wall | mid | 22.0-28.5 | #ECEFED (0.991 0.988 0.999) | #E9ECEE (0.943 0.963 0.987) |
| W unit 1 | top | top | 22.0-28.5 | #DBE1E8 (0.873 0.900 0.956) | #E6E9EC (0.967 0.976 0.989) |
| TK pin 3 [W|W] | inset | low | 31.0-33.0 | #494A4C (0.078 0.079 0.084) | #504E4D (0.099 0.093 0.087) |
| TK pin 3 [W|W] | inset | mid | 31.0-33.0 | #494A4C (0.078 0.079 0.084) | #5D5C58 (0.128 0.122 0.114) |
| TK pin 3 [W|W] | inset | top | 31.0-33.0 | #454247 (0.074 0.066 0.074) | #5C5A57 (0.130 0.123 0.112) |
| W unit 2 | skinK | low | 34.0-37.75 | #B5C2D1 (0.545 0.617 0.749) | #B8C3D2 (0.598 0.661 0.765) |
| W unit 2 | skinW | low | 39.75-43.5 | #EDF0ED (0.997 0.999 1.000) | #E2E7EB (0.943 0.960 0.982) |
| W unit 2 | wall | mid | 35.5-42.0 | #ECEFED (0.991 0.988 0.999) | #E8EBEE (0.935 0.958 0.985) |
| W unit 2 | top | top | 35.5-42.0 | #DBE1E8 (0.873 0.900 0.956) | #E5E8EC (0.959 0.970 0.986) |
| TK pin 12 [W|W] | inset | low | 44.5-55.5 | #494A4C (0.078 0.079 0.084) | #4D4C4C (0.092 0.088 0.086) |
| TK pin 12 [W|W] | inset | mid | 44.5-55.5 | #494A4C (0.078 0.079 0.084) | #565554 (0.107 0.106 0.104) |
| TK pin 12 [W|W] | inset | top | 44.5-55.5 | #454247 (0.074 0.066 0.074) | #555453 (0.110 0.106 0.103) |
| TK pin 12 [W|W] | centre3 | low | 48.5-51.5 | #494A4C (0.078 0.079 0.084) | #4C4C4C (0.090 0.087 0.085) |
| TK pin 12 [W|W] | centre3 | mid | 48.5-51.5 | #494A4C (0.078 0.079 0.084) | #545454 (0.103 0.102 0.102) |
| TK pin 12 [W|W] | centre3 | top | 48.5-51.5 | #454247 (0.074 0.066 0.074) | #535353 (0.106 0.104 0.101) |
| W unit 3 | skinK | low | 56.5-60.25 | #B5C2D1 (0.545 0.617 0.749) | #B8C3D3 (0.597 0.660 0.766) |
| W unit 3 | skinW | low | 62.25-66.0 | #EDF0ED (0.997 0.999 1.000) | #E2E6EB (0.942 0.960 0.983) |
| W unit 3 | wall | mid | 58.0-64.5 | #ECEFED (0.991 0.988 0.999) | #E8EBEE (0.933 0.957 0.986) |
| W unit 3 | top | top | 58.0-64.5 | #DBE1E8 (0.873 0.900 0.956) | #E5E8EC (0.958 0.970 0.988) |
| TK pin 3 [W|C] | inset | low | 67.0-69.0 | #494A4C (0.078 0.079 0.084) | #4C4E50 (0.089 0.093 0.094) |
| TK pin 3 [W|C] | inset | mid | 67.0-69.0 | #494A4C (0.078 0.079 0.084) | #52585D (0.097 0.112 0.128) |
| TK pin 3 [W|C] | inset | top | 67.0-69.0 | #454247 (0.074 0.066 0.074) | #50565C (0.099 0.112 0.127) |
| C unit 1 | skinK | low | 70.0-73.75 | #3E6881 (0.057 0.159 0.257) | #416B87 (0.065 0.178 0.288) |
| C unit 1 | skinW | low | 75.75-79.5 | #67C1E9 (0.158 0.615 0.963) | #65B5DD (0.162 0.555 0.855) |
| C unit 1 | wall | mid | 71.5-78.0 | #4098E1 (0.060 0.360 0.884) | #3F8FCE (0.057 0.316 0.712) |
| C unit 1 | top | top | 71.5-78.0 | #4585AF (0.073 0.282 0.511) | #418FCA (0.065 0.331 0.693) |
| TK pin 3 [C|M] | inset | low | 80.5-82.5 | #494A4C (0.078 0.079 0.084) | #4D494F (0.092 0.081 0.092) |
| TK pin 3 [C|M] | inset | mid | 80.5-82.5 | #494A4C (0.078 0.079 0.084) | #534D5A (0.101 0.086 0.118) |
| TK pin 3 [C|M] | inset | top | 80.5-82.5 | #454247 (0.074 0.066 0.074) | #524C58 (0.104 0.086 0.115) |
| M unit 1 | skinK | low | 83.5-87.25 | #6E476B (0.182 0.072 0.172) | #74486D (0.218 0.079 0.182) |
| M unit 1 | skinW | low | 89.25-93.0 | #DE59A6 (0.858 0.115 0.450) | #CA59A3 (0.733 0.120 0.430) |
| M unit 1 | wall | mid | 85.0-91.5 | #C8477F (0.683 0.072 0.251) | #B4467E (0.530 0.071 0.243) |
| M unit 1 | top | top | 85.0-91.5 | #965085 (0.379 0.096 0.280) | #B14780 (0.542 0.075 0.252) |
| TK pin 3 [M|Y] | inset | low | 94.0-96.0 | #494A4C (0.078 0.079 0.084) | #544C47 (0.110 0.086 0.075) |
| TK pin 3 [M|Y] | inset | mid | 94.0-96.0 | #494A4C (0.078 0.079 0.084) | #63524A (0.144 0.096 0.080) |
| TK pin 3 [M|Y] | inset | top | 94.0-96.0 | #454247 (0.074 0.066 0.074) | #615049 (0.148 0.097 0.080) |
| Y unit 1 | skinK | low | 97.0-100.75 | #778247 (0.216 0.255 0.075) | #818547 (0.273 0.285 0.075) |
| Y unit 1 | skinW | low | 102.75-106.5 | #EDE347 (1.001 0.881 0.075) | #D7D347 (0.849 0.787 0.074) |
| Y unit 1 | wall | mid | 98.5-105.0 | #EDD147 (0.999 0.730 0.075) | #D1C247 (0.738 0.621 0.073) |
| Y unit 1 | top | top | 98.5-105.0 | #A6AC45 (0.472 0.493 0.071) | #CCBF47 (0.739 0.624 0.074) |
| TK block | centre6 | low | 114.0-120.0 | #494A4C (0.078 0.079 0.084) | #4D4C4C (0.091 0.088 0.086) |
| TK block | centre6 | mid | 114.0-120.0 | #494A4C (0.078 0.079 0.084) | #545454 (0.103 0.103 0.102) |
| TK block | centre6 | top | 114.0-120.0 | #454247 (0.074 0.066 0.074) | #535353 (0.106 0.104 0.101) |

---

Note (Dec 3): the earlier 3MF of this print had flush_into_infill = 1 and 5% sparse infill in cores, pins and blocks. The 3MF files now have 100% per-part infill and no flushing, so they match the solid geometry assumed here. This file is superseded by predictions.md (solid single-filament units, one smaller piece, piece B dropped); the A1/A2 entries here are unchanged. No photo existed when the geometry changed.
