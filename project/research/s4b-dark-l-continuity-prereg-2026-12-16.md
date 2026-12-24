# S4b pre-declaration: continuous dark-lightness transition in the estimate (Dec 16 2026)

Declared before any code and before any run (`app/sims/s4b_dark_sweep.sim.ts`). It follows S4a (`s4a-td-continuity-prereg-2026-12-16.md`, results `s4a-td-sweep-results-2026-12-16.md`) and closes the open item of the S4a entry in `project/decisions.md`. Kind N/E (a model change that rests on a stated assumption, not on data). No score chooses the interval or the form; no measurement, photo, card, holdout or score is read to set them.

## 1. What changes

`muPrior(hex, td)` (`app/src/lib/filaments.ts`) has a hard step in lightness. With `mu0` = the hex/TD prior (before any floor) and `f = MU_OLD_RULE_NUM / (TD or DARK_FLOOR_TD)` (the dark floor):

- rule F (today, L* < `DARK_L_MAX` = 25): `mu = max(mu0, f)`;
- rule N (today, L* >= 25): `mu = mu0`.

At L* = 25 `mu` jumps between `max(mu0, f)` and `mu0` (a factor of 6 for a grey at TD 0.3). The step shows only where the floor binds (`f > mu0`, grey: TD below about 7.9). The TD transition of S4a is applied afterwards, unchanged, to the result.

## 2. Interval (explicit assumption)

L* in `[DARK_L_MAX - DARK_L_BAND, DARK_L_MAX + DARK_L_BAND]` = 20 to 30, with `DARK_L_BAND` = 5 L* (new constant, listed in the prediction config).

Reasoning, all of it assumption:

- The boundary 25 is itself a rounded value (an assumption of the old rule). The L* of a dark filament comes from a published hex, which is a screen rendering of the filament; renderings of one dark filament differ between sources and displays by a few L*. A transition band, not a point, is the honest form of an uncertain boundary (the same argument as S4a for TD).
- Half-width 5 L* is about two just-noticeable differences of CIELAB (dE about 2.3 each); it is the smallest round number of L* that is not within one hex-rendering difference. No data decides it; narrower approaches the hard step, wider reaches the black filaments (below L* 20) and the ordinary mid-tones (above 30), which keep their rules.
- Validation of the width belongs to L3 and S6 (black's optics) and stays an assumption until then.

## 3. Form

Weight `w(L*) = clamp((L* - 20) / 10, 0, 1)`, linear in L*. With `mu_F = max(mu0, f)` and `mu_N = mu0`:

`ln mu = (1 - w) ln mu_F + w ln mu_N`, then the S4a TD blend and the `MU_MAX` cap as today.

Geometric interpolation, so `mu` stays positive; no further parameter. Between the two existing rules only: no other form is needed. Properties:

- L* <= 20: output is rule F, bit-identical; L* >= 30: rule N, bit-identical (the branches are returned, not evaluated through the blend).
- Inside, `mu_F >= mu_N` and `w` is non-decreasing in L*, so the excess `ln mu - ln mu0 = (1 - w) ln(mu_F / mu0)` is non-increasing and continuous in L*. `mu` itself also contains `mu0`, which rises slowly with L* through t_max; monotonicity is therefore stated for `mu / mu0` (the floor's effect), and continuity for `mu`.
- The step of today at L* = 25 is replaced by the ramp; the S4a blend afterwards is non-decreasing in its input, so continuity and monotonicity carry through.

## 4. Fitting-set materials inside the interval

Prusa fitting set (`data/benchmark/prusa/fitting-set.jsonl`, TD from `filament-td.json`; L* from the published hex), single-filament rows:

- inside 20 to 30: Prusament PLA Prusa Galaxy Black (L* below 25, TD 0.2): the estimate falls (the floor applies at weight 0.65 instead of 1); Prusament PLA Gentleman's Grey (L* above 25, TD 0.3): the estimate rises (the floor, now weight 0.42, instead of none); Prusament PLA Opal Green (L* above 25, TD 4.0): the estimate rises slightly (the floor is just above the prior);
- outside, bit-identical: Prusament PLA Jet Black (L* about 18), Prusament PLA Army Green (L* above 30) and every other fitting-set material. The holdout rows Galaxy Purple and Blood Red are inside the interval too (not scored here; Blood Red has no TD and takes the default).

Mu values as computed from the declared form for these three: Galaxy Black 70 to 33, Gentleman's Grey 7.3 to 15.8, Opal Green 2.59 to 2.71 (1/mm, grey prior, before the benchmark; no score involved). So the change is NOT bit-identical on the fitting set for these three materials, in contrast to S4a: it is a model change for them. Anything fitted or scored on those three materials after this change sees the new estimate; nothing already published is rescored by this step. Which direction is better for them is not examined: the form is not chosen by them.

## 5. Acceptance checks

Unit tests (`app/src/lib/muPriorDark.test.ts`, new; `muPriorTd.test.ts` unchanged and passing):

1. Bit-identical outside: for a grid of hexes with L* <= 20 or >= 30 (greys, saturated, dark, white, tinted), TD in {undefined, 0.1 ... 1000} (TD below 8 and above 12.5 so that S4a's rule is identity), `muPrior` equals a frozen copy of today's rule (`toBe`). Also checked at the L*-level with the exposed function over a grid of L*.
2. Continuous: no jump of `ln mu` larger than 1e-3 between adjacent L* of a grid of step 1e-4 from 19 to 31, for TD in a grid (including TD with a binding floor and TD without) and for fixed t_max and for the grey t_max(L*); the frozen old rule has a jump in the same test (shows it would be caught).
3. Monotone: `mu / mu0` non-increasing in L* along the same grid.
4. Interior: at L* 25 the result lies strictly between `mu_N` and `mu_F` whenever they differ.
5. The TD blend still works: a test crossing both boundaries (L* 19 to 31, TD 7.5 to 13) on a 2D grid: continuous in both directions at steps 1e-4, bit-identical to today at the corners outside both bands, equal to the S4a result at L* >= 30 (all TD) and to the frozen rule at TD <= 8 and L* outside.

Paired-seed sweep (`app/sims/s4b_dark_sweep.sim.ts`, local, under 10 minutes, engine kernel 4000 photons, synthetic): as S4a (set [grey test filament, white TD 5], entries solo, 50/50 and 25/75, 90 degrees, seeds 1 to 8 paired at every point, unpaired null from seeds 9 to 16, jump = dE00 between 8-seed means, max over entries, noise = p95 of the nulls). Greys at consecutive 8-bit levels with L* from 19 to 31 (hex steps are the only way to build a filament; spacing about 0.5 to 0.9 L*), TD 0.3 (floor binds strongly) and 2.15 (floor binds; the default). Reported, against the null noise:

- the largest adjacent jump over the interval pairs, and the jump of the pair straddling L* 25 (where today's rule steps), against the largest jump of the pairs wholly outside the interval (where mu is unchanged and only the grey spacing acts): the pass condition is that the straddling pair is not larger than that outside maximum (the control);
- mu per level and the 8-seed mean L* of each entry (monotone in the filament L* up to the null, reported).

Other: `npm run config:write` (new constant `DARK_L_BAND` and the form string in `predictionConfig.ts`); `benchmark:latest` before and after, reported as development data that chooses nothing (the card's dark cells may change).
