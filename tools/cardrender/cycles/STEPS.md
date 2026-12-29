# Plan of the Dec 29 evaluation, steps 0 to 2: predictions first, results after

Plan and pass / stop lines: [evaluation](../../../project/research/rendered-photos-evaluation-2026-12-29.md), section 5.
Opened development photos only. Each block of predictions is committed before the run it speaks of.

## Step 0, predictions (written before `render/lamps.py` was run)

The bug, checked first (6 mm white slab under even light, green): exact smooth 0.875; Cycles MULTI_GGX 0.876 (alpha
0.1), 0.894 (0.4); Mitsuba Beckmann 0.2, which the lamp fit used, 0.717. Confirmed.

The renders are those of the evaluation (run 52589184382: whole card, one picture per lamp, alpha 0.1 and 0.4). No new
render: a change of lamps is arithmetic. The fit is `lightfit.fit` as it was (paper, strips weighted together as much
as the paper, smoothing chosen on left-out paper); only the strips' rows are now rendered responses.

How the lines are read (fixed now): each of the four white strips is left out in turn; its number is render / photo,
green, on the whole-card picture (the right strip also on the fine crop). A roughness passes if all four are within
0.95 to 1.05. The step passes if a roughness in the range passes; stop if at both roughnesses a left-out strip is above
1.15.

| #   | prediction                                                                                          |
| --- | --------------------------------------------------------------------------------------------------- |
| 0a  | control: the scene's own lamps on the part scene give 1.30, 0.81, 1.04, 1.05 within 0.02            |
| 0b  | alpha 0.1: left-out right strip 0.95 to 1.10, the others 0.85 to 1.15 (pass uncertain; no stop)     |
| 0c  | alpha 0.4: left-out right strip 0.85 to 1.10, the others 0.80 to 1.20                                |
| 0d  | the right end's readings against the photo stay 3 to 9 dE00 (the plastics' share does not go away)   |

## Step 0, result: **not passed; stop line not reached**

`render/lamps.py`, green, render / photo on the strip left out of the fit:

| roughness | white 1   | white 2 | white 3   | white 4 (right) | all four in 0.95 to 1.05 |
| --------- | --------- | ------- | --------- | --------------- | ------------------------ |
| 0.1       | **0.877** | 1.084   | **0.907** | 1.031           | no                       |
| 0.4       | 1.047     | 0.988   | 1.029     | **0.896**       | no                       |

No left-out strip is above 1.15. The right strip alone (the one the evaluation quotes) is 1.03 at 0.1 and 0.90 at 0.4.
The misses are low, on outer or middle strips; nothing was changed after seeing them. Step 1 uses even light and step 2
drawn lamps, so neither rests on this fit; continued with that said.

- 0a holds: scene's own lamps, part scene: 1.302, 0.812, 1.042, 1.047.
- 0b, 0c, 0d hold. Readings of the right end's cells with the fitted lamps: 3.3 to 8.4 dE00 from the photo, 1.6 to 4.4
  from the rendered plastic's true value (1.6 to 2.7 at roughness 0.1).
- Fitted to all four strips, strips are 0.98 to 1.02, but the right black strip is 0.57 (0.1) / 0.51 (0.4) and the base
  top 2.7 / 1.6 of the photo: the black surfaces stay wrong.
- True value, stated: the exact radiance of an endless smooth 6 mm slab of the recipe under even light, first surface
  reflection included, put through the reader's formula with the white and black slabs (`render/truth.py`).

## Step 1, predictions (written before any reading of these renders was computed)

The common error: median over the 16 cells of dE00 between a cell's reading and its true value, the reading taken from
the mean of the evaluation's 200 drawn lightings (`render/reader.py`, the evaluation's formula; roughness 0.1 / 0.4).

The ladder, each rung the one above with one thing switched off:

| rung | scene                                                                                     | prediction (0.1 / 0.4)     |
| ---- | ----------------------------------------------------------------------------------------- | -------------------------- |
| a    | 200 drawn lightings (existing renders)                                                    | 2.4 / 4.4 again            |
| b    | the room's 48 lamps equal (existing renders)                                              | 1.5 to 3.5 / 2.5 to 5      |
| c    | uniform sky: no lamps, paper or phone (`even.py card`)                                    | 1.0 to 3.0 / 2.0 to 4.0    |
| d    | surface off: flat smooth faces, the interface the true value assumes stays                | 0.5 to 1.5                 |
| e    | coarse picture off: the same at twice the resolution                                      | within 0.3 of d            |
| f    | neighbours off: each plastic alone, endless slab, at the camera's angle (`even.py slabs`) | 0.1 to 0.8                 |
| g    | the same seen along the normal, as the true value is                                      | 0.3 or less (the E1 check) |

The evaluation's order is surface, neighbours, coarse picture; the coarse picture is switched off before the
neighbours here, because a lone slab has no picture detail to resolve. The angle of view is a cause of its own (rung
g). Pass: g within 0.3 dE00 (median and every cell reported), and a to g assigned. Stop: more than 1 dE00 left at g,
or a step of the ladder that no named switch explains.
