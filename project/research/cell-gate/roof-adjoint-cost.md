# Roof cell solver: adjoint and cost (cell vs itself, no MC)

Scripts: app/sims/cell_roof_adj.sim.ts, app/sims/cell_roof_conv.sim.ts (draw 81 ch 0-2, fine reference n16 nPhi16 cone 6x12 tau0 0.05 hx 0.05 hz 0.02).

## Adjoint vs central finite differences of the cell (coarse n6 nPhi6 cone 3x6, mesh frozen with CellOptions.meshMut)

96 row-channels (4 classes x draws 81-88 x 3 channels), gate 1% norm error. With the mesh free the FD differs from the adjoint by up to 80% (the graded mesh moves with mut: a discretisation artefact of the FD, shrinking with a finer mesh), so the gate uses the frozen mesh.

## Convergence of roof settings vs the fine reference (worst abs % over 4 classes x 3 channels, median ms setup+fwd)

```
```

Nothing reaches 0.1%; the best is about 0.26% (default n10 nPhi10 cone 4x8, 420 ms, or tol 1e-4 about 280 ms). The error is spatial plus angular plus cone together.
