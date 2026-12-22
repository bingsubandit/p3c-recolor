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

Run once: `sim.yml` run 51127677831 at dd477af4 (artifacts expire after 14 days).

| Layout | Scenes | Correct | Refused | Wrong but accepted | 95 % upper bound of wrong |
| ------ | ------ | ------- | ------- | ------------------ | ------------------------- |
| 2x3    | 200    | 199     | 1       | 0                  | 1.5 %                     |
| 2x5    | 200    | 200     | 0       | 0                  | 1.5 %                     |
| 2x7    | 200    | 200     | 0       | 0                  | 1.5 %                     |
| 3x5    | 200    | 199     | 1       | 0                  | 1.5 %                     |
| 1x3    | 200    | 136     | 63      | 1                  | 2.3 %                     |
| All    | 1000   | 934     | 65      | 1                  | 0.5 %                     |

**The rule (zero wrong-but-accepted) is not met: one case.** 1x3, scene 1 (seed 83130001, roll 90, paper background),
worst corner 0.906 mm against the limit of 0.9 mm, no quality block: a slightly misplaced fit, not a column shift or a
turned copy. Among multi-row layouts: 0 of 800 (upper bound 0.4 %).

Refusals: 64 of the 65 are "the strips change along their length" (63 of them on 1x3), one 1x3 refusal is the
required share of strip edges. The foot rule refused nothing. The strip-order block appeared on no accepted
detection; three correct detections had another quality block (unreadable cells twice on 1x3, reference once on 3x5).

Nothing was changed after the run.

## Three mixes as 1x3 or 2x2: pre-registration (written before the run)

Question: 1x3 was refused in 63 of 200 scenes above. Should a swatch of 3 mixes be a 2x2 card with one empty cell?

- Script `app/sims/swatch_3mix.sim.ts`, run once through `sim.yml` from branch `sim-swatch-3mix`, synthetic scenes
  only, one job per layout and a merge job that applies the rule.
- Layouts: 1x3 (3 cells) and 2x2 (3 cells, one empty), 200 scenes each.
- Seeds 84,000,000 + rows x 100,000 + cols x 10,000 + i, i = 0 to 199: 84,130,000 to 84,130,199 for 1x3 and
  84,220,000 to 84,220,199 for 2x2 (not used before; the two samples are independent).
- Card: `arrangeGrid` then `planCardGrid`, the calls `planSwatch` makes, with the first three card mixes. The planner
  puts them as two cells in the top row and one at bottom left; the empty cell is bottom right.
- Empty cell: the printed card fills it with the base filament (the black of the strips and the foot), and it is never
  measured. The scenes draw it in the scene's black strip colour (a new `blank` option of the scene generator; the
  runs above drew empty cells mid grey). The lighting, shading, glow and top face apply to it as to the rest.
- Scene generator and settings otherwise as in `odd_columns.sim.ts`, including the rule that cards under four columns
  are drawn smaller (factor 0.83 for 1x3, 0.67 for 2x2). Both layouts have 10 mm cells.
- Correct: every returned corner within 0.9 mm on the card (worst corner); a turned or shifted copy is wrong.
- Rule: change the swatch to 2x2 only if 2x2 has zero wrong-but-accepted detections, and its refusal share is lower
  than 1x3's with the two-sided 95 % interval of the difference (Newcombe 1998, score method for independent
  proportions) excluding 0. Correct detections with a quality block are reported, not part of the rule. No tuning on
  the result; no rerun with these seeds after any change.

## Three mixes as 1x3 or 2x2: result

Run once: `sim.yml` run 51155250963 at ec185487 (artifacts expire after 14 days).

| Layout | Scenes | Correct | Refused | Wrong but accepted | Correct with a quality block |
| ------ | ------ | ------- | ------- | ------------------ | ---------------------------- |
| 1x3    | 200    | 148     | 52      | 0                  | 0                            |
| 2x2    | 200    | 197     | 2       | 1                  | 3                            |

Refusal share of 2x2 minus 1x3: -25.0 points, two-sided 95 % interval -31.5 to -18.9.

**The rule is not met (2x2 has one wrong-but-accepted detection), so the swatch keeps 1x3.** The case is scene 142
(seed 84220142, roll 180, dark background), worst corner 46 mm: a turned or shifted copy, not a small misfit. The
measurement put a "no usable reference" block on it, which the rule did not count. 1x3 refusals were again mostly
"the strips change along their length" (52). Nothing was changed after the run.
