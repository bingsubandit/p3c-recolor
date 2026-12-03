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
