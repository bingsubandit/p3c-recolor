# Five mixes on upward faces (3B.3), Dec 27

Owner approved ("Build five mixes"). Follows [the angle bands note](s3b-bands-2026-12-25.md): the preview jumped at 22.5 and 67.5 degrees, where the model predicts a jump and the print switches mixes. **Nothing here is proven on a printed slope.** All numbers are model numbers on development data; nothing was fitted on them, but the flat rule below was chosen after seeing them.

## Rule

- Design angles 0, 22.5, 45, 67.5 and 90 degrees (90 is the wall mix R); a face takes the nearest, an edge belongs above (tolerance 0.1 degrees). A face exactly at an 8:12 roof (33.69 degrees) takes the 45 degree mix, 0.04 degrees above the limit; test noise at the four edges flips faces between the two neighbouring mixes, as it does at any edge. No special case.
- Flat faces keep the mix of before (nearest to R's wall seen flat). Flat tops are the only band with measurements on prints and the most visible faces, so their colour is not traded for a smaller step (lead, after seeing development numbers). It also makes the flat mix independent of whether the model has slopes.
- 22.5, 45 and 67.5 are chosen together, with flat and wall fixed: among sequences whose expected error at each angle is within 0.43 dE00 (engine noise) of the best mix there, the smallest largest step (`app/src/lib/slopeChoice.ts`).
- Error model, two inputs: median error 5 dE00 per mix, correlation length 0.5 in the share of material that differs. From the flat tops print (9 pairs, length 0.30 to 0.80; development data, tiles, not slopes).
- Bambu Studio's limit of 64 mixed slots: every colour first gets the three mixes of before (flat, 45 nearest, R), then the five where they fit, largest gain first. A face of a mix that got no slot takes the nearest design angle that has one. A model that fitted before therefore gets at least exactly the old three.
- Preview only: a value at 15 degrees between flat and 30 (the mix choice uses 0, 30, 60, 90). Baked for both shipped sets; custom sets compute it behind the preview.

## Measured

Every ninth mix of the table (104), largest step between neighbouring bands, dE00, before to after:

| set     | median     | p90         | expected error, median | mean         |
| ------- | ---------- | ----------- | ---------------------- | ------------ |
| generic | 6.1 to 3.5 | 9.8 to 5.2  | 4.2 to 4.0             | 4.38 to 4.20 |
| legacy  | 6.2 to 3.7 | 11.0 to 7.8 | 4.5 to 4.3             | 4.81 to 4.59 |

The earlier research figure of about 2.9 was for a rule that also chose the flat mix.

Lighthouse red, largest step: generic 11.0 to 5.7, legacy 11.6 to 6.6, calibrated synthetic set 14.2 to 8.5 (its green 9.4 to 3.7).

Example models, per colour: the expected error averaged over 0 to 90 degrees rose by at most 0.2. At single design angles four cases of the generic set rose by up to 0.42 with the chooser's own 256 draws (0.5 to 0.6 with 200 independent draws): green #3FA535 and #20B040 at 45, #2E9E44 at 45, #A6DDAF at 22.5. Band cases further from the model colour than the old mix at the same angle: 18 (generic) and 13 (legacy), up to 2.5 dE00 (grey #8C8A87 at 45: 2.0 to 4.5, while its expected error to the wall fell from 7.8 to 7.1). The aim of the mix is R's wall, not the model colour.

15 degree value, direct engine against interpolation, median / p90 dE00 (pass: 0.8 / 1.5):

| set     | 10 deg                             | 15 deg                    | 22.5 deg                  |
| ------- | ---------------------------------- | ------------------------- | ------------------------- |
| generic | 0.51 / 1.34 (without: 0.59 / 2.15) | 0.59 / 1.12 (0.61 / 1.56) | 0.62 / 1.06 (0.60 / 1.17) |
| legacy  | 0.44 / 1.19 (0.55 / 1.99)          | 0.46 / 0.85 (0.71 / 1.56) | 0.59 / 1.00 (0.66 / 1.08) |

`bambu-studio-cli` slices, before to after (tool changes unchanged, two more slots): lighthouse 6 h 11 to 6 h 13, 1333 changes; sphere 1 h 52 to 1 h 52, 540; faceted house 2 h 50 to 2 h 42, 476. A red wedge at 0, 22.5, 45 and 67.5 degrees prints its band's mix: magenta/yellow near the face 80/20, 72/28, 70/30, 60/40 for planned 80/20, 75/25, 70/30, 60/40.

500k-triangle model, headless Chromium with software GL, 10 runs: load 4.4 to 4.6 s median, 10.9 to 10.8 frames per second (no difference beyond the run spread).

Export wait on a new custom set (lighthouse, export pressed 14 s after the estimate ended, headless Chromium on a shared 4-core box): old 144, 226 and 167 s; new 162 and 163 s. No longer than before (the same candidates are computed). One further run under load 12 is discarded.

## Limits

- No slope has been printed in these mixes.
- Mixes with black measured only about a third of the predicted difference (3 pairs on the flat tops print).
- Flat tiles are the only measured transfer; slopes are an assumption.
