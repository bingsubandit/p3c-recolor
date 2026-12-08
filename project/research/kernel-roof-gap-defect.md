# Kernel defect: staircase (theta < 90) with a cavity gap

Found while gating the roof cell solver (`app/src/lib/lightmodel/v2/cellroof.ts`). Independent reference:
`app/tests/helpers/roofTracer.ts`, a plain ray tracer of the physical geometry at alb 0 (no code shared with the
kernel or the cell). Runner: `app/sims/roof_tracer.sim.ts`. Kernel commit of the runs: d4df4c1 (TS kernel).

## Numbers (alb 0, theta 45, layer 0.2, far wall depth = wall depth, values as printed)

| mut, ri, psi, D, G            | tracer    | kernel    | cell      |
| ----------------------------- | --------- | --------- | --------- |
| 0.5, 0.3, 0, 0.6, 0.001       | 4.7653e-3 | 5.0000e-5 | 4.6672e-3 |
| 0.5, 0.3, 0, 0.6, 0.1         | 3.4792e-2 | 2.7100e-3 | 3.5195e-2 |
| 0.5, 0.3, 0, 0.6, 0.3         | 7.3679e-2 | 7.5300e-3 | 7.2889e-2 |
| 0.5, 0.3, 0, 0.6, 1           | 7.3679e-2 | 1.9360e-2 | 7.2889e-2 |
| 0.5, 0.99, 0, 0.6, 0.001      | 1.4753e-5 | 0         | 1.7428e-5 |
| 0.5, 0.3, 31.31, 1.26, 5.48   | 4.4066e-2 | 4.7801e-2 | 4.4117e-2 |
| 1.5, 0.554, 31.31, 1.26, 5.48 | 4.8723e-3 | 3.9396e-3 | 4.8535e-3 |
| 0.5, 0.3, -45.76, 1.26, 5.48  | 5.7400e-2 | 0         | 5.7628e-2 |

The cell agrees with the tracer (0.1% to 3%, 18% on the 1e-5 value); the kernel does not (a factor 10 low for
small gaps, +8% and -19% at the real roof geometry, 0 against 5.7e-2 for the T-class tilt). With ri = 0 and
alb > 0 the kernel and the cell agree (0.1 to 0.3%), so the defect is in the reflection and gap handling.

Size on the real classes (draw 81, channel 1, default parameters, ri 0.5541, 400k photons; cell at a coarse
setting n=6, nPhi=6, cone 3x6; the cell is physical but not independently validated at alb > 0):
F:roofF:0 cell 0.39486 vs kernel 0.33745 (+17.0%); F:roofF:1 0.03958 vs 0.04044 (-2.1%);
T:roofT:0 0.41131 vs 0.33203 (+23.9%); T:roofT:1 0.03529 vs 0.03587 (-1.6%). The white-far-wall classes
(:0) carry the effect; the black-far-wall classes (:1) hide most of it.

## What the kernel does (kernel.ts)

**Fixed** in `app/wasm/kernel.rs` (`gap_face`). The photon loop had moved there from `kernel.ts` (a bit-for-bit port);
the line numbers below are those of `kernel.ts` before the move. See "After the fix" at the end.

1. Free gap flight, lines 514-533: the photon flies in a straight line to the gap boundary measured in the depth
   frame d = x - j w of the layer it started in. If z crossed layer boundaries on the way, the frame of the
   landing point is recomputed (j changes by k), so the landing depth is shifted by k w. The photon then sits at
   the wrong depth, possibly deep inside a wall (a teleport), instead of at the first hit of the physical
   sawtooth wall face. It is exact only when the ray moves toward the larger sawtooth threshold.
2. Medium to gap Fresnel, lines 752-770 (and 806): reflection uses the plane x = j1 w + bd and flips ux, where j1
   is the layer at the END of the flight. A flight that left a wall through the underside of a block over the gap
   or far wall (a layer boundary, normal along z) is reflected as if it had hit a riser: ux flips where uz should.
   The reflection plane is also the end layer's, not where the ray crossed.
3. Layer crossing in solid, lines 718-731 (stairPass): the new frame can put the photon in the gap or terminal;
   it then takes the gap handling above.

Physics requires: a void ray hits the first solid face of the sawtooth (riser or underside), the Fresnel
reflection flips the component normal to that face, and no depth teleport.

## Test

`app/src/lib/lightmodel/v2/cellroof.test.ts`: two `it.fails` kernel-vs-tracer tests (gap 1 mm; tilt -45.76 with
gap 5.48 mm) that pass once the kernel is fixed; five cell-vs-tracer tests that pass now. Remove `.fails` after the fix.

## After the fix

Kernel against tracer, 4 M and 400 000 photons, rows of the table above in order (values as printed):

| tracer    | kernel    |
| --------- | --------- |
| 4.8020e-3 | 4.7635e-3 |
| 3.5152e-2 | 3.5163e-2 |
| 7.3713e-2 | 7.3673e-2 |
| 7.3713e-2 | 7.3673e-2 |
| 1.7356e-5 | 1.9500e-5 |
| 4.4060e-2 | 4.3947e-2 |
| 4.8537e-3 | 4.8805e-3 |
| 5.7331e-2 | 5.7172e-2 |

The last row also needed a second fix, in the outer-surface test: a flight that crossed a layer and left through the
top of a step stopped just short of it.

Roof classes of `tests/helpers/geometryClasses.ts` (truth draw 8, channel 1; kernel 1 M photons before, 2 M after;
cell at n = 8):

| class     | kernel before | kernel after | cell    |
| --------- | ------------- | ------------ | ------- |
| F:roofF:0 | 0.23824       | 0.29618      | 0.29712 |
| F:roofF:1 | 0.03314       | 0.03314      | 0.03299 |
| T:roofT:0 | 0.21295       | 0.30964      | 0.31110 |
| T:roofT:1 | 0.03364       | 0.03364      | 0.03357 |
