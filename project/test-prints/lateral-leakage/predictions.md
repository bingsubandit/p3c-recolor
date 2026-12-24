# Lateral-leakage coupon A: pre-registered predictions (current geometry)

> **Erratum (2026-12-04, before any photo exists):** the header's model file hash was "sha256 prefix ?"; it is now `758ae24a42f12545` (full sha256 758ae24a42f12545caff49830ef4e60c23deb99a73b04d057ed1bb1c8c0a808b of `git show 70909f6:app/src/assets/model_cone.json`, matching the prefix the predictions run reported). No prediction value, threshold or table changed. No photo of this print is in the repo (checked with git log).

- **Written:** 2026-12-04, before any photo of this print exists. **Written before any photo of this print exists (no photo of it is in the repo). Fresh test set: nothing may be tuned to a photo. Replaces predictions-superseded.md/json (old geometry). Nothing here may be edited after the first photo is seen.**
- **Repo commit of the code and model:** `70909f6bb8b1e4c23d0933d014808c8bcec16f74` (branch feat/bleed-coupon-print); model file app/src/assets/model_cone.json (sha256 prefix 758ae24a42f12545, last changed in 6709bebc7ae6)
- **Geometry:** CURRENT coupon A: base 116.3 x 20 mm, 7 mm high, 19 parts (K base, W block 15, C units 6 mm with W pins 1.1/3/6/12, K pin 3, M and Y units 6 mm with W pin 3, K block 15); all features solid single filament, 8 mm deep, 6 mm vertical wall z 1-7, flat top. Piece C (translucent black, optional separate print) is the 13 feature layout of lateral_coupon_layout.py.
- **1D:** data/measurements/lateral_coupon_predict_1d.ts, 300000 photons, seed 7, 1D MC noise max dE00 1.42 (seed 7 vs 13)
- **3D:** project/research/lateral-leakage-scripts/mc3d.py via scripts/predict_3d.py (unchanged, builds the current layout from lateral_coupon_layout.py, which is the generator's layout): N=1000000 photons per window and channel, seeds [1000, 2000] averaged, Ri 0.6, paper 0.9, cone 19.47 deg; piece C slot 4 = TK optics (mut 0.434 0.385 0.434, albedo 0.59 0.58 0.59)
- **Run:** locally (4 cores): predict_3d.py about 50 CPU-minutes at 1e6 photons; 1D ts about the same scale; not run on GitHub Actions
- **Windows:** 68 windows: 40 on piece A, 28 on piece C (windows.json has 68 entries: 40 A + 28 C, not 68 A)
- **Normalisation:** Photo reading = median linear RGB of the window (x range on the 3MF/legend, wall: z 2-6 on the straight-on photo; top: y 2.8-5.2 of the flat top on the overhead photo), per channel multiplied by (1D value of the W block / reading of the W block of the same piece, same photo, same height class). D1 = dE00(reading, 1D value), D3 = dE00(reading, 3D value on the 1D scale); Lab as app/src/lib/color.ts.

## Pass / fail table

**THRESHOLDS ARE A PROPOSAL BY THE IMPLEMENTING AGENT, FOR REVIEW BY THE LEAD BEFORE ANY PHOTO IS LOOKED AT.**

- 1.0 dE00 is the photo noise floor assumed after W-block normalisation (3D seed noise 0.1-0.3 for W windows, up to 1.0 for black; the 1D MC noise is up to 1.4; earlier paper-normalised check prints varied by several dE00 between normalisations, so 1.0 is optimistic and the controls below guard it).
- 2.3 dE00 is the usual just-noticeable difference and about 2x the noise floor: a pin that differs from 1D by less than this is not a significant bleed.
- The 3D model predicts 13.8 (1.1 mm), 6.2 (3 mm beside C), 7.1 (3 mm beside M), 3.1 (6 mm); "needs the box kernel" is required at about half the predicted size (so a model that is 2x too strong still passes) and in the predicted direction and rank order, not just any difference.

Controls must hold or the print is judged unusable (not a verdict): D1 of the three control windows <= 1.5 (W 12 mm pin centre3 wall predicted 0.14, K pin predicted 0.33, K block predicted 0.39).

| Verdict                                     | Condition                                                                                                                                                                                                                                                                                                                                               |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| NO SIGNIFICANT BLEED (the 1D kernel stands) | controls hold AND D1 <= 1.5 for W pin 3 [C\|C], W pin 3 [M\|M] and W pin 6 [C\|C] (wall) AND D1 <= 2.3 for W pin 1.1 [C\|C] (wall).                                                                                                                                                                                                                     |
| BLEED NEEDS THE BOX KERNEL                  | controls hold AND D1 >= 6.0 for W pin 1.1 [C\|C] (wall) AND D1 >= 3.0 for both W pin 3 [C\|C] and W pin 3 [M\|M] (wall) AND D3 < D1 for each of these three AND the measured red ratio of the 1.1 and 3 mm pins beside C is below 1 (pin darker than block) AND D1 falls with width for the C pins (1.1 > 3 > 6 > 12 inset, each step by at least 1.0). |
| INCONCLUSIVE                                | anything else (including controls failing); report the table as measured, with D1 and D3 for every window, and do not tune.                                                                                                                                                                                                                             |

Same rules on the top (overhead) windows, reported separately; the lead decides if top and wall disagree. This coupon tests lateral bleed only; the K block, K pin and unit rows are reported as measured, with no threshold.

### Predicted D1 (3D vs 1D, dE00) of the criterion windows

| Window                      | Predicted D1 | 3D ratio to W block (r g b) |
| --------------------------- | ------------ | --------------------------- |
| W pin 1.1 [C C] inset wall  | 13.82        | 0.570 0.759 0.982           |
| W pin 3 [C C] inset wall    | 6.20         | 0.820 0.910 1.002           |
| W pin 3 [M M] inset wall    | 7.12         | 0.932 0.864 0.947           |
| W pin 6 [C C] inset wall    | 3.10         | 0.912 0.957 1.001           |
| W pin 3 [Y Y] inset wall    | 2.47         | 0.996 0.963 0.924           |
| W pin 12 [C C] inset wall   | 1.43         | 0.960 0.980 1.000           |
| W pin 12 [C C] centre3 wall | 0.14         | 0.996 0.998 1.000           |
| K pin 3 [C M] inset wall    | 0.33         | 0.025 0.026 0.029           |
| K block centre6 wall        | 0.39         | 0.025 0.025 0.029           |

## Piece A

Cells: hex on the 1D scale; ratio = 3D window / 3D W block; D1p = predicted dE00 between 1D and 3D. Linear RGB in predictions.json.

| Feature          | Window  | Height | x (mm)      | 1D      | 3D      | 3D ratio r g b    | D1p   |
| ---------------- | ------- | ------ | ----------- | ------- | ------- | ----------------- | ----- |
| W block          | centre6 | wall   | 4.5-10.5    | #EDEFED | #EDEFED | 1.000 1.000 1.000 | 0.00  |
| W block          | centre6 | top    | 4.5-10.5    | #E7EBED | #E7EBED | 1.000 1.000 1.000 | 0.00  |
| C unit 1         | centre6 | wall   | 15.0-21.0   | #3C82D2 | #408BD1 | 0.061 0.300 0.747 | 3.47  |
| C unit 1         | centre6 | top    | 15.0-21.0   | #3B81C1 | #3D86D1 | 0.059 0.286 0.754 | 2.60  |
| W pin 1.1 [C\|C] | inset   | wall   | 21.15-21.95 | #EDEFED | #B9D4EB | 0.570 0.759 0.982 | 13.82 |
| W pin 1.1 [C\|C] | inset   | top    | 21.15-21.95 | #E7EBED | #B3CFEB | 0.563 0.749 0.987 | 13.25 |
| C unit 2         | centre6 | wall   | 22.1-28.1   | #3C82D2 | #408BD1 | 0.061 0.299 0.747 | 3.45  |
| C unit 2         | centre6 | top    | 22.1-28.1   | #3B81C1 | #3D86D1 | 0.059 0.285 0.755 | 2.56  |
| W pin 3 [C\|C]   | inset   | wall   | 28.6-30.6   | #EDEFED | #D9E5EE | 0.820 0.910 1.002 | 6.20  |
| W pin 3 [C\|C]   | inset   | top    | 28.6-30.6   | #E7EBED | #D2E1ED | 0.807 0.902 1.005 | 6.12  |
| C unit 3         | centre6 | wall   | 31.1-37.1   | #3C82D2 | #418CD0 | 0.062 0.302 0.746 | 3.65  |
| C unit 3         | centre6 | top    | 31.1-37.1   | #3B81C1 | #3E86D1 | 0.060 0.288 0.752 | 2.69  |
| W pin 6 [C\|C]   | inset   | wall   | 37.6-42.6   | #EDEFED | #E4EAED | 0.912 0.957 1.001 | 3.10  |
| W pin 6 [C\|C]   | inset   | top    | 37.6-42.6   | #E7EBED | #DDE6ED | 0.903 0.952 1.003 | 3.14  |
| W pin 6 [C\|C]   | centre3 | wall   | 38.6-41.6   | #EDEFED | #E8EDED | 0.951 0.978 1.002 | 1.77  |
| W pin 6 [C\|C]   | centre3 | top    | 38.6-41.6   | #E7EBED | #E1E8ED | 0.942 0.973 1.002 | 1.91  |
| C unit 4         | centre6 | wall   | 43.1-49.1   | #3C82D2 | #418CD0 | 0.062 0.303 0.746 | 3.73  |
| C unit 4         | centre6 | top    | 43.1-49.1   | #3B81C1 | #3E87D1 | 0.060 0.290 0.752 | 2.75  |
| W pin 12 [C\|C]  | inset   | wall   | 49.6-60.6   | #EDEFED | #E9EDED | 0.960 0.980 1.000 | 1.43  |
| W pin 12 [C\|C]  | inset   | top    | 49.6-60.6   | #E7EBED | #E2E9ED | 0.954 0.978 1.001 | 1.49  |
| W pin 12 [C\|C]  | centre3 | wall   | 53.6-56.6   | #EDEFED | #EDEFED | 0.996 0.998 1.000 | 0.14  |
| W pin 12 [C\|C]  | centre3 | top    | 53.6-56.6   | #E7EBED | #E6EBED | 0.994 0.997 1.000 | 0.19  |
| C unit 5         | centre6 | wall   | 61.1-67.1   | #3C82D2 | #3E85C3 | 0.057 0.270 0.640 | 2.53  |
| C unit 5         | centre6 | top    | 61.1-67.1   | #3B81C1 | #3B80C2 | 0.055 0.257 0.639 | 0.51  |
| K pin 3 [C\|M]   | inset   | wall   | 67.6-69.6   | #28292C | #28292B | 0.025 0.026 0.029 | 0.33  |
| K pin 3 [C\|M]   | inset   | top    | 67.6-69.6   | #27282A | #27282B | 0.025 0.025 0.029 | 0.87  |
| M unit 1         | centre6 | wall   | 70.1-76.1   | #A8467A | #A7477A | 0.452 0.074 0.228 | 0.39  |
| M unit 1         | centre6 | top    | 70.1-76.1   | #9E467A | #9F4678 | 0.435 0.073 0.223 | 0.47  |
| W pin 3 [M\|M]   | inset   | wall   | 76.6-78.6   | #EDEFED | #E6E0E8 | 0.932 0.864 0.947 | 7.12  |
| W pin 3 [M\|M]   | inset   | top    | 76.6-78.6   | #E7EBED | #DFDBE7 | 0.924 0.856 0.944 | 7.43  |
| M unit 2         | centre6 | wall   | 79.1-85.1   | #A8467A | #B54A7A | 0.546 0.079 0.229 | 3.61  |
| M unit 2         | centre6 | top    | 79.1-85.1   | #9E467A | #AF4879 | 0.535 0.078 0.224 | 4.15  |
| Y unit 1         | centre6 | wall   | 85.1-91.1   | #EEBD47 | #D5BA47 | 0.785 0.569 0.075 | 6.15  |
| Y unit 1         | centre6 | top    | 85.1-91.1   | #BCB645 | #D0B547 | 0.793 0.558 0.075 | 5.79  |
| W pin 3 [Y\|Y]   | inset   | wall   | 91.6-93.6   | #EDEFED | #EDEBE5 | 0.996 0.963 0.924 | 2.47  |
| W pin 3 [Y\|Y]   | inset   | top    | 91.6-93.6   | #E7EBED | #E7E7E5 | 0.999 0.958 0.923 | 2.66  |
| Y unit 2         | centre6 | wall   | 94.1-100.1  | #EEBD47 | #C8B947 | 0.677 0.560 0.074 | 9.71  |
| Y unit 2         | centre6 | top    | 94.1-100.1  | #BCB645 | #C2B447 | 0.677 0.550 0.074 | 2.06  |
| K block          | centre6 | wall   | 104.6-110.6 | #28292C | #28292B | 0.025 0.025 0.029 | 0.39  |
| K block          | centre6 | top    | 104.6-110.6 | #27282A | #27282B | 0.025 0.025 0.029 | 0.85  |

## Piece C

Cells: hex on the 1D scale; ratio = 3D window / 3D W block; D1p = predicted dE00 between 1D and 3D. Linear RGB in predictions.json.

| Feature          | Window  | Height | x (mm)    | 1D      | 3D      | 3D ratio r g b    | D1p   |
| ---------------- | ------- | ------ | --------- | ------- | ------- | ----------------- | ----- |
| W block          | centre6 | wall   | 4.5-10.5  | #EDEFED | #EDEFED | 1.000 1.000 1.000 | 0.00  |
| W block          | centre6 | top    | 4.5-10.5  | #E7EBED | #E7EBED | 1.000 1.000 1.000 | 0.00  |
| W unit 1         | centre6 | wall   | 15.0-21.0 | #EDEFED | #E8EAEA | 0.946 0.958 0.973 | 1.37  |
| W unit 1         | centre6 | top    | 15.0-21.0 | #E7EBED | #E1E6EA | 0.941 0.954 0.972 | 1.43  |
| TK pin 3 [W\|W]  | inset   | wall   | 21.5-23.5 | #4A4A4A | #63635E | 0.147 0.143 0.133 | 9.21  |
| TK pin 3 [W\|W]  | inset   | top    | 21.5-23.5 | #444345 | #595A57 | 0.126 0.122 0.114 | 8.52  |
| W unit 2         | centre6 | wall   | 24.0-30.0 | #EDEFED | #E2E6E7 | 0.890 0.914 0.945 | 2.84  |
| W unit 2         | centre6 | top    | 24.0-30.0 | #E7EBED | #DAE1E7 | 0.881 0.908 0.943 | 2.95  |
| TK pin 12 [W\|W] | inset   | wall   | 30.5-41.5 | #4A4A4A | #5C5D5B | 0.126 0.126 0.122 | 6.86  |
| TK pin 12 [W\|W] | inset   | top    | 30.5-41.5 | #444345 | #535554 | 0.108 0.109 0.105 | 6.84  |
| TK pin 12 [W\|W] | centre3 | wall   | 34.5-37.5 | #4A4A4A | #5B5C5A | 0.122 0.123 0.120 | 6.42  |
| TK pin 12 [W\|W] | centre3 | top    | 34.5-37.5 | #444345 | #525453 | 0.105 0.106 0.103 | 6.50  |
| W unit 3         | centre6 | wall   | 42.0-48.0 | #EDEFED | #E1E6E8 | 0.884 0.912 0.947 | 3.04  |
| W unit 3         | centre6 | top    | 42.0-48.0 | #E7EBED | #DAE1E7 | 0.875 0.906 0.944 | 3.13  |
| TK pin 3 [W\|C]  | inset   | wall   | 48.5-50.5 | #4A4A4A | #575E63 | 0.112 0.130 0.147 | 7.98  |
| TK pin 3 [W\|C]  | inset   | top    | 48.5-50.5 | #444345 | #4E565C | 0.095 0.111 0.128 | 7.81  |
| C unit 1         | centre6 | wall   | 51.0-57.0 | #3C82D2 | #3F86C0 | 0.059 0.278 0.623 | 3.38  |
| C unit 1         | centre6 | top    | 51.0-57.0 | #3B81C1 | #3C80BD | 0.057 0.261 0.605 | 0.43  |
| TK pin 3 [C\|M]  | inset   | wall   | 57.5-59.5 | #4A4A4A | #59535E | 0.117 0.101 0.132 | 7.83  |
| TK pin 3 [C\|M]  | inset   | top    | 57.5-59.5 | #444345 | #504B57 | 0.100 0.085 0.114 | 6.78  |
| M unit 1         | centre6 | wall   | 60.0-66.0 | #A8467A | #A6497C | 0.448 0.076 0.236 | 0.71  |
| M unit 1         | centre6 | top    | 60.0-66.0 | #9E467A | #9D4779 | 0.421 0.075 0.228 | 0.30  |
| TK pin 3 [M\|Y]  | inset   | wall   | 66.5-68.5 | #4A4A4A | #69584F | 0.165 0.113 0.093 | 10.60 |
| TK pin 3 [M\|Y]  | inset   | top    | 66.5-68.5 | #444345 | #5F5049 | 0.143 0.095 0.078 | 9.57  |
| Y unit 1         | centre6 | wall   | 69.0-75.0 | #EEBD47 | #C3B747 | 0.641 0.547 0.074 | 10.70 |
| Y unit 1         | centre6 | top    | 69.0-75.0 | #BCB645 | #BAB147 | 0.618 0.525 0.074 | 1.73  |
| TK block         | centre6 | wall   | 79.5-85.5 | #4A4A4A | #5C5D5A | 0.126 0.127 0.122 | 7.06  |
| TK block         | centre6 | top    | 79.5-85.5 | #444345 | #535654 | 0.109 0.111 0.106 | 7.20  |
