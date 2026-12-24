# Reference contrast of the two-point photo normalisation

Code: `app/src/lib/calibration/referenceContrast.ts`. Tests: `referenceContrast.test.ts`.

## Maths

The photo normalisation maps a raw linear reading x to q = (x - K) / (W - K) per channel, K and W being the
readings of the dark and the light reference. Define the reference contrast c = (W - K) / W, from linear-light
reflectance (hex-derived before calibration, measured after). A pixel noise of s * W on x moves q by s / c, so
the noise amplification is 1 / c (1.0 for a real black and white). The noise of K and W adds to it, so 1 / c is
a lower bound. c <= 0 (the light reference is not lighter in that channel) means no usable scale at all.

## Threshold (stated before running anything, not tuned on any score)

Limit: a 1 % pixel noise may be amplified at most 3x (3 % in the normalised value), so c >= 1/3 in EVERY
channel (`MAX_NOISE_AMPLIFICATION = 3`, `MIN_REFERENCE_CONTRAST = 1/3`).

## Revision: ABSOLUTE contrast for hex-derived reference priors (lead review of 9caa405)

The relative contrast c = (W - K) / W hides a channel in which W itself is almost dark (yellow as the light
reference has about 0.02 blue: relative contrast 1.0 against black, yet the blue normalisation is mostly
camera noise, which is partly absolute). New definition, used for the reference PRIORS (v3 pair selection,
`setNeedsPaper`, the dialog note): c_abs = W_c - K_c, with linear-light reflectances relative to a perfect
white (paper white = 1.0). A noise of 1 % of paper white on x moves q by 0.01 / c_abs, so the amplification
is 1 / c_abs. The limit is UNCHANGED and was not tuned: amplification <= 3x, i.e. W_c - K_c >= 1/3 in every
channel (`MIN_ABSOLUTE_CONTRAST`). The relative form (above) stays for raw photo readings in `chooseNorm`,
whose exposure is unknown without paper, so they cannot be put on a paper-white scale.

## What uses it

- v3 plate (`selectRecipes`): keeps the lightness pick (dark role, white role, else darkest / lightest) when it
  clears the threshold, so CMYKW and every set with a real black and white are unchanged. Otherwise it takes
  the pair with the largest minimum per-channel contrast (a role-fixed end is never replaced). Recipes, units
  and plate geometry are untouched.
- Old plate (`chooseNorm`): references too alike and no white paper marked give a refusal
  (`refusal: 'low-contrast'`, no silent offset-only mode). With paper marked the paper is the light reference.
  `REQUIRE_PAPER_WHEN_LOW_CONTRAST` (one constant) holds Maia's decision for "CMY with no black or white":
  require paper, otherwise refuse. A row with a black reference but no white one at all keeps the old
  offset-only mode (a missing reference, not a low-contrast pair). A white that is not even brighter than the
  black (`MIN_WK_MARGIN`) keeps its legacy fallback and warning (`REFUSE_WHEN_WHITE_NOT_BRIGHTER = false`,
  pinned by `photoQuality.snapshot.test.ts`). `measureRow` still returns the offset-only numbers for a refused
  row (flagged `refusal`), so the photo quality check blocks the fit with the plain message and only an
  explicit "Fit anyway" can use them.
- Calibration dialog: plain-language note when the set has no pair that clears the threshold.

## Known limits

- The contrast is relative to each channel's own white level. A very dark channel of the light reference
  (yellow's blue, about 0.02) still has little absolute signal; this rule does not catch it.

## v3 paper path (implemented)

When `referenceMode(plan, hexOf)` (`calibration/v3/paper.ts`) says 'paper' (K and W of the plan fail the absolute-contrast gate above), `measureV3(plan, photo, { reference: 'paper', anchor })` divides every reading by the white-paper reading at the same plate x (strip beside the piece, `V3Photo.paper`, read in cells, interpolated, end slope extended) and scales so the anchor reads its predicted value. The observation builder then gives those observations no pin pair (`ref: null`, the single-point fallback). With a usable pair the pin path is unchanged. Not built: the dialog that marks the strip, the choice of anchor and its predicted value (the model's job).
