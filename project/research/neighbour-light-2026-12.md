# Does a card cell's light cross into the black strip beside it? (Dec 30 2026)

Question (lead): the renderer's model has solid yellow, beside a black strip, reading its red channel well under the
plastic's value. If real, the calibration card reads yellow wrong.

**Already known** ([evidence index](../evidence-index.md)): neighbour light is large in the 3D study of plate v3
([lateral-leakage](lateral-leakage.md)); bleed coupon A measured it only on thin white pins, weakly; the card's 3.5 mm
margin and `W_BLEED` 1.01 come from that. Nothing measured it on a yellow cell or a card's black side.

## Test, and predictions written before any photo was measured

Edge-to-middle profile across every colour cell (`neighbour-light-2026-12/profiles.py`, which defines the figure A).
Each cell has a white strip on one side and black on the other. Opened photos only: the Dec 13 card (4) and the job 1
cards (A and B, 5 each). The model is `tools/cardrender/cardtrace.c` (checked against Mitsuba), homogenised recipes,
in two depths: the whole 6 mm solid, as the renderer has it, and only the 1.26 mm of the three wall loops.

| predicted A (positive: brighter beside white)  | 6 mm solid | wall only |
| ---------------------------------------------- | ---------- | --------- |
| solid yellow, red                              | 0.27       | 0.13      |
| solid yellow, green                            | 0.16       | 0.10      |
| yellow 30 / white 70 (card A), red             | 0.09       | 0.04      |
| yellow 45 / white 55 (card B), red             | 0.11       | 0.04      |
| median over 76 cell-channels (n at least 0.15) | 0.026      | 0.021     |
| 90th percentile                                | 0.130      | 0.081     |

**Read as** (fixed now): **confirmed** if solid yellow's red A is at least 0.065 and positive in all 4 photos, and over
all cell-channels measured A on the wall model's has a slope of at least 0.5 and a correlation of at least 0.5.
**Refuted** if solid yellow's red A is under 0.03 and the slope under 0.25. Otherwise **cannot tell**. The slope against
each depth says which geometry holds.
