# Card detector on back-lit photos (Dec 15): diagnosis and an unfinished fix

Maia's card photos APC_0056-0060 are good photos, taken with light from behind. The calibration must handle them. After the lighting-check fix (main 406625e), the detector still fails on three of them:

- **APC_0057 and APC_0059:** the outline is fitted wrong, then refused by the strip-end test.
- **APC_0058:** taken at about 60 degrees with the card ends out of focus; only 81 % of strip edges are found. At that angle the cells' colour is not the straight-on colour the model predicts, so this photo should not be used for calibration even when detected.

Nothing from this work is on main. The experiment is `card-detector-ends.patch` (against 406625e).

## What the photos show

Luma profiles along the strip centres, from 8 mm above the face to 8 mm below it (`profiles-main-fit.png`, with the outline main fits; v = 0 is the fitted top, v = 20 the foot).

- **Black strips:** outward from the face, the first edge is the face's own end. Beyond it lies the top face (seen from above, lit about 3x the face), then the background. Black is opaque, so its face is plain up to its end.
- **White strips at the top:** the last 1 to 1.5 mm of the face is brighter. This is the solid top shell layers behind the translucent wall (5 layers of 0.2 mm). Beyond it, the top face can be lighter or darker than the face.
- **White strips at the foot:** the face darkens steeply in its last millimetre (the foot shades it), then drops sharply into the black foot. That drop is the largest contrast along the strip.
- **What main does wrong:** at each end it takes the edge nearest its current estimate. It expects a white strip to get darker going out of the face. With light from behind, the top faces are lighter, so the white probes take the far edge of the top face. In APC_0059 the outline includes the top faces. In APC_0057 the top is about 1.7 mm high.

## What was tried (all in the patch)

1. **First edge out of the face:**
   - At the end away from the foot: black strips, either sign.
   - At the foot: white strips, the strongest darkening.
   - The rule is used only once the probe is sure to lie on its strip (boundary window + probe offset < half the black strip's width); the coarse stages keep the nearest edge.
   - Result: APC_0056, 0057, 0059 and 0060 were all fitted correctly in one run, checked against the profiles (`profiles-wip-fit.png`). A later run of the same design misfit APC_0060 by about 3 mm, and the difference was not found.
2. **Row-boundary probes** at v = h / 2, along the middle of every cell column. The row boundary is a plain colour change with no other edge for a cell height around it, so it anchors the height from inside the face.
   - A bug created them 18 times over. With the bug they fixed the synthetic back-lit scenes. Without it they barely act: see point 3.
3. **Robust scale:** `alignStage` computes the Tukey scale as the MAD about the median of a probe group, but weights residuals about zero.
   - A group that agrees on one offset (the fit is off by 1 mm) has a tiny MAD, so all its probes are rejected as outliers and the fit never moves.
   - Taking the MAD about zero (the usual IRLS residual scale) fixes that, but then other scenes are refused.
   - This is the first thing to settle in a redesign.
4. **Synthetic scenes:** `tests/helpers/cardScene.ts` gets `topFace`, `shellGlow` and `footShade` options (in the patch).
   - On main, 4 of 13 such scenes are accepted with an end off by more than the 0.9 mm tolerance (unsafe), and 6 are refused.
   - The best variant had 2 unsafe and 5 refused, but it broke APC_0060.

## Next (needs a planned design, not more tuning)

- **Choose a formulation** for the card's height that does not depend on what lies beyond the face. Candidates:
  - the row boundary with a residual scale that is right for IRLS;
  - a model of the visible top face and foot (the card's 3D shape under a pinhole camera).
- **Score it on two sets:**
  - the synthetic scenes, with unsafe acceptances and refusals counted separately;
  - all five photos, each fit checked against its profiles.
- **No new failures:** the existing slow suite (`cardDetect.slow.test.ts`) must still pass, including `blur 2 px`, which one variant broke.
