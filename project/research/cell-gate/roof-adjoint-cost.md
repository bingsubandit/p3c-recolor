# Roof cell solver: adjoint and cost (cell vs itself, no MC)

Scripts: app/sims/cell_roof_adj.sim.ts, app/sims/cell_roof_conv.sim.ts (draw 81 ch 0-2; fine reference n16 nPhi16 cone 6x12 tau0 0.05 hx 0.05 hz 0.02).

## Adjoint vs central finite differences of the cell (coarse n6 nPhi6 cone 3x6, mesh frozen with CellOptions.meshMut)

- ADJSUM F:roofF:0 worst 0.001% PASS
- ADJSUM F:roofF:1 worst 0.001% PASS
- ADJSUM T:roofT:0 worst 0.001% PASS
- ADJSUM T:roofT:1 worst 0.001% PASS

96 row-channels (4 classes x draws 81-88 x 3 channels), gate 1% norm error. With the mesh free, FD differs from the adjoint by up to 80% (the graded mesh moves with mut; a discretisation artefact of the FD that shrinks with a finer mesh), so the gate freezes the mesh.

## Convergence vs the fine reference (worst abs % over 4 classes x 3 channels, median ms setup+fwd; timings are noisy)

```
base 6/6/3x6     worst 0.795 median ms 187
default          worst 0.26 median ms 422
n 4              worst 1.478 median ms 138
n 8              worst 0.855 median ms 194
nPhi 4           worst 5.977 median ms 137
nPhi 8           worst 0.626 median ms 197
cone 2x4         worst 1.134 median ms 125
cone 4x8         worst 0.99 median ms 236
tau0 0.2         worst 1.082 median ms 145
tauZ 0.2         worst 0.856 median ms 148
tauZ 0.05        worst 0.783 median ms 224
hx 0.2           worst 0.89 median ms 135
rho 1.6          worst 0.878 median ms 154
tol 1e-4         worst 0.787 median ms 123
tol 1e-3         worst 1.218 median ms 128
n10 p6 c3x6      worst 0.86 median ms 307
n6 p10 c3x6      worst 0.421 median ms 272
n10 p8 c3x6      worst 0.515 median ms 385
n8 p8 c3x6       worst 0.514 median ms 328
n10 p10 c3x6     worst 0.495 median ms 421
n10 p10 c2x4     worst 0.769 median ms 387
n12 p12 c3x6     worst 0.599 median ms 566
n8 p8 c4x8 tol4  worst 0.561 median ms 286
n6 p8 c4x8       worst 0.658 median ms 257
n6 p10 c4x8      worst 0.288 median ms 282
n8 p10 c4x8      worst 0.512 median ms 286
n6 p12 c4x8      worst 0.343 median ms 279
n6 p10 c5x10     worst 0.325 median ms 262
n6 p10 c6x12     worst 0.383 median ms 395
n10 p10 c4x8 t4  worst 0.271 median ms 283
```

Nothing reaches 0.1%; the best is about 0.26% (default n10 nPhi10 cone 4x8, about 420 ms; tol 1e-4 about 280 ms). The error is spatial, angular and cone together.

## Update: decoupled camera beams, defaults, error estimate

- Roofs now solve the passive camera beams once outside the S_N GMRES (`CellOptions.decouple`, default true; block back
  substitution in the adjoint). Values and gradients equal the monolithic solve to 1e-7 relative (checked at tol 1e-9
  on 6 row-channels). Time gain is modest, 0-25% of the forward, because setup (element matrices, mesh) is a large share.
- Roof defaults: n 6, nPhi 10, cone 4x8, GMRES tol 1e-4 (flat rows keep n 10, tol 1e-6). Adjoint gate at these defaults,
  4 classes x draws 81-88 x 3 channels: worst gradient norm error 0.029%, 0.035%, 0.026%, 0.096% (gate 1%).
- Error of the chosen settings (app/sims/cell_roof_rich.sim.ts): three refinement levels in mesh, polar, azimuth and cone
  together (L0 = the chosen settings, L2 = n 11, nPhi 20, cone 7x15, tau0 0.05, hx 0.05, hz 0.014). The sequence is NOT
  asymptotic (22 of 24 row-channels are non-monotone, level to level scatter of about 0.1-0.4%), so Richardson or Aitken
  extrapolation is not valid. Reported instead: |L0 - L2| / L2 over 24 row-channels (draws 81-82): median 0.135%,
  p90 0.29%, max 0.49%; |L1 - L2| / L2 median 0.113%, max 0.51%, so the reference itself is uncertain at about 0.1%.
- Cost with the defaults (setup + forward, ms, draws 81-88 x 3 channels): F:roofF:0 median 170 (max 301), T:roofT:0 195
  (258), F:roofF:1 262 (339); T:roofT:1 not completed in that run (about 200-300 in earlier runs). The dev box is noisy.
