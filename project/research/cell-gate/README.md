# Cell solver gates G1 and G2 (Dec 8 2026)

Solver: `app/src/lib/lightmodel/v2/cell2d.ts` (2D S_N, upwind DG Q1, GMRES, AD tail, adjoint). Gate script and rules: `app/sims/cell_gate.sim.ts` (rules committed in a719ef5 before the G2 run). Draws 81-88 only.

Kernel used as MC reference: current TS kernel, `kernel.ts`/`types.ts` last changed at d4df4c1 (unchanged through a719ef5). G2 run 47955799634 (ref main at a719ef5), convergence run 47955803204. Statistics only; timings of MC are not claimed.

G1 (local, files `cell_gate_g1_*`): F:wall:0 PASS: worst abs 4.2e-6, worst rel 0.0129 %, adjoint vs FD worst 0.0094 %, forward median 230 ms, max 345 ms (dev box, single thread). Extra: F:skinK:0 PASS (1.8e-5, 0.009 %, grad 0.096 %, fwd max 123 ms); F:skinW:0 PASS (3.8e-5, 0.032 %, grad 0.42 %, fwd max 164 ms).

G2 (per class, 24 row-channels, 4 seeds): F:wall:1 PASS (4M photons; max |err| 0.26 % before MC credit, grad err max 0.61 %, miss factor 0.42, cell median 541 ms incl. adjoint); F:skinK:1 PASS (4M; 0.10 %, 0.40 %, 0.03, 184 ms); F:skinW:1 PASS (2M; 0.19 %, 2.30 %, 0.09, 252 ms).

Defaults: n=10 polar nodes, nPhi=10 azimuths (GL, clustered p=3 at uz=0), cone 4x8, tauZ 0.1 / hz 0.03, tau0 0.1, rho 1.3, hx 0.1, buffer 0.3, GMRES tol 1e-6. Convergence tables: `cell_gate_conv_*` (buffer 0..1.2, n, nPhi, phiP, z, x, cone). Notes: azimuth clustering at uz=0 is essential (plain GL/midpoint in phi converged slowly, 1-2 % off at nPhi 6); g != 0, roofs, z-split cores, windows unsupported.
