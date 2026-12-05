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
