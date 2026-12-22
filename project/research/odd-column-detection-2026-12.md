# Card detection on odd numbers of columns (December 2026)

## Problem

A card with an odd number of columns has a black strip at one end and a white strip at the other. The detector
searched each line direction once (directions folded to 0 to 180 degrees), so for about half of all rolls the true
pose was never a candidate, and a copy shifted by one column and turned by half a turn was accepted. Development
study (32 synthetic scenes per layout): 2x3, 2x5, 2x7 and 3x5 cards had wrong corners accepted in 54 of 128 scenes,
1x3 in 11 of 32, 2x8 in 0 of 32.

## Change

- Layouts whose strips are not half-turn symmetric: both senses of every direction are searched with the foot at
  the bottom, so the strips set the orientation. The required share of strip edges also counts half-turn copies.
  A foot that clearly contradicts the strips refuses the detection.
- The strip-order check runs on the corners that are returned.
- The measurement blocks when the black strips read brighter than the white ones (hand-placed corners too).
- New plans have at least two columns; one-column cards are marked by hand.

## Development data (not evidence)

The study's seeds (51,000,000 range), its no-white scenes (61,000,000 range) and the scenes of
`cardDetect.slow.test.ts` were used to find and shape the change. Nothing measured on them confirms it.

## Pre-registered confirmation (written before the run)

- Script `app/sims/odd_columns.sim.ts`, run once through `sim.yml` from branch `sim-odd-columns`, synthetic scenes
  only, one job per layout.
- Layouts 2x3, 2x5, 2x7, 3x5, 1x3; 200 scenes each.
- Seeds 83,000,000 + rows x 100,000 + cols x 10,000 + i, i = 0 to 199 (not used before).
- Scene settings as in the study: roll 0, 90, 180, 270 degrees in turn, every other group of four with up to 15
  degrees added; yaw up to 20 and pitch up to 15 degrees; paper, table, busy or dark background; light gradient,
  blur, noise, shading along the card; half JPEG compressed; a quarter back-lit with a top face, glow and foot shade;
  multi-row cards one cell short in every other group of eight; cards under four columns drawn smaller so that their
  height stays in the frame.
- Correct: every returned corner within 0.9 mm on the card (worst corner).
- Rule: zero wrong-but-accepted detections. Reported per layout and pooled with the one-sided 95 % Clopper-Pearson
  upper bound. The refusal share is reported. No tuning on the result; a rerun after any change needs new seeds.

## Result

Pending.
