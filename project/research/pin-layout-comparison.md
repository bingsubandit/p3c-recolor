# Pin layout comparison: 'alternate' vs 'pairs' (calibration plate v3, separate pieces)

> Superseded by the calibration card for new calibrations ([tracker](../tracker.md)). A layout study for plate v3, kept for history.

Harness: `app/scripts/pin_layout_comparison.ts` (quick version in `app/tests/helpers/pinLayoutComparison.test.ts`). WS6 renderer, piece A (11 units, 22-unit plate), 4 seeds, 1600 px wide, 4000 photons, SEAM_INSET 1 mm. Metric: dE00 between the normalised readings (box mean divided by the interpolated same-colour pin reference, then compared with the truth) and the noise-free truth. "ends" = the two outermost units of the piece. Conditions: horizontal gradient 0 (noise + JPEG), 1 and 2 %/10 mm; vertical gradient; glare on roofs and tops; click noise 1.5 px; all combined.

Layouts: **alternate** (K W K W ... along the piece, pin 1.1 mm, piece 129.9 mm); **pairs** (K+W in every gap) at the same 1.1 mm pin (piece 143.1 mm, does not fit the 130 mm limit) and shrunk to 0.55 mm pins (piece 129.9 mm).

| layout                              | condition               | all med | all p90 | ends med | ends p90 | px unit | px pin | piece mm | extrap |
| ----------------------------------- | ----------------------- | ------- | ------- | -------- | -------- | ------- | ------ | -------- | ------ |
| alternate (pin 1.1 mm)              | clean                   | 0.000   | 0.000   | 0.000    | 0.000    | 1404    | 201    | 129.9    | 0.18   |
| alternate (pin 1.1 mm)              | noise + JPEG            | 0.293   | 0.740   | 0.162    | 0.442    | 1404    | 201    | 129.9    | 0.18   |
| alternate (pin 1.1 mm)              | gradient 1 %/10 mm      | 0.292   | 0.805   | 0.182    | 0.718    | 1404    | 201    | 129.9    | 0.18   |
| alternate (pin 1.1 mm)              | gradient 2 %/10 mm      | 0.328   | 0.909   | 0.243    | 0.909    | 1404    | 201    | 129.9    | 0.18   |
| alternate (pin 1.1 mm)              | vertical gradient       | 0.301   | 0.748   | 0.201    | 0.523    | 1404    | 201    | 129.9    | 0.18   |
| alternate (pin 1.1 mm)              | glare on roofs and tops | 0.271   | 0.722   | 0.137    | 0.387    | 1404    | 201    | 129.9    | 0.18   |
| alternate (pin 1.1 mm)              | click noise 1.5 px      | 0.400   | 6.296   | 0.191    | 0.631    | 1429    | 205    | 129.9    | 0.18   |
| alternate (pin 1.1 mm)              | combined                | 0.317   | 0.903   | 0.271    | 0.859    | 1430    | 205    | 129.9    | 0.18   |
| pairs (pin 1.1 mm, 141.9 mm piece)  | clean                   | 0.000   | 0.000   | 0.000    | 0.000    | 1172    | 168    | 143.1    | 0.00   |
| pairs (pin 1.1 mm, 141.9 mm piece)  | noise + JPEG            | 0.336   | 0.670   | 0.247    | 0.636    | 1172    | 168    | 143.1    | 0.00   |
| pairs (pin 1.1 mm, 141.9 mm piece)  | gradient 1 %/10 mm      | 0.322   | 0.802   | 0.278    | 0.634    | 1172    | 168    | 143.1    | 0.00   |
| pairs (pin 1.1 mm, 141.9 mm piece)  | gradient 2 %/10 mm      | 0.355   | 0.783   | 0.355    | 0.664    | 1172    | 168    | 143.1    | 0.00   |
| pairs (pin 1.1 mm, 141.9 mm piece)  | vertical gradient       | 0.288   | 0.651   | 0.249    | 0.536    | 1172    | 168    | 143.1    | 0.00   |
| pairs (pin 1.1 mm, 141.9 mm piece)  | glare on roofs and tops | 0.305   | 0.670   | 0.209    | 0.569    | 1172    | 168    | 143.1    | 0.00   |
| pairs (pin 1.1 mm, 141.9 mm piece)  | click noise 1.5 px      | 0.459   | 29.207  | 0.252    | 0.795    | 1184    | 170    | 143.1    | 0.00   |
| pairs (pin 1.1 mm, 141.9 mm piece)  | combined                | 0.343   | 1.282   | 0.219    | 0.657    | 1183    | 170    | 143.1    | 0.00   |
| pairs (pin 0.55 mm, 128.7 mm piece) | clean                   | 0.000   | 0.000   | 0.000    | 0.000    | 1404    | 82     | 129.9    | 0.00   |
| pairs (pin 0.55 mm, 128.7 mm piece) | noise + JPEG            | 0.362   | 0.734   | 0.370    | 0.729    | 1404    | 82     | 129.9    | 0.00   |
| pairs (pin 0.55 mm, 128.7 mm piece) | gradient 1 %/10 mm      | 0.350   | 0.810   | 0.460    | 0.994    | 1404    | 82     | 129.9    | 0.00   |
| pairs (pin 0.55 mm, 128.7 mm piece) | gradient 2 %/10 mm      | 0.409   | 0.853   | 0.491    | 0.900    | 1404    | 82     | 129.9    | 0.00   |
| pairs (pin 0.55 mm, 128.7 mm piece) | vertical gradient       | 0.336   | 0.806   | 0.346    | 0.928    | 1404    | 82     | 129.9    | 0.00   |
| pairs (pin 0.55 mm, 128.7 mm piece) | glare on roofs and tops | 0.322   | 0.696   | 0.354    | 0.697    | 1404    | 82     | 129.9    | 0.00   |
| pairs (pin 0.55 mm, 128.7 mm piece) | click noise 1.5 px      | 1.313   | 73.715  | 0.457    | 7.192    | 1429    | 85     | 129.9    | 0.00   |
| pairs (pin 0.55 mm, 128.7 mm piece) | combined                | 0.556   | 40.926  | 0.476    | 0.873    | 1430    | 85     | 129.9    | 0.00   |

