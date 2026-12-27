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

## Amendment (pre-data), Dec 17 2026: the leak threshold

Written and committed before any photo of this session, any capture set and any job 1 photo exists (this folder holds only this file, `protocol.md` and `sheet-template.csv`). Prompted by the rule audit (`project/research/rule-audit-2026-12-17.md`, row 23 and remedy P3). The audit read no new data: it re-read committed rules and already published figures. This amendment reads no data either. It does not change the predicted signs, the significance machinery, the cell types or the outcome table. Where it differs from the text above, this section rules.

**Old rule.** The leak matters for an occluder if the median over the translucent cells of the size dE00 is at least T/3 = 5/3 = 1.67 (section "Decision rule (L7)", second and third bullets; `LEAK_THRESHOLD = RELEASE_TARGET / 3` in `app/src/lib/benchmark/photoSession.ts`).

**The error.** T/3 is the MC_SHARE budget for a zero-mean nuisance that adds in quadrature: a nuisance of sd at most T/3 raises the error at T by at most 5.4 %. The leak is not such a nuisance. The section "Predicted signs" above says why: the front reading is the front-lit reading plus a non-negative leak term, so in every session the leak raises `rel` of a translucent cell in the same direction. That is a mean shift (a bias). A bias adds linearly: by the triangle inequality a cell whose reading is shifted by delta can have its error raised by up to delta. Read as a linear shift, T/3 accepts an error increase of 33 % at T, six times the project's tolerance; `project/research/s9-part2-design-2026-12-16.md` section 2.3 rejects T/3 for exactly this kind of mean shift.

**Bias or repeatability: both mechanisms exist; the rule tests the bias.**

- **Bias (decides).** The calibration fits a model with a mirror backing and front light only (section "Recorded limitations") to readings that contain the leak. The fitted optics absorb the leak, and their predictions for the walls of a real, closed object (no light from behind) inherit it. The evaluation cards of job 1 have the card's geometry and the same leak, so job 1's scores (B, D) would partly hide this bias. It has to be designed out here or not at all.
- **Repeatability (reported, does not decide).** The light that reaches the back and top of the card changes with the room and the lamp, so the leak also varies between sessions and adds to the spread between calibrations. That contribution is already inside the gate's own spread statistic S_a (`project/research/s9-amend-lmmap-arm-2026-12-17.md` section 3.1), which is computed at S10 from these sessions' normal captures, and the gate (S_a at most 1.5) judges it there. A separate sub-budget here would count it twice. This session also cannot isolate it: the between-session scatter of the paired change mixes leak variation with occluder placement and capture scatter, and no cell type supplies a control at the translucent cells' reading level. It is therefore reported, with its share of the spread gate, as a diagnosis for S10.

**New rule** (replaces the second and third bullets of "Decision rule (L7)"; everything else in that section stands):

- Size: unchanged (per cell, the CIE dE00 between its mean normal reading and the same reading plus the mean paired change; the median over the translucent cells).
- Threshold: the leak matters for an occluder if that median is at least **m_L = T (sqrt(10)/3 - 1) = 0.2705 dE00** (0.27 as declared for m), with T = 5 the release target. This is the S9 margin m (`s9-part2-design-2026-12-16.md` section 2.1): the same 5.4 % tolerance at T, applied linearly because the leak is a mean shift. Stated assumption, the same as for m: a reading shift on the card passes into the prediction error at most one to one. No data sets m_L.
- Why the median over translucent cells is held to the full budget: the leak acts only on those cells, so it is not diluted over the black and white cells. At least half of the affected cells then lose at most 5.4 % at T.
- The sign check, the significance condition (more than half of the translucent cells significant), the "inconclusive" cases and the outcome table are unchanged, in the same order: size below m_L gives "below threshold"; otherwise a rise gives "inconclusive: sign contradicts the physics"; otherwise half or fewer significant gives "inconclusive: change not distinguishable from noise"; otherwise "leak matters".
- A back skin is still not adopted on this verdict alone (first recorded limitation): "back skin" in the outcome means the leak matters and a skin is the candidate fix; the model's backing for the skinned card is revisited before the skin enters config-v1.

