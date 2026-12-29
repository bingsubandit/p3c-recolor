# A cyan + yellow cell on the calibration card: registration of the simulated test (Dec 29 2026)

Written before any run of the comparison. It is binding from the commit that adds it. Follow-up to plan step 2.5
([where Prusa wins](where-prusa-wins-2026-12.md)); the card design is frozen before 5.1. **Synthetic evidence only.** No
model, estimate, card file or app change comes from this note, and no accuracy claim.

## Question

Should one three-colour cell of the CMYKW card give way to cyan 50 + yellow 50, or should that cell be added?

## What was seen before

- Job 1 and the fitting set are seen data. They are used for description only: job 1 showed cyan + yellow too bright in
  green after calibration (35/65: ln 0.35 and 0.42 in the two calibrations), and its size sets the fault planted below.
  No verdict uses them. The sealed set, set N and the Prusa holdout stay closed.
- Before this note one debugging set (seed 8609000, 1500 photons, not used again) was run to test the script. Only the
  errors of the estimate and of the present card were read, not those of the two new cards.
- Closed questions touched ([evidence index](../evidence-index.md)): three channels against a spectrum, black, the hollow
  interior, white. None is reopened: the spectrum is only a truth to read from, and the other three stay as they are in
  every arm.

## Cards

- `now`: the 16 cells of `CARD_MIXES`.
- `swap`: cyan 35 / magenta 35 / yellow 30 gives way to cyan 50 / yellow 50.
- `add`: `now` plus cyan 50 / yellow 50, 17 cells.

**Why that cell.** `card_cy_choose.sim.ts` computes the expected error of the recipes below from the estimate, the
reading noise and the prior of the fit alone (linearised posterior, no reading), at the four strengths below. Mean
over groups: now 0.700; replacing 35/35/30 0.634, 50/35/15 0.635, 60/25/15 0.636, 15/70/15 0.644, 15/20/65 0.657; adding
0.616. The first three are equal in practice; the lowest is taken. This calculation assumes the model is right, so it
chooses the cell and says nothing on the question.

**Size and time of `add`.** The present card is 123 mm wide at the foot with 8 columns of 10 mm. A ninth column of
10 mm with its strip makes 139 mm, over the 130 mm limit. It fits as 9 columns of 9 mm: 9 x 9 + 5 x 3 + 5 x 6 + 4 =
130 mm, exactly the limit, with one free place and about 10 % fewer pixels per cell. The wall gets 6 % longer: at most 9
minutes and 1.6 g on 2 h 20 min and 26.1 g. A third row instead keeps 123 mm and costs about 50 minutes (1, 2 and 3 rows:
1 h 25, 2 h 20, 3 h 12). These are derived from existing slices, not sliced. The simulation gives `add` the same reading noise as the others,
which favours it slightly.

## Truths

Each filament set has its own spectra, strengths and reading noise. All three truths are scored for every set.

- `three`: three channels, the form of the fit itself.
- `spectral`: 16 bands, the generator of the clipped-solids test ([registration](card-clip-prereg-2026-12.md)).
- `green`: as `spectral`, and cyan absorbs more between 500 and 580 nm in proportion to yellow's share of cyan + yellow.
  The strength is set per filament set so that cyan 35 / yellow 65 is ln 0.30 darker there. It acts in every mix that
  holds both. This is the miss seen on job 1; its cause is not known, and this form is an assumption.

**Strengths.** `ln mu_t` of cyan and yellow is moved by (0, 0), (+1, -1), (-1, +1), (+1, +1) times ln 2 against the estimate, in
turn by set number, plus a smooth random part over the wavelengths for all three colours (sd half of ln 2 at 450, 550
and 650 nm). Black and white are at the estimate.

**Reading noise.** Independent Lab noise per cell for the mean of two photos, from the measured difference of two photos
of the same cell (medians: solids 3.6, colour mixes 1.2, with white 1.1, with black 2.1, black 45 / white 55 5.5). Cards
share the readings of their common cells. K and W are exact. Values below the floor are floored as in the app.

## Fit

`calibratedArmDef('lmmap')` with `calibratedFitOptions`, the form that will ship: coloured filaments free, black and
white at the estimate, first registered fit seed. Truth 10000 photons per band, seed 20270311; scoring 40000, seed
20270312.

## Measures

dE00 on 30 recipes that are on none of the cards (`card_cy_lib.ts`): cyan + yellow, magenta + yellow, cyan + magenta at
20, 35, 65, 80 %; six three-colour mixes; six mixes with white; six with black. Group error = mean over its recipes. Mean
= equal mean of the six groups. Worst = largest error of the 30 within one truth. These figures are averaged over the three truths first, then
compared by filament set.

## Size

Pilot: 16 sets (seeds 8600900 to 8600915), not used in the verdict. It prints only spreads, never which card is better:

- `s_g`: sd of a group's error when the same card is read again with new noise. This is what any retake changes.
- the number of sets that gives 80 % power (one-sided 5 %) to see a change of `s_g` in each group and of 0.15 in cyan + yellow.

The verdict uses fresh sets from seed 8600000 on, as many as the largest of these numbers, at least 32 and at most 96.

**Stop, no verdict,** if cyan + yellow or another group needs more than 96 sets, or if in the pilot the present card does
not show the fault: mean ln(predicted / true green) of cyan 35 / yellow 65 under `green` below 0.15. If only the worst
recipe needs more, the run goes on with 96 and rule 4 may fail for lack of proof; the report then says so.

## Rule: worth it

All of these, with one-sided 95 % limits (Student t, over sets), change against `now`:

1. the mean over the groups falls (limit below 0);
2. cyan + yellow falls (limit below 0) by 0.15 or more. A smaller gain is hidden by the photo:
   sqrt(3.5² + 1.035²) - 3.5 = 0.15;
3. no other group gets worse by `s_g` or more (limit below `s_g`);
4. the worst recipe does not get worse by its own `s` or more (limit below it);
5. no group gets worse by `s_g` or more in any single truth (mean);
6. the gain in cyan + yellow is larger than the largest loss of another group.

`swap` is recommended if it passes. `add` is recommended if it passes and `swap` does not, or if its mean over the groups is
also better than that of `swap` (limit below 0), since it costs size and reading room. If neither passes, the card stays.
Results by truth, by strength and the worst recipe of each group are reported as description.

## What this cannot show

- Whether real filaments have the fault, in this form or from this cause; one print showed it. `green` is built from that
  print, so a gain there is partly expected.
- Whether a gain survives a real print: light spread, patch neighbours, gloss and reading faults are not in it.
- Anything on black or white themselves, whose strength is exact here, or on filaments far from cyan, magenta and yellow.
