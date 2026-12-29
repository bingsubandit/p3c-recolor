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
