# Fit early stop at the Monte Carlo noise floor (pre-registered)

Written before any score of the new rule. Background: `project/research/gpu-acceleration.md` ("Not GPU"): in the 127 s
reference fit, 4 accepted iterations were followed by 8 rejected trials at cost 123.6 until `maxReject` (8): 8 of 13 fit passes.

## Rule (fixed from principle)

Trial cost c = 0.5 |r|^2 is noisy through the residuals' Monte Carlo variance (the kernel's variance outputs, `rowVar`, already
carried by every gradient pass). Delta method: var(c) = sum_i r_i^2 rowVar_i. After a REJECTED trial from x to x+d with
Gauss-Newton predicted decrease P = -g'd - 0.5 d'Ad (A = J'J, g = J'r at x, d the damped step solved at the current lambda, before the per-variable clamp and bounds, which only limit how far the model is trusted), stop
(converged) if P < Z * sqrt(var(c_x) + var(c_trial)), Z = 2. The two evaluations are treated as independent (conservative: shared
seeds correlate them). Meaning: a step whose predicted gain cannot be told from noise cannot be validated by a cost comparison.
(Before any score the predicted decrease was changed from the clamped step to the damped unclamped step: a unit test showed the clamped step has a meaningless, even negative, model decrease.) Rejection raises lambda, which shrinks P, so repeated rejection ends the loop; a large-gradient step (P above the noise) is never
stopped by this rule. `maxReject` stays as the hard cap. Rule off when no `rowVar` is supplied (plain problems unchanged).

## Evaluation (synthetic only; no locked set touched)

`app/sims/fit_early_stop.sim.ts`: miniPlate synthetic truth (engine.test.ts setup, nuisance gain/offset), seeds 11..16 (synthetic
truths only, shared with the plate-design study, no print data), 4 free filaments, 'patch' black, DEFAULT_PHOTONS. Variants: old (rule off) and new (Z = 2), same seeds, node
pool of 4 workers. Held-out: same 3 held walls as engine.test.ts, same-seed 40000-photon comparison to truth.

Accept (all three, else the behaviour change is not merged):

1. Final cost: cost_new - cost_old <= 2 sigma_c(old) on every seed (sigma_c = sqrt(var(c)) at the old final point).
2. Held-out dE00 median, paired mean over the 6 seeds: new - old <= 0.10.
3. Fit-phase kernel runs (fitWork.passes) reduced by >= 25 % summed over seeds.
   Wall time is reported but not a criterion (runner load varies).

## Result (GitHub run 47465238118, branch sim/fit-early-stop; seeds 11..16, old = rule off, new = Z 2)

| seed | old: iter / passes / cost (sd) / held | new: iter / passes / cost (sd) / held |
| ---- | ------------------------------------- | ------------------------------------- |
| 11   | 9 / 18 / 49.94 (8.45) / 5.104         | 9 / 11 / 49.94 / 5.104                |
| 12   | 3 / 12 / 48.27 (7.95) / 3.111         | 3 / 5 / 48.27 / 3.111                 |
| 13   | 7 / 21 / 32.60 (6.59) / 5.711         | 2 / 4 / 36.77 / 5.703                 |
| 14   | 5 / 15 / 48.88 (7.81) / 6.464         | 4 / 6 / 51.44 / 6.358                 |
| 15   | 7 / 12 / 48.10 (7.41) / 9.986         | 2 / 4 / 56.33 / 10.638                |
| 16   | 12 / 29 / 42.17 (6.92) / 10.241       | 5 / 7 / 46.56 / 11.302                |

Wall (4 workers, GitHub runner): old 862 s, new 337 s over the 6 seeds.

1. Final cost within 2 sigma_c on every seed: PASS (largest excess 8.23 on seed 15 against 2 x 7.41).
2. Held-out median dE00, paired mean new - old: +0.27 (per seed 0, 0, -0.01, -0.11, +0.65, +1.06) against <= 0.10: FAIL.
3. Fit passes: 37 against 107, -65 % (>= 25 %): PASS.

