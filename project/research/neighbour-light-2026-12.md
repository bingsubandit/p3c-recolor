# Does a card cell's light cross into the black strip beside it? (Dec 30 2026)

Question (lead): the renderer's model has solid yellow, beside a black strip, reading its red channel well under the
plastic's value. If real, the calibration card reads yellow wrong.

**Already known** ([evidence index](../evidence-index.md)): neighbour light is large in the 3D study of plate v3
([lateral-leakage](lateral-leakage.md)); bleed coupon A measured it only on thin white pins, weakly; the card's 3.5 mm
margin and `W_BLEED` 1.01 come from that. Nothing measured it on a yellow cell or a card's black side.

## Test, and predictions written before any photo was measured

Edge-to-middle profile across every colour cell (`neighbour-light-2026-12/profiles.py`, which defines the figure A).
Each cell has a white strip on one side and black on the other. Opened photos only: the Dec 13 card (4) and the job 1
cards (A and B, 5 each). The model is `tools/cardrender/cardtrace.c` (checked against Mitsuba; deleted since, at commit b94b61d1), homogenised recipes,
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

## Result: cannot tell by the written line, yellow itself as predicted by the solid model

The photos (A, median over each card's photos; `neighbour-light-2026-12/photos.json`, `report.py`):

- **Solid yellow, red: 0.275** (sd 0.007, positive in all 4; solid model 0.271, wall 0.129); green 0.21 (0.16, 0.10).
  The yellow half of "confirmed" is met.
- **All 76 cell-channels:** slope 1.83 and correlation **0.496** against the wall model (line: 0.5 and 0.5, so the
  pattern half is missed, by 0.004); slope 1.07 and correlation 0.53 against the solid model. The line is left as it
  was written: **cannot tell**.
- The photos hold other effects nearly as large: one card cell predicted 0.01 reads -0.18. Dark cells differ by a few
  thousandths of white between their two edges, so camera flare does not explain yellow's 0.29 of white.

**What it would do to solid yellow's reading** (model only, `layouts.json`; the middle of the Dec 13 card's patch, red,
against a yellow and white with no neighbours): 0.88 of it in the solid depth (3.6 dE00), 0.98 in the wall depth
(0.5 dE00). Green and blue move under 4 %. The photos' edges favour the solid depth, but no photo measures this middle
figure: they read 1.11 times even the neighbour-free model, so the absolute red is not explained by it.

**Removing it.** The black strip beside the cell is only about a third (solid: 1.2 of 3.6 dE00); white in its place, or
a cell 3 mm wider on each side (1.1 dE00), leaves most of it, which comes from the other cells and strips around.
Proposed, nothing built: the fit's forward model predicts each patch with its neighbours (the tracer above), not as an
endless slab; validated on a new print holding the same yellow alone and in a card. Flat-top photos were not examined.
