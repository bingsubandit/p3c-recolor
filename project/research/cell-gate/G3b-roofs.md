# G3b: roofs on fresh draws 89-96 at finer settings

Run 47991012204 (GitHub Actions sim.yml, GATE=g3b DRAW0=89), 2M photons x 4 seeds, kernel aff4e5c (main at 92cadd6).
Rule and settings: header of `app/sims/cell_gate.sim.ts` (commit 92cadd6^ = G3b rule, written before the run; same rule as G3).
Settings (chosen from the cell's own refinement table, no MC): n 8, nPhi 14, cone 5x11, tau0 0.07, hx 0.07, rho 1.2, hz 0.02, tol 1e-5.

| class     | verdict | value misses (of 24) | max abs rel err | mean signed err | max grad err | miss factor | fwd ms median / max | with gradient median ms |
| --------- | ------- | -------------------- | --------------- | --------------- | ------------ | ----------- | ------------------- | ----------------------- |
| F:roofF:0 | PASS    | 0                    | 0.403%          | +0.053%         | 0.94%        | 0.84        | 672 / 814           | 1495                    |
| F:roofF:1 | PASS    | 0                    | 0.239%          | -0.060%         | 0.64%        | 0.02        | 689 / 1112          | 1369                    |
| T:roofT:0 | FAIL    | 1                    | 0.455%          | +0.022%         | 1.16%        | 1.50        | 706 / 901           | 1574                    |
| T:roofT:1 | FAIL    | 1                    | 0.426%          | -0.039%         | 0.61%        | 1.19        | 632 / 937           | 1239                    |

Gradients pass everywhere. Value: 2 of 96 row-channels miss (one per T class), by factors below 2. Cost on the runner:
forward (setup + solve) median 630-710 ms, max up to 1.1 s; with the adjoint about 1.2-1.6 s.
