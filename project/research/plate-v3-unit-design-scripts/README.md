# Plate v3 unit and recipe design study: runs

Scripts: `app/sims/plate_design.sim.ts` and `app/sims/plateDesignLib.ts` on branch `sim/design-v3` (also copied here by reference, not duplicated).
Dispatched Dec 3 19:07Z on `sim/design-v3` (commit f1b841b, which predates main's 030c7c6 topGeom 6 mm cavity change).

- Fit runs (design a,b,b',c,d,e',f x truth 1-7, BLACK=physical): run 47181380648, label design-fit, 49 jobs.
- Predictive-sd runs (64k photons, truth 1 and 2): run 47181384693, label design-sd, 14 jobs.
- Smoke run 47180230467 passed (fit 2 iterations 6 min on GitHub; sd 80 s at 2000 photons).

Collect every result line (one JSON per job, truth 7 is misspecified with g = 0.3):

    R=47181380648
    for j in $(gh api repos/bingsubandit/p3c-recolor/actions/runs/$R/jobs --paginate -q '.jobs[].id'); do
      gh api repos/bingsubandit/p3c-recolor/actions/jobs/$j/logs | grep -o 'RESULT {.*' | sort -u; done

Fields: med/p90 (mean of 2 scoring seeds, 200 held-out recipes x wall+top), floor (median dE00 truth vs truth at the 2 seeds), classes, fitResidualMed.
Accept rule (Maia/researcher): beats design a on mean median by more than the floor, sign in >= 5 of 6 truths (1-6), p90 no worse.

## Confirmatory re-score (branch `sim/design-v3-rescore`; rule and seeds committed before any dispatch)

Fixed in `project/research/plate-v3-unit-design.md` "Decision of Dec 4"; this note only pins the implementation.

- Designs: `a` (as printed, 18 recipes), `f` (= f18) and `f16` (= f16-A': f minus M95K5 and Y95K5, 8 units per piece). Env `RESCORE=1`.
- Truths 1-6 = seeds 17-22; truth 7 = misspecified, new seed 23 with HG g = 0.3 in every filament. Observation noise seeds 200 + truth.
- Held-out: 200 recipes drawn from seed 888, excluding every design's recipes and the old held-out set (seed 777). Scoring seeds 199 and 200.
- Photons: 64000 for the simulated observations and the scored predictions; the fit keeps the study's own photon count (DEFAULT_PHOTONS 4000).
- Pin width: the study's observation model is 1D and has no pin-width parameter, so the 6 mm W / 3 mm K pins of A' are not represented; pin observations are as the study defined them (same set per pin, 9 pins per 8-unit piece).
- Accept rule (A' = f16 against a, mean over truths 1-6, truth 7 reported only): (i) mean median(f16) - mean median(a) <= mean floor; (ii) mean p90(f16) <= mean p90(a). A non-converged f16 fit is a failure for its truth and fails the rule; a non-converged a fit is kept as printed and flagged; nothing is dropped. f18 is printed for information. Implemented in `app/sims/plate_design_accept.mjs` (reads the RESULT lines).
- Scored once, reported as it comes out; nothing else is changed in the study's scripts.
- The two new sim files were reformatted with sudsy (whitespace, line breaks, one quote style) before dispatch; no change to the rule, seeds or logic.
