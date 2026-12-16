# Photo session Dec 2026: pre-registration of the predicted signs and the decision rule

Committed before any photo of this session exists (stage 2 plan, section 4 and step S7; `project/research/stage2-plan-2026-12-16.md`). Question: do light leaks from the top and the back of the card change the readings of its translucent cells by enough to matter, so that the printed card gets a back skin, a top cap, both, or neither? Background: `project/research/repeatability-diagnosis-2026-12.md`, cause 2.

Honest evaluation: the Dec 13 card is opened development data. Nothing is fitted or scored here: no predictor is evaluated, the signs below come from the physics, and the rule and its threshold are fixed here, not tuned on the photos. No colour values appear in this file.

## What is measured

A session is one camera position and one lighting. In each of k = 4 sessions the same card, framing and lighting are photographed three ways (`protocol.md`): `normal` (front-lit, nothing added), `back` (a black occluder against the back of the card) and `top` (a black occluder lying on its top face). The quantity is `rel`, the frozen intake's reading of a cell relative to its own black and white strips (`(raw - K) / (W - K)` per channel, `REL_DEFINITION` in `app/src/lib/benchmark/targets.ts`). The change of a cell under an occluder is, per session, `delta = rel(occluded) - rel(normal)`, paired within the session, so the session's camera and lighting cancel.

## Predicted signs (derived from the physics, not fitted)

Light that enters through the top or the back of a translucent cell scatters inside it and leaves through the front face. The front reading is therefore the front-lit reading plus a non-negative leak term; the leak term grows with the light arriving at the top and back. The diagnosis gives the share of the reading that depends on this light (elasticity, `d ln reading / d ln leak light`): +0.57 for a pure C, M or Y cell, +0.15 for a CMY mix, +0.04 for a cell with white. These numbers come from the lead's brief for S7; the repo copy of the diagnosis states the mechanism but not the numbers. A black occluder removes (to first order) the light that arrives at the covered side and adds none, so the leak term can only fall:

| Cell type (Dec 13 card)        | Cells              | Predicted change of rel when back or top light is blocked                                                                                                                                       | Predicted size order (median dE00) |
| ------------------------------ | ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| Pure C, M or Y                 | 1, 2, 9            | falls in every channel; most in the channels the filament transmits (C: green, blue; M: red, blue; Y: red, green), least in the channel it absorbs (secondary prediction, not part of the rule) | largest                            |
| CMY mixes (no white, no black) | 10, 12, 13, 14, 16 | falls, about a quarter of the pure cells' share (0.15 against 0.57)                                                                                                                             | second                             |
| With white, no black           | 5, 15              | no sign predicted: a white cell leaks about as much as the white strip it is normalised by (0.04), so the leak cancels in `rel` to first order                                                  | third, near zero                   |
| With black                     | 3, 4, 6, 7, 8, 11  | none predicted: black dominates the mix and is opaque (standing rules), so no leak and no change                                                                                                | near zero                          |

Both occluders have the same predicted sign. No size order between `back` and `top` is predicted (the geometry of the leak paths of a hollow 6 mm card with sparse infill is not modelled here).

Refutation: a significantly positive change of the pure-cell or mix-cell median (rel rises when light is blocked) contradicts the mechanism. It is then not read as a leak, whatever its size (verdict "inconclusive: sign contradicts the physics", outcome undecided), and the cause is looked for in the occluder (reflection onto the front face, a shifted exposure).

## Decision rule (L7)

Translucent cells are the pure and mix cells (8 cells; type from the recipe: black anywhere makes it black, else white anywhere makes it white, else one filament is pure, else mix).

- Size: for each cell the CIE dE00 between its mean normal reading and the same reading plus the mean paired change (rel read as linear-light RGB, each channel clamped to [0, 1], which Lab needs). The leak matters for an occluder if the **median over the translucent cells of this dE00 is at least T/3 = 5/3 = 1.67**, with T = 5 the release target.
- Derivation of T/3: errors add in quadrature, so a nuisance of size at most T/3 raises the total error from T by a factor `sqrt(1 + 1/9) = 1.054`, at most 5.4 % (the MC_SHARE convention, `photonBudget.ts`). A leak at or above T/3 is therefore not negligible; below it, it is.
- Significance (targets-v2 machinery, `app/src/lib/benchmark/targetsV2.ts`): per cell and channel, the weighted mean of the k paired changes with weights `1/(se^2 + tau^2)`, `se` the combined pixel standard error of the two captures, `tau` the pooled between-session scatter of the paired changes over all cells (`pooledTau`, median-consistent, with its degrees of freedom nu). z = mean / combined se; the cell is significant if `z^2 > F(1, nu)` at the level `0.01 / 3` (Bonferroni over the three channels, as `agreement()`), in any channel. The size alone can be inflated by noise (dE00 is not negative), so the leak counts only if **more than half of the translucent cells are significant**; otherwise the verdict is "inconclusive: change not distinguishable from noise".
- Fewer than 2 sessions with both captures, or no readable translucent cell: "inconclusive".
- Outcomes: the verdicts of `back` and `top` combine as: both leak matters: **back skin and top cap**; only `back`: **back skin**; only `top`: **top cap**; both below threshold: **neither**; any inconclusive verdict: **undecided** (reshoot or redesign the occluder; nothing is decided).
- Reported but not part of the rule: per cell type the median dE00, the median change, the numbers of significant falls and rises, and whether the size order follows the table above.

The rule is implemented in `app/src/lib/benchmark/photoSession.ts`. If the code differs from this text, this text rules and the difference is a bug.

## Recorded limitations

- A back skin also changes the true backing relative to the model's mirror backing (the wall slice model assumes a mirror behind the card). The occluder measures how much the leak matters; it does not say that a skin leaves the model unchanged. If the outcome includes a back skin, the model's backing assumption for the skinned card has to be revisited before the skin is adopted.
- A black card is not a printed skin: it blocks the light from behind and is not part of the card (no light is scattered back from it into the cell). The measured change is an estimate of the leak's size, not of the skinned card's reading.
- The occluded captures are still lit from the front and from the sides; the leak through the open sides (and, for `back`, through the top face, and for `top`, through the back) remains. The measured change is a lower bound of the total leak, and a verdict "below threshold" for each occluder alone does not exclude a leak of both together; the rule is stated per occluder as planned.
- The paired difference assumes the occluder does not change the light on the front face: a sheet must not shade it (protocol). A reflection of the occluder is possible in principle; a black matte surface makes it small.
- The significance test treats the cells as independent (they share the session's lighting and the same print), which makes it somewhat generous; the median-share condition and the size threshold are the safeguard.

## The normal captures serve 2B

The four sessions' normal captures (4 photos each) are the k = 4 independent capture sets for the calibrated arm of 2B (stage 2 plan, section 4: "k = 4 independent sessions (camera repositioned and relit), each the protocol's normal photo count"). The intake writes them as `captureSets` (one per session) with the photo sha256 values; this session also informs `MAX_PHOTOS` (3 or 4; 4 normal photos per session allow both) and the choice of the card design for the frozen configuration.

## What is committed afterwards

The intake's `rel.json` (per-capture per-cell rel with the photo sha256 values and the sha256 prefix of each original), `decision.json` and `decision.md`, with the measurement-ledger entry. No photo, no DNG (the repo takes no more photos).