**Reported, not part of the rule (added).** Per occluder and cell type: the repeatability statistic V, the median over the cells of the median over the session pairs (s, s') of dE00 between `base + delta_s` and `base + delta_s'` (base the cell's mean normal reading, `delta_s` the session's paired change, both clamped as for the size). It mirrors S_a (pairwise between sessions, medians). It is printed next to its share of the spread gate, 1.5 / 3 = 0.5 (the MC_SHARE convention applied where it is valid: a zero-mean variation against a spread budget). It includes placement and capture scatter, so it is an upper bound of the leak's share. The pooled tau per channel of the translucent and of the other cells is reported with it.

**Consequences, stated before the data.**

- A lower threshold makes "inconclusive: change not distinguishable from noise" more likely when the leak is small: noise inflates the size (dE00 is not negative), so a noise-only median can pass 0.27 without the significance condition. Such an outcome is "undecided" (reshoot or redesign), as before. The physics predicts a large share for pure cells (+0.57), so this is expected to matter only for a small leak.
- The rule is a deterministic function of the committed `rel.json`. If the intake is run before `photoSession.ts` implements this amendment, its `decision.md` has no standing: the decision is recomputed from `rel.json` under this section, and the old-threshold verdict is reported alongside, labelled as superseded.
- Code: `project/research/s9-amend-2b-benefit-2026-12-17.md` section 4 lists the change to `photoSession.ts` and its tests.

## Amendment 2 (pre-data), Dec 23 2026: pinned code, reshoots, and two secondary readings

**Known when this was written.** No photo of this session has reached the project; this folder holds only this file, `protocol.md` and `sheet-template.csv`. The Dec 13 card is opened development data, and the misfits named below are published in `project/research/card-misfit-2026-12.md` (Dec 23). No photo, sealed file or locked set was opened. The leak rule, its threshold, the signs and the outcome table are **unchanged**. Everything new here is descriptive: it changes no product, constant, card design or job 1 arm.

### A2.1 Pinned code

The intake is run from a checkout of commit **5495f58a**, whatever `main` is by then. That fixes the decoder, the detector, the measurement and the rule in one step. If a fault makes a later version necessary, both versions are run, both decisions are reported, and the one of 5495f58a is the registered one.

What changed in this chain since the Dec 17 amendment (91e7b5a5), read from the diffs:

- `photoSession.ts` and `photoSessionFolder.ts`: nothing. The threshold is m_L.
- `cardDetect.ts`: 10d5716f (speed, stated bit for bit) and ccc25e7f (cards with an odd number of columns). This card's strips are symmetric under a half turn (checked with `halfTurnSymmetric`), so it takes the old path.
- `cardMeasure.ts`: a new block for swapped strips, and message texts.
- `DETECTOR_VERSION` and `MEASURE_VERSION` were not raised, in line with the above.
- `planCard()` now makes the material-space design. For this set it gives the same 16 recipes, in the same order and with the same strips, as the design that was printed (compared).

The tests of the session and capture-set code pass at 5495f58a on synthetic photos. The chain was not rerun on the real Dec 13 photos.

### A2.2 Reshoots

The text above says that a refused photo is reshot but not how. A photo taken later has another light, so it cannot be paired with the old session.

- **One accepted photo per session and condition is enough.** The capture is then read from the photos that passed, as the code does.
- **If a whole capture is refused, or reads fewer than 16 cells,** a complete new session of 8 photos is added with the next number (`s5_...`). The incomplete session stays in the folder and is used for whatever it can pair.
- **The only reasons for a new session are the intake's own problem lines** (refused, upside down, cells not readable). The verdict is never a reason. An "undecided" outcome is reported as such; photographing again after it needs a new registration.
- **Capture sets of job 1:** the first four sessions, in number order, whose normal capture reads all 16 cells. If fewer than four do, the lead decides before any calibration is run.

### A2.3 A known limit of the yellow cell

The solid yellow cell was clipped to 0 in its blue channel in all four Dec 13 photos (card-misfit note, sections 1 and 4). If that happens again, this channel cannot fall further when light is blocked, so the measured change of this cell is too small. It is one of the eight translucent cells and makes the verdict slightly less likely to be "leak matters". The rule is not changed for it. The report lists the cells and channels that read at or below 0.

### A2.4 Secondary reading 1: are the misfits of the two grey cells reading noise?

The converged fit misses the two black-and-white cells in opposite directions: cell 3 (15 % black) is predicted too dark, cell 8 (45 % black) too light. The sign was read from the published runs of that note (prediction minus reading in L\*: negative for cell 3 and positive for cell 8 in every Dec 13 photo set that has the cell). Reading noise and black's dose response are both candidates.

- **Statistic.** For each session, the converged fit of `app/sims/card_misfit.sim.ts` with yellow's blue channel released (arm `free 2:2`, all cells fitted, the script's seeds and photon counts) on that session's normal capture. Per grey cell: the signed L\* difference, prediction minus reading. That gives one value per session, four in all.
- **Test.** One-sample t over the sessions (3 degrees of freedom), two-sided at 0.05 over both cells together, so 0.025 per cell (Bonferroni), t = 4.18.
- **Reading.** If the interval of a cell excludes 0 with the sign named above, reading noise is rejected as the explanation of that cell's misfit. If it includes 0, the question stays open; that is not evidence for noise.
- **Sensitivity, stated now.** The interval is 2.09 times the scatter between sessions on each side. A miss of 4 L\* is therefore found only if the sessions scatter by less than 1.9 L\*, a miss of 7 only below 3.3.
- **What it cannot show.** All sessions photograph one print. A persistent miss is a property of this print and this model. It fits a wrong dose response, but also a printed ratio or line width that differs from the plan. Two doses in white cannot tell the shape of a dose curve.
- **Reported beside it, without a model:** per cell, the median dE00 between sessions of the normal reading. This is the reading noise with new light and a new camera position.

### A2.5 Secondary reading 2: does leaked light explain the misfit of the solids?

- **Statistic.** Per session, for cells 1, 2 and 9: the dE00 between the A2.4 prediction and the normal reading, minus the dE00 between the same prediction and the occluded reading. One value per session and occluder. A positive value means that blocking the light brings the reading closer to the model.
- **Test.** One-sample t over the sessions, two-sided at 0.05 over the six cases (three cells, two occluders), Bonferroni.
- **Prediction.** Positive for all three. The solids should read darker without the leak, and the model cannot get as bright as the solid yellow was read.
- **Grey cells.** Cells 3 and 8 should not change under either occluder (black blocks the light; see the sign table). If the registered cell test calls one of them significant, leaked light is a third candidate for its misfit.
- **Limit.** Each occluder is tested alone and the sides stay open, so this is a lower bound. Back reflection in the model can absorb leaked light, so a fit may hide part of it.

### A2.6 When these are run

The normal captures are also the calibration inputs of job 1. A2.4 and A2.5 are therefore run **only after the S10 freeze is committed**, so that nothing seen in them can reach a job 1 arm. The leak decision comes first, as planned. `card_misfit.sim.ts` reads only the Dec 13 capture sets today; it needs an input for the intake's `rel.json` (through `captureSetsFromRel`). That is a change to a diagnosis script, not to a scorer.

### A2.7 MAX_PHOTOS

The section "The normal captures serve 2B" says this session informs `MAX_PHOTOS`, without a rule. There is none: the cap was removed on Dec 15, and each capture set of job 1 uses the four normal photos of its session. These photos therefore do not decide this item; the lead closes it in S8.

## Amendment 3, Dec 24 2026: five photos with a dark cloth exist; the leak question is closed without a measurement

**Known when this was written.** Five RAW photos of the Dec 13 card (APC_0061 to APC_0065) were taken on Dec 23, 19:00:05 to 19:01:03 by the camera clock, and reached the project on Dec 24 at 04:08 UTC. The owner put a black T-shirt behind the card in all five. **The photos existed when this was written; no colour had been read from them.** Seen before writing: file names, exposure data, and a framing check on grey previews (framing, sharpness, cloth, paper). It also noted that the white strips look nearly saturated. No capture set, calibration or prediction of job 1 exists. The Dec 13 readings used below are opened development data. An unpushed draft of the same day (8 photos, 2 lightings) is replaced by this text and was not carried out.

**Why the registered rule cannot be applied.** It needs covered and uncovered photos in the same light, in at least two sessions. There are none, and nothing covers the top. The verdict of the registered rule is "inconclusive" for `back` and for `top`, outcome **undecided**. The threshold (0.27), the signs and the rule are unchanged and unused.

**Decision, made before any reading.**

1. No back skin and no top cap. The calibration card stays as it is.
2. Something dark and matt directly behind the card, with the light in front, becomes part of the photo instructions and of the job 1 photo protocol. Reason: the model has no light from behind. A simulation of the hollow card gives a median change of 0.02 dE00 between a cloth reflecting 4 % and a black back, and 0.27 when the back gets about 3 % of the front's light. No measured size of the leak is claimed.
3. Light from above is **not answered**. It stays a stated limit: an upper estimate by hand is a few dE00 in the top row if the top is lit as strongly as the front.
4. No further photo of this card is asked for, whatever these photos show.
5. This replaces the session plan of the original text and Amendment 2 where they differ. Secondary readings A2.4 and A2.5 are dropped. A2.3 stays.

**Capture sets of job 1.** Three: pair A (0056 + 0060), pair B (0057 + 0059), both from the frozen `targets-v2`, and `cloth1`, all valid photos among 0061 to 0065, combined by the frozen rule. The five are one set because they were taken within 58 seconds without a declared change of light. Detectable benefit 2.84 dE00 (2.72 with four sets, 3.05 with two). 3 arms x 3 sets x 5 seeds = 45 calibrations. The statistics and the choice rule of job 1 are unchanged, with k = 3. Pairs A and B were taken without a cloth and job 1 is photographed with one; this is expected to count against calibration and is reported. The error per set is reported and decides nothing.

**Intake.** Decoder, detector and measurement of commit 5495f58a, with one addition fixed here: if the detector returns the card turned by half a turn, its corners and their covariance are turned back. The decision uses geometry only: in the upright photo the card's first corner must lie above its last. Reason: on synthetic photos the detector takes a cloth darker than the foot for the foot and returns the right outline, turned, without a warning. The addition is tested on synthetic photos, and must leave the four accepted Dec 13 photos bit-identical, before any of the five is decoded.

**A photo is invalid only if** the detector refuses it, or its outline does not lie on the card as seen in the grey preview. A cell is invalid under the frozen guards (clipping, edges, uneven strips), or if it was not normalised by its own black and white strips. Missing paper does not invalidate: the readings use the strips only. Softness is left to the guards. Colour, agreement with Dec 13 or agreement with the model is never a reason.

**The set counts** if the combined valid photos read all 16 cells. If not, job 1 runs with pairs A and B, k = 2, 30 calibrations, detectable benefit 3.05.

**One descriptive comparison, after the job 1 freeze is committed.** Mean L* of the three solids in `cloth1` minus their mean over 0056, 0059 and 0060. Hypothesis: a fall, because light from behind can only add. The simulation gives 1.4, 3.3 and 6.3 L* if the back light on Dec 13 was 10, 25 and 50 % of the front light; that share is unknown. Limit: a fall above 3.9 L* (one-sided 5 %, 2 degrees of freedom, sd 1.15 between those three photos, times sqrt(4/3)).

| Outcome        | What may be said                                                                               | What follows    |
| -------------- | ---------------------------------------------------------------------------------------------- | --------------- |
| Fall above 3.9 | The solids read darker in this setup. Cloth, front light and camera position are not separated | Nothing changes |
| Between        | Not distinguishable from the scatter between photos. Not evidence that there is no leak        | Nothing changes |
| Rise above 3.9 | The change of light or position outweighs any leak                                             | Nothing changes |

## Amendment 4, Dec 24 2026: job 1 photos (before any job 1 card or photo exists)

**Known when this was written.** The intake of `cloth1` (Amendment 3) had stopped with an error on photos without a usable white reference, and all five of those photos had shown the card's other face, which the intake cannot tell. No job 1 card is printed; 30 calibrations are running or queued and none has been scored.

1. **Photos per card: 3.** A clarification: the job 1 design says "MAX_PHOTOS photos per card", and MAX_PHOTOS was 3 when registered (the app's cap was removed later).
2. **No usable white reference.** A photo in which a cell has no reading relative to both of its own strips is an invalid photo: the intake lists it as refused with the reason, and the other photos of the card are combined. It no longer stops with an error. A card with a cell that no accepted photo reads is photographed again.
3. **The other face.** A card photographed from the back is refused and must be retaken; it is never mirrored in software. The check is the likelihood of the cells as laid out against mirrored, predicted from the estimate only, the same for all arms, so it cannot favour one. "Cannot tell" counts as front only if the front mark is visible in the photo, noted by a person who has not seen any reading. Its false alarm rate on synthetic cards is stated here, in a further dated line, before the first job 1 photo. **No job 1 photo is taken or read before this check is in the scorer.**
4. **Order.** The predictions are frozen first. The front mark is added afterwards in the plate build, in the front edge of the foot, without changing any card design value; the plate's print time stays within 4 h 09 m 42 s.

**Amendment 4, part two (Dec 24 2026, later; no job 1 card printed, no job 1 photo taken or read).** The side check of item 3 is in the scorer (`app/src/lib/benchmark/job1Side.ts` calling `lib/calibration/cardSide.ts`, `job1Score.ts`): each accepted photo is judged on the evaluation card's own cells against the estimate's frozen prediction, in the scoring's display space. "Back": refused. "Cannot tell": the sheet's third column (`yes` or `no`: is the FRONT mark visible, noted by a person who has seen no reading) decides; without a note the scorer stops and writes nothing. The app's "I am sure this is the front" override is not used. **False alarm rate**, 4000 synthetic photos per card and face, error sizes from the opened Dec 13 card (estimate median 9.23 dE00 per cell; median standard error of a reading): at those errors no front photo of card A or B was called the back or "cannot tell" (0 of 4000 each, under 0.1 % at 95 %); at twice those errors still none was called the back, and at most 0.03 % "cannot tell". No back photo was called the front; back photos were recognised in at least 99.9 %. The synthetic errors are independent from cell to cell; real errors need not be (`job1Side.test.ts`). The plate now carries the FRONT mark of the user cards, a tab before each foot (`project/test-prints/eval-2b-job1/final/`): plans, layouts, cell and strip geometry, design values and config hash are unchanged; sliced 3 h 56 m 25 s (limit 4 h 09 m 42 s), no support, `check_3mf` OK.

**Amendment 4, part three (Dec 25 2026; no job 1 card printed, no job 1 photo taken or read).** The owner wants no FRONT lettering. It is replaced by one plain rounded tab, 8 x 4 mm, foot height, in the middle of the front edge of each foot: "the side with the small tab is the front". In a photo taken level with the card such a tab shows only as a lip of a few pixels, so it is for the person holding the card and no photo is read by it. Item 3 and part two change accordingly: a photo for which the side check says "cannot tell" is listed as invalid and retaken, like a photo of the back; there is no visual note, the sheet's third column is not read, and nothing is guessed. The false alarm rates of part two stand (the check did not change). Cells, strips, plans, layouts, recipes, config hash and frozen predictions are unchanged (`plan_*.json` and `layout_*.json` of the new plate are byte-equal to the earlier ones; `finalPlate.test.ts`). New final plate: sliced 3 h 56 m 01 s (limit 4 h 09 m 42 s), no support, `check_3mf` OK, slice checks OK.

## Amendment 5, Dec 27 2026: the card reader's white line (before any job 1 photo exists)

**Reason.** `cardMeasure.ts` dropped a white strip when its full-height window failed the edge guard (G4), although only a row window of each strip is read for a cell. The light falls steeply near the foot and trips that guard, so real photos kept 1 to 3 of 4 white strips and the white line was extrapolated, by up to about a quarter at single cells. Job 1's photos are read by this code, and the first freeze's calibrations were fitted on readings made by it.

**Known when this was written.** No job 1 photo exists (none taken, none read). Seen, all on opened development data (the four Dec 13 photos 0056, 0057, 0059, 0060): which windows fail; the white of the old line against a line through all four strips; refits of some calibrations with corrected input; a simulation of the choice with the old frozen predictions against simulated truths. With the fix written, the four photos read again: no cell is lost (0056 keeps its 14 of 16, the others 16); the white at a cell moves by 2.5, 9.6, 2.3 and 6.2 % rms (at most 29 %); the pooled between-photo scatter of the readings falls to between a sixth and a half; standard errors of single readings grow about 6 to 12 times, because they now hold the white line's variance. No new calibration had run and no new prediction existed. The second freeze is not a reason to change this text.

**What changes.**

1. **Reader (card-rel-v2), for the photos and for the calibration inputs.** A white strip is guarded (G3, G4) and read on the row windows that are used: the rows with at least one readable patch. The least-squares line through the usable strips of a row is unchanged. A cell still needs its own white strip, which bounds how far the line is extrapolated. The card-wide white is the median over strips of each strip's mean over those windows. The black reference is unchanged. The guard family no longer holds the four full-height white windows (57 to 53 windows on this card). The variance of the line's value at the cell is added, in quadrature, to the reading's standard error: sigma^2 (1/n + (u - mean u)^2 / Suu), sigma^2 the relative residual variance of the strips about their rows' lines pooled over the card; with no residual degree of freedom the strips' own sampling error is carried through the line. No constant is added.
2. **Calibration inputs.** Pairs A and B are read again into a new file, `data/benchmark/production/targets/dec13/targets-v3.json` (same photos, detector, decoder and combine rule; hashes in `HASHES.md`). `cloth1` is not read again and stays excluded (its photos show the card's other face).
3. **A new freeze.** The 30 calibrations are run again from targets-v3 into `eval-2b/calibrations-2/`, and the predictions are frozen into `eval-2b/freeze-2/`. It is the primary freeze. New S per arm and R = S_coord by the same rule.
4. **Printed slots.** The plate is as built: `freeze-2/recipes-v2.json` is a byte copy of the first freeze's, and the slot recipes are predicted from each new calibration with the same refinement. The new calibrations' own optimizer picks are reported and decide nothing.
5. **Pinned reading.** The scorer refuses to score when a file of the reading differs from its pin (`job1ReaderPins.ts`: intake, measurement, guards, detector, RAW decoder). A later app fix: copy the pinned files as they are beside the scorer, point job 1's route at the copies, pin those, and date it here, before the photos are scored.

**What does not change.** Arms, fit seeds, settings (config-v1), k = 2, recipes, plate, printed slots, scoring rules (targets-v2 combine rule, D1 convention), the choice rule (lowest E, exact tie by arm order), the side check.

**Sensitivity, decides nothing.** The first freeze, scored with the same photos read by the old reader (a pinned copy, `cardMeasureV1.ts`): `job1_score_oldreader.json`. If it cannot be computed the reason is written there and the registered scoring stands.

**One added check, descriptive, on job 1's own photos.** For each row and white strip that the new reader can use, the strip's reading is predicted from the row's other strips by the new line and by the old line (the old rule's strips; the neighbouring strip when fewer than two), and the relative differences are reported per photo (rms, largest). It decides nothing about the methods, the reader or the freeze.

**Expected effect, stated in advance** (development data and simulation, not verified on job 1): the benefit bar R = S_coord probably falls, so the calibration-benefit claim becomes easier to meet; the chosen arm differs from the one the old inputs would give in about 7 % of simulated draws.

**Control.** Before the new runs, one (arm, set) is refitted from the old inputs on the new code and must reproduce the first freeze's calibrations exactly.

## Amendment 6, Dec 27 2026: bookkeeping of the one scoring (before any job 1 photo exists)

**Known when this was written.** No job 1 photo exists (none taken, none read), and no job 1 score. An independent review of the scorer, on synthetic photos, found: with one photo refused it scored the other two, for good, although Amendment 4 says that photo is taken again; a grey-card photo named `A_grey.dng` was pooled as a fourth photo of card A, and the same photo sent twice counted twice; `targetsV2.ts` could be changed and it still scored.

1. **Status check first** (`app/sims/job1_check.sim.ts`, any number of times). Per photo: accepted, or refused with the reason. Per card: the cells no accepted photo reads. Then "ready" or "take again". It prints no colour, error or method result and writes nothing, so **ready or take again is decided without seeing any score**. The scorer runs the same code and refuses unless it says ready: exactly 3 accepted photos per card (Amendment 4) and every cell read by at least one. A refused photo may stay in the folder; its retake gets the next number. A card with a cell that no photo reads gets 3 new photos and its old ones leave the folder. With more than 3 accepted photos of a card, those with the lowest numbers (file names, under a sheet) leave the folder until 3 are left.
2. **Names.** Only `A_<n>.dng`, `B_<n>.dng` (or the phone's names listed in `sheet.csv`). Grey-card photos are `grey_A.dng` and `grey_B.dng` and never enter the pool. Any other file, two files with the same content, or a sheet that contradicts a name stops the run.
3. **Pins.** Every file the score depends on is pinned by hash (`job1ScorePins.json`): the import graph of the scorer and of the analysis script, the dependency lock, the plate record and plans, and both freeze manifests. A test derives the graph and fails when a file is missing. The reader pins of Amendment 5 stay. A later change on main makes the scorer refuse there: score from a checkout of the commit named below (`npm ci` in `app/`), with that commit's `node_modules`.

**What does not change.** The reader, targets, side check, models, freeze-2, metrics, choice rule and sensitivity. A set of 3 accepted photos per card is scored byte for byte as before this amendment (checked on synthetic photos).

**Commit to score from** (the commit named in item 3): `c934648b`. There the pins hold, CI is green, and a synthetic photo set scored byte for byte as before the amendment. A card-coverage fix that was not yet on main then (`cardCoverage.ts`; the side check takes one unchanged constant from it) makes the scorer refuse on a later main, which is intended.

Correction, Dec 27 (nothing above is rewritten): where Amendment 5 says standard errors of single readings grow "about 6 to 12 times", the measured growth on the four development photos is a median of 2.8 to 5.5 times per photo, at most 17 times.

## Amendment 7, Dec 27 2026: the card reader's black (before any job 1 photo exists)

**Reason.** `cardMeasure.ts` subtracts from each patch the level its own black strip reads. That level includes the sheen on the strip's surface. On the development card the sheen fades steeply from the end strip into the patch, so at patches 8 and 16 about half as much falls on the patch as the strip shows, and too much is subtracted: about 3 to 5 dE00 in 0056 and 0059, about 1 dE00 in 0057 and 0060.

**Known when this was written.** No job 1 photo exists (none taken, none read), and no job 1 score; no method score was looked at for this change. Seen, all on the opened development photos 0056, 0057, 0059, 0060 of the Dec 13 card: the levels of the strips and patches, and several candidate blacks. With the rule below, patches 8 and 16 differ between photos of the same card by 2.8 dE00 rms instead of 4.9, the other 14 patches stay at 1.7, and the calibration inputs change by about 1.5 to 2.7 dE00 at patches 8 and 16 and by less at the others (rms 0.4 to 0.7, largest 1.9). Interpolation of ln K was preferred after linear interpolation of K did worse on the same four photos (3.4 dE00), so **the form was chosen on development data**.

**The rule (card-rel-v3).** For a patch in the two-point path, at position t (from the left) between the two black strips that enclose it, on the same row window:

- ln K at the patch = (1 - t) ln K_left + t ln K_right, per channel. Model: ln K along the card is a random field with a linear variogram, E[(ln K(a) - ln K(b))^2] = s^2 |a - b| / h, h the distance between neighbouring black strips. The interpolation is its best linear prediction and its error variance is s^2 t (1 - t).
- s^2 is the photo's mean squared step between neighbouring black strips, per channel as for the white, over all rows read. Where an unusable strip lies between two usable ones, their step counts as (step)^2 h / distance, by the same variogram.
- The variance of ln K enters the reading's standard errors (`se`, `relSe`) like the white line's: the black is shifted by the factor 1 + sigma and the change is added in quadrature.
- The other enclosing strip is used only if it is usable on that row: its window passes G3 and G4 and reads at most 0.1, the strip as a whole does not read too bright, and every channel is above zero. Otherwise, and where there is no second strip, the patch takes its own strip alone; the variance is then the variogram at the distance d of the patch's centre from the strip's, s^2 d / h.
- s^2 cannot be estimated only when no row has two usable black strips. No patch then has a second strip: each takes its own, and no black variance is added (the standard errors are then too small; no limit replaces this).

The own-strip guard (a patch whose own black strip is flawed is unreadable), the 0.1 limit, the card-wide references and everything about white are unchanged. No refusal limit is added; no other part of the reader changes.

**What stays wrong.** Light that falls on a strip and not on the patch beside it is only reduced, not removed, and its stated error is then too small (seen on synthetic scenes with known truth). The evidence is one card, four photos and two clearly raised ones.

**What changes besides the reader.** Pairs A and B are read again (`targets-v4.json`), the 30 calibrations are run again from it (`eval-2b/calibrations-3/`) and frozen (`eval-2b/freeze-3/`), which is the primary freeze. **What does not change:** the print file, the printed recipes (byte copy), arms, seeds, settings, plates, metrics, choice rule, method order, side check, combine rule.

**Sensitivities, decide nothing.** As before the first freeze scored with card-rel-v1 readings; also freeze-2 scored with card-rel-v2 readings (a pinned copy of today's reader, `cardMeasureV2.ts`).

**Descriptive report on job 1's own photos, decides nothing.** (a) On each row each inner black strip is predicted from its two neighbours (ln K, halfway) and compared with what it reads: relative differences per photo (rms, largest), beside the sqrt(s^2 / 2) the variogram states for them (s^2 is estimated from the same strips, so this is no independent test of its size). (b) The dE00 between the photos of one card at patches 8 and 16 and at the other patches, under card-rel-v3 and under card-rel-v2.

**What would prove the rule wrong.** On job 1's photos: patches 8 and 16 differing between photos more under card-rel-v3 than under card-rel-v2, or inner strips missed by their neighbours far beyond the stated spread. Either is reported; neither changes job 1's scoring.

**Expectation, not verified:** patches 8 and 16 repeat closer to the others; S and R move little.

**Amendment 7, after implementation (Dec 27 2026; no job 1 photo taken or read; nothing above is rewritten).**

- **Commit to score from: `9dedb4cc`** (replaces `c934648b`). The score pins were re-taken once, for the reader and its job 1 files and for the files changed on main since `c934648b`. There the pins hold.
- On the development photos the implemented rule gives 3.3 dE00 rms between photos at patches 8 and 16 (own strip: 5.1), not the 2.8 above; the other patches 1.68 (1.77). The candidate that gave 2.8 also used a strip window in 0056 that fails G4; the rule does not, so patch 8 of that photo takes its own strip. No cell is newly refused (0056 keeps 14 of 16).
- Standard errors of single readings grow by a median of 1.5 to 4.3 times per photo (at most 29 times). In targets-v4 the pooled between-photo term is 0 and 2 of 16 regions are flagged (v3: 5).
- Control: (coord, pairA) refitted from targets-v3 on the new code gives freeze-2's predictions and fitted models byte for byte.
- freeze-3, S = R as it came out (coord, lmeb, lmmap): 1.99, 1.23, 1.77 (freeze-2: 2.50, 1.10, 2.13). The bar R = S_coord is 1.99. Not used to judge the rule.
- Rehearsed on synthetic DNGs: normal (ready, scored once, second run refused), a refused photo, a cell no photo reads, a back photo, a duplicate (all not scored). freeze-2 with card-rel-v2 on the new code gives the same errors, estimate and analysis input as the code at `c934648b` on the same photos.

## Amendment 8, Dec 27 2026: the strip rule of the app, the strips in the status check (before any job 1 photo exists)

**Known when this was written.** No job 1 photo exists (none taken, none read), and no job 1 score. An independent review of freeze-3, the reader and the scorer passed them: photos may be read and scored with freeze-3. It found one gap and what Amendment 7 leaves unsaid.

1. **The app's rule for a bright black strip.** The app does not read a patch whose own black strip is too bright as a whole (`photos.ts`, `withOwnBlackStrips`); job 1's intake called the measurement alone. Job 1 now applies the same rule, in the status check, the scoring, both sensitivities and the descriptive report. No other rule changes; no new limit.
2. **Light on the strips.** The 0.1 limit is absolute, so in a dark photo a strip passes at up to about 40 % of the white. No limit can be derived, so none is added. The status check prints each black strip of each photo as a percentage of that photo's white (the strip's reading over its height against the median of the white strips', the mean of the three channels) and nothing about patches. **Before any patch colour or score is seen**, the lead may ask for a retake because of light on the strips, and records here, with the date, which photo and why. The retaken photo leaves the folder; its retake gets the next number.
3. **What Amendment 7 leaves out.**
   - A black strip whose full window fails G3 is not judged "too bright as a whole".
   - Its expectation that S and R would move little did not hold for coord (2.50 to 1.99).
   - Where light falls on the end strip only, the stated error covers almost nothing of the error it leaves.
   - Patches one strip away from a lit strip can move by 0.3 to 1.8 dE00, because their black is interpolated towards it.

The reader's values do not change where no strip is too bright as a whole: targets-v4 and freeze-3 stand if the four development photos read the same, which is checked before the code lands.

**Amendment 8, after implementation (Dec 27 2026; no job 1 photo taken or read).**

- **Commit to score from: `8bf5dcaf`** (replaces `9dedb4cc`). The score and reader pins were re-taken once for Amendment 8's files (`job1Reader.ts`, `ownBlack.ts`, `job1Score.ts`, `job1ReaderPins.ts`). There the pins hold.
- The four development photos read with the app's rule applied are byte for byte targets-v2, -v3 and -v4: no cell changes, and freeze-3 stands.

## Note, Dec 27 2026: 25 photos of the job 1 cards exist and are not used (before any job 1 colour or score was read)

The owner took 25 RAW photos of the two cards (APC_0075 to APC_0099, Dec 27, 19:07 to 19:12 UTC). The lead saw them only as small grey previews (framing, light, background) and read no colour. None follows the registered setup: no photo has something dark and matt directly behind the card (Amendment 3, decision 2; most have white paper or bedding behind it, some a dark background at a distance), many are taken from above or at an angle, two are held by hand. They are therefore not scored. They were set aside for the setup only, not for any colour. Six new photos in the registered setup are asked for. The 25 stay closed until job 1 is scored; after that they are development data for the renderer (T.1), as examples of difficult light and angles.

## Amendment 9, Dec 27 2026: job 1 is scored on all the photos already taken, the missing backing an assumption (before any of them is decoded)

This replaces the decision of the Note of Dec 27 above ("not used"); the note itself is left as written. An earlier draft of this amendment, never on main, used three chosen photos per card; the owner replaced it: "I specifically took lots so your results are more robust to lighting changes, don't limit it to 6."

**Known when this was written.** Of the 25 photos APC_0075 to APC_0099 only small grey previews were seen, by the lead. No file has been decoded; no colour, reading, status check or score exists. The files arrived on Dec 27 at 19:39 UTC and were only unpacked, stripped of location tags and hashed ([SHA-256 list](job1-photos-dec27.sha256)). None has the registered dark, matt backing; most have white paper or bedding behind the card.

1. **Why it changes.** The owner: "for now work with the photos as taken assuming no light leakage from behind." So **no light from behind is an assumption. It is not measured or verified.** Expected sign if it is wrong: translucent cells read too light (light from behind can only add); the size is unknown. The calibration inputs pairA and pairB were also taken without a cloth (Amendment 3), so part of a leak may be shared by calibration and test, and hide it.
2. **Primary: every photo.** All 25 enter. A photo is left out only by the reader's own registered checks, or because the outline it was read through is not on the card (seen in a grey picture that shows no reading, before the score; recorded here with the date; the file leaves the folder). Amendment 8, item 2 (a retake for light on the strips), does not apply to this set. "Exactly 3 accepted photos per card" (Amendments 4 and 6) becomes **at least 3 accepted per card, every cell read by at least one**; else "take again". Group 1 (0075 to 0082, 0090 to 0093, 0096 to 0098) is one card and group 2 (0083 to 0089, 0094, 0095, 0099) the other.
3. **Which group is card A.** From what is printed, not from how well any method agrees: the owner's A or B under the card's foot, or the layout of the plate record. Where neither can be read, the status check is run with the groups both ways round; its side check (the estimate only, the same for every method; no number about a patch) accepts the right way. If it accepts both or neither, the owner is asked.
4. **The combination rule is unchanged, and was checked for many photos.** A cell's value is the frozen centre of its photos' readings (a Huber M-estimate from four on), which **does not weight by the stated errors**: no photo can dominate by claiming a small one (the errors enter only the reported se and the "disagree" flag, neither of which enters the score). On synthetic readings (25 photos, noise 0.01, outliers 0.2 away) the error of the centre is 0.002 with none or one outlier, 0.006 with 5, 0.027 with 10 and 0.16 with 14: it follows a majority, and **a bias shared by most photos is not removed**. Each setting weighs as its number of photos. No remedy is added.
5. **What the score may be used for.** The choice of method by the registered rule, marked **"provisional, backing assumed dark"**. If photos in the registered setup (black behind the card) are made later, they are scored once with the same frozen predictions and the same rule, and **that result decides**, whatever either shows. Both are reported.
6. **Code.** The only change to the scoring is the count rule of item 2; 3 photos per card score byte for byte as before. Each set of photos is scored once, in its own clean checkout; this one's `score/` folder is kept on main as `eval-2b/score-backing-assumed/`. For the secondary report only, the scorer also takes a `partial` switch that leaves out cells no photo of a subset reads; the once-only run never sets it. Reader, guards, side check, freeze-3, metrics, choice rule and bar are unchanged. The scorer's pins are renewed for this (registered here, Dec 27): of the pinned files only `job1Score.ts` changes.
7. **Secondary, decides nothing** (`app/sims/job1_secondary.sim.ts`, outside the pinned files, after the score). The method errors from: the six photos 0075, 0077, 0080, 0085, 0086, 0087; each setting alone (paper in daylight, low light, stool, wooden floor, held by hand, lying flat); each photo alone. The cell values are combined by the same rule from those photos only; a cell none of them reads is left out. The order of the methods is compared with the primary's **over the same cells**, so that it shows the photos' effect and not the choice of recipes. If any differs, the choice stays as registered and is reported as **not robust**. The settings, one per photo, are noted by the lead from grey pictures that show no reading, before the score: held by hand, lying flat, low light, stool, wooden floor, paper in daylight; a photo that fits more than one takes the first in this order.
8. **Second registered part, after the score: the same card in different light.** It decides nothing; the colours are known to be the same.
   - (a) Are the same colours read in every photo? Per patch, the difference (dE00) between a photo's reading and the combination of the other photos of its card; per photo and per setting.
   - (b) When a patch is off, did the reader say so? Limit, from the reader's own stated error and its guards' error rate (no new number): z = |difference| / sqrt(stated error^2 + the others' combined error^2) in any channel above the two-sided normal limit at 5 % / 3 channels. **Off**: beyond that limit computed with the cell's typical stated error (the median over its card's photos). Of the off readings: **hit** if refused, or inside the limit of the reading's own stated error (it claimed a large one); **miss** if outside its own. **False alarm**: a refused reading that was not off, countable only where a value exists (a photo refused by the side check). Cells left unread and photos with no card found are counted as warnings and cannot be judged: they have no value. Also reported, with no cut-off: the rank correlation of stated error over typical with the difference.
   - (c) What goes with the misses: angle, black strip levels, uneven light on the white strips, sharpness, brightness, each as a rank correlation over the photos with the share of missed patches.
   - Limits: lamps of another spectrum really change colours relative to white, and light from behind differs between settings; neither is a fault of the reading.

After item 8 the 25 photos are opened development data for the reader and the renderer.

**Dec 27, before the score.** The lead looked at the 25 grey outline pictures and the status check (group 1 = card B: ready; 12 photos accepted, 6 per card): the 12 accepted outlines lie on the cards and none is taken out. **Group 1 = card B, group 2 = card A**, read by the lead from the layout of the plate record (A has nearly black cells in both top corners, cells 1 and 8, black 70 and 85 % in the plan; B's darker cells are elsewhere, the lead named cells 8 and 10), which agrees with the side check. The other way round the check says "take again" (card B: no photo), though 0079, 0080 and 0082 still passed its side check as card A. Settings for item 7, one per photo: paper in daylight 0075 to 0087 and 0091; lying flat 0088; held by hand 0089, 0090; low light (photos on paper in dim light) 0092 to 0094; stool 0095 to 0097; wooden floor 0098, 0099. The stool and floor photos have the same exposure as the dim ones but keep their place as settings; the reader refused all of them, so this does not touch the primary.
