# G3: roofs, cell solver vs the full MC kernel

Run: GitHub Actions sim.yml run 47986151132, `GATE=g3`, one class per job, 2 000 000 photons x 4 seeds (201-204),
draws 81-88, 24 row-channels per class, cell solver at its roof defaults (n 6, nPhi 10, cone 4x8, tol 1e-4, decoupled
beams). Kernel commit of the reference: aff4e5c (roof-gap fix 3857c1f + aff4e5c; the kernel file was last touched there).
Rule: header of `app/sims/cell_gate.sim.ts` (committed in 04a1827 before the run; same as G2).

| class     | verdict          | value misses (of 24) | max abs rel err | mean signed err | max gradient err | miss factor |
| --------- | ---------------- | -------------------- | --------------- | --------------- | ---------------- | ----------- |
| F:roofF:0 | FAIL (miss > 2x) | 5                    | 0.590%          | +0.138%         | 1.35%            | 2.15        |
| F:roofF:1 | FAIL             | 4                    | 0.638%          | -0.258%         | 1.26%            | 1.75        |
| T:roofT:0 | FAIL (miss > 2x) | 11                   | 0.794%          | +0.116%         | 1.96%            | 3.59        |
| T:roofT:1 | FAIL             | 1                    | 0.435%          | +0.091%         | 0.94%            | 1.07        |

The gradient gate (5% or inside the MC CI) passes on every row-channel of every class. The value gate effectively
allows 0.2% after the 2 sd MC credit; the errors are of mixed sign and of the size of the cell's own discretisation
spread (roof-adjoint-cost.md: |L0 - L2| median 0.135%, max 0.49%), i.e. resolution, not a model error. Per-channel
means are +0.07..+0.3% (ch 0, 1) and about -0.05% (ch 2). Files: `cell_gate_g3_<class>.json/.txt`.