Verdict: REJECTED, the behaviour change is not made default (`DEFAULT_NOISE_Z` stays 0; the option and the study script stay, with
unit tests). The old loop's later accepted steps after rejections are real progress on 3 of 6 seeds (seeds 15 and 16 continue
7 and 12 iterations in the old fit versus 2 and 5): a rejected trial at the noise floor does not mean the fit is finished,
because the Broyden-pooled Jacobian after a rejection often finds a descent. The rule is too eager where the cost is still
falling by several sigma per accepted step. Not tried (would need its own pre-registration, not chosen on these scores): a
stop that counts only rejections after the last accepted step decreased by less than its own noise.

## Rule 2 (pre-registered 2026-12-05, before any run of it)

Rule 1 failed criterion 2 (see above). Seeds 11..16 were used to judge rule 1, so they are NOT clean for this decision; rule 2 is
scored on fresh synthetic truth seeds 31..36, same setup otherwise (mini plate, nuisance gain/offset, 4 free filaments, patch black,
DEFAULT_PHOTONS, 4 workers, GitHub Actions, variants old = rule off and new2).

Rule: track the last ACCEPTED step: its decrease dc = c_prev - c_new and its noise sd_a = sqrt(var(c_prev) + var(c_new)), with
var(c) = costVariance(r, rowVar) (delta method, as in rule 1). Stop (converged, `noiseStopped`) when, after a rejected trial,
(a) at least one step has been accepted and its dc < Z * sd_a with Z = 2 (the fit was already gaining less than noise), and
(b) R = 2 consecutive rejected trials since that accepted step. Otherwise unchanged: maxReject (8) stays the hard cap, and before
the first accepted step, or while accepted steps gain more than 2 sd, nothing stops the loop early. Implemented as
`noiseRule: 'accepted'` next to rule 1 (`'pred'`), same `noiseZ` = 2 and `noiseRejects` = 2.

Accept (same three, all needed): (1) cost_new2 - cost_old <= 2 sigma_c(old) on every seed; (2) held-out dE00 median, paired mean
over the 6 seeds, new2 - old <= 0.10; (3) fit passes reduced >= 25 % summed over seeds. All three: DEFAULT_NOISE_Z set on with
rule 2. Otherwise: report and stop, no third rule without the lead.

### Rule 2 result (GitHub run 47468339187, branch sim/fit-early-stop2; seeds 31..36)

| seed | old: iter / passes / cost (sd) / held | new2: iter / passes / cost / held |
| ---- | ------------------------------------- | --------------------------------- |
| 31   | 6 / 23 / 49.20 (6.79) / 3.592         | 4 / 8 / 49.67 / 3.679             |
| 32   | 7 / 22 / 43.99 (7.48) / 4.138         | 4 / 8 / 46.47 / 5.702             |
| 33   | 5 / 20 / 38.41 (7.12) / 5.209         | 2 / 5 / 40.23 / 5.708             |
| 34   | 10 / 26 / 41.94 (6.68) / 8.515        | 5 / 9 / 45.67 / 8.032             |
| 35   | 4 / 13 / 48.14 (8.09) / 10.980        | 4 / 7 / 48.14 / 10.980            |
| 36   | 6 / 26 / 43.67 (6.74) / 2.857         | 2 / 5 / 44.50 / 2.824             |

1. Cost excess within 2 sigma_c on every seed: PASS (largest 3.73 against 13.37).
2. Held-out median dE00, paired mean new2 - old: +0.272 against <= 0.10: FAIL (seed 32 +1.56, 33 +0.50, 31 +0.09, 34 -0.48).
3. Fit passes 130 -> 42 (-68 %): PASS. Wall 999 s -> 317 s.

Verdict: REJECTED. DEFAULT_NOISE_Z stays 0 (rule off). No third rule without the lead. Observation: the cost stays within
noise while held-out dE00 does not, so the fit cost at this noise level cannot tell the early stop from the full loop, yet the
extra accepted steps of the old loop improve the held-out colours: cost differences below one sigma_c still carry held-out
signal, which is why a cost-noise stop cannot be validated on the cost alone.