(clean rows are the renderer round trip, about 1e-5.)

## Reading

- With noise only, median dE00 is 0.29 (alternate) vs 0.34 (pairs 1.1) vs 0.36 (pairs 0.55). Under horizontal gradients the p90 is 0.8-0.9 for all layouts; pairs 1.1 is slightly better at the ends (0.63-0.66 vs 0.72-0.91 p90), because alternate extrapolates at piece ends (18 % of references) while pairs always has both colours adjacent. The difference is a few tenths of a dE00 and within seed noise.
- The gradient costs little in every layout (2 %/10 mm adds about 0.03-0.05 to the median).
- Pixel counts: unit boxes 1404 vs 1172 (pairs 1.1) vs 1404 (pairs 0.55); pin boxes 201 vs 168 vs 82. The shrunk-pairs pins have 2.4x fewer pixels and the worst click-noise tails (p90 7 dE at the ends, 41-74 over all in the combined and click conditions).
- Pairs at a usable 1.1 mm needs 141.9 mm of pins and gaps (143.1 mm piece); to fit 130 mm the pins must shrink to about 0.55 mm (or 11 units become 10).

## Decision

Default is **'alternate'**: the pairs layout is not better beyond noise at equal pin width, does not fit 130 mm at that width, and has fewer pin pixels when shrunk. The `pinLayout: 'pairs'` option remains in `PlateGeometry` and the generator (`PIN_LAYOUT=pairs`) for pieces with 10 units.

## Seam inset (WS2 kernel)

Skin 0.42 mm over a K|W backing, 0.6 mm sample window at distance d from the seam (dE00 versus the far-field reading, 40000 photons): Y95K5 on the K half 0.91 at d=0 and 0.84 for d>=0.5; on the W half 0.57-0.60; K10W90 on K 1.03 -> 1.00, on W 0.75 at d=0, 0.79 at 0.5, 0.85-0.86 from 1 mm. Differences beyond 0.5 mm are within the kernel noise (about 0.1), so lateral bleed is not resolvable above the floor. Inset kept at 1 mm (the minimum requested).

## Information argument

Pin-referenced normalisation replaces the old per-row black base and K/W reference units. Every unit now has same-colour K and W pin references within 5 mm, and the K and W backings sit side by side at the same height, so a unit's two backings are read in one photo with one set of lighting. The qualitatively unchanged parts are the number of independent recipe/backing measurements per photo; what is lost is the stand-alone K and W bare-core patches per piece (replaced by the pins and solo units), and the horizontal gradient is now estimated, not cancelled, which costs a few hundredths to tenths dE00 as above. Pieces are photographed separately, which adds one nuisance set per photo (the fitv2 conflation of the two F photos sharing one per-photo nuisance should be separated).
