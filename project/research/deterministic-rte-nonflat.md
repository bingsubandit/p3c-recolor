# Deterministic radiative transfer for the non-flat geometry classes (Dec 7 2026)

Question (lead, Dec 7): can a deterministic, noise-free, differentiable solver of the radiative transfer equation (RTE) replace or mostly replace the Monte Carlo kernel (`app/src/lib/lightmodel/v2/kernel.ts`) for the geometry classes that adding-doubling (`ad.ts`) does not solve exactly: mixed walls and skins (layer-periodic in z), 45 degree roofs (staircases, solo and mixed), and the wedge over a white core with a lateral K|W edge? Research and plan only; no code was changed. Priority from the lead: mixed (layer-alternating) walls and skins are a main target.

## 1. Conclusion

Yes for every plate class except the rows with a single lateral or vertical edge (T:wedgeW, z-split cores), and those are few.

- **One solver covers the mixed walls, mixed skins and all roofs exactly** (up to a controllable discretisation error): a 2D discrete-ordinates solve on one periodic unit cell of the cross-section. The shapes are extrusions along the wall direction y and periodic along the face, so the problem is a 2D cell with 3D directions. The cell is one layer period: P = 0.2 mm tall for walls, and for roofs one step with a shifted-periodic boundary (shift w = P / tan(theta) = 0.2 mm at 45 degrees). It spans the depth of the structured region plus a 0.3 mm buffer of the backing. The homogeneous backing behind it enters as the adding-doubling reflection operator AD already computes (`adTail`, Fourier mode 0). The spatial scheme is upwind discontinuous Galerkin (linear or bilinear elements). Its iteration is GMRES around transport sweeps, with diffusion synthetic acceleration (DSA) if the white-rich cells need it.
- **Gradients**: one adjoint solve per row and channel gives the exact derivative of the discrete solution with respect to every mu_t, albedo, g and ri in the cell. The cost is about one more forward solve. There is no score-function noise, and no importance-sampling ESS collapse on white cores.
- **Cost estimate (not measured)**: 50 to 250 ms per row and channel forward, and the same again for the adjoint, in single-thread JS (section 4). That is slower than AD (1 to 4 ms) and slower than MC at 4000 photons (8 to 30 ms for these classes). But MC at 4000 photons has a standard deviation of roughly 5 % of the value on these rows. To reach 0.5 %, MC needs about 10^6 photons, which is 2 to 8 s. At equal accuracy the deterministic solve is 10 to 50 times cheaper, and it comes with exact gradients.
- **Fourier-mode or transfer-matrix adding-doubling for the z-periodic laminate is exact in principle but rejected for the browser.** Its state is (lateral harmonic or zone) x (polar) x (azimuth), because a lateral harmonic breaks azimuthal symmetry. That is 700 to 2000 states, and doubling is O(D^3) per step: 10^10 to 10^11 flops, 20 s to minutes per row and channel. Keep it only as a possible offline cross-check.
- **Homogenisation is not adequate for mixed walls.** mu_t * P runs from 0.3 (cyan, red channel) to 5 (black). Homogenisation needs mu_t * P << 1. The AD gate confirms this: AD_lo is off by 10 to 13 % of the value on F:wall:1 and F:skinK:1, with gradient errors near 37 %.
- **MC can shrink to (a) an offline reference for gates and nightly verification, (b) the edge rows (T:wedgeW, z-split cores; or a larger non-periodic 2D solve, about 1 s, if those rows matter), and (c) future 3D box geometry (lateral leakage).** The fit no longer needs MC on plate rows outside (b).
- **Accuracy target ("adequate")**: per row and channel, the solver's error against a high-photon MC reference is at most 0.5 % relative and at most 0.5 observation sd. Gradient error is at most 5 % (norm ratio). The effect on the 120 off-plate held-out predictions is at most 0.1 dE00 median and 0.3 p95. Section 5 gives the reasoning. Today's AD_lo misses this by 20 to 40 times on mixed walls and roofs, so a gap correction remains necessary until this solver passes.
- **Verification needs more photons than the AD gate used.** At 200 000 photons the MC sd on F:wall:1 is about 0.0005 on 0.073 (0.7 %), so a 0.5 % gate cannot be checked there. The gates below use 2 to 5 million photons per class, on GitHub Actions.

## 2. The numbers this has to beat (from `project/research/ad-gate/summary.txt`)

| class | what it is | AD (R, G, B) | mean abs gap MC - AD | gap / value | grad gap / grad AD (mean, max) |
|---|---|---|---|---|---|
| F:wall:1 | mixed 3-wall face, 90 deg, cavity | 0.020 0.039 0.073 | 0.0019 0.0045 0.0094 | 9-13 % | 0.37, 0.56 |
| F:skinK:1 | mixed skin over K core | 0.020 0.039 0.072 | 0.0017 0.0041 0.0079 | 8-11 % | 0.38, 0.55 |
| F:skinW:1 | mixed skin over W core | 0.022 0.040 0.084 | 0.0074 0.0162 0.0212 | 25-41 % | 0.34, 0.70 |
| F:roofF:0 | solo roof 45 deg | 0.053 0.31 0.63 | 0.0084 0.045 0.113 | 14-18 % | 0.45, 0.68 |
| T:roofT:0 | solo roof seen from above | 0.053 0.32 0.64 | 0.0087 0.058 0.122 | 16-19 % | 0.69, 1.15 |
| F:roofF:1, T:roofT:1 | mixed roofs | 0.02-0.08 | 0.003-0.019 | 10-23 % | 0.23-0.25 |
| T:wedgeW:0:1 | top wedge, K|W edge window | 0.28 0.69 0.83 | 0.003 0.005 0.006 | 0.7-1 % | 0.13, 0.57 |

The 1D classes (F:wall:0, F:skinK:0, F:skinW:0, T:top:0/1) agree with MC within noise. T:wedgeK has gaps of 0.0001 to 0.0005. The tail gate (sim.yml 47917037291) showed that ending the MC path at a white core with AD's mode-0 reflection operator agrees with the full kernel on F:skinW:1 (|z| <= 0.9 at 200 000 photons). The tail draws the return height uniformly in the layer, which is a projection onto lateral mode 0, so this is direct evidence that mode-0 coupling at a homogeneous core works. It fails on T:wedgeW (green z 4.5 to 5.5) because a 1D tail cannot see the lateral edge.

Physical scales from the prior (`app/src/assets/model_cone.json`; truths vary these by exp(0.3 N(0,1)) in log mu_t and 0.5 in logit albedo):

- mu_t runs from 1.35 to 24.5 /mm, with g = 0. The mean free path runs from 0.04 mm (black) to 0.74 mm (magenta, red channel).
- Albedo runs from 0.27 (black) to 0.9993 (white). For white, mu_a is about 0.005 to 0.01 /mm, so the diffusion length is about 2 to 3 mm.
- Layer P = 0.2 mm, wall depth 1.2 mm, cone half-angle 19.47 deg, 45 degree roofs over a cavity.

So mu_t * P runs from 0.3 to 5, and one black sub-layer at 10 % (0.02 mm) is 0.4 to 0.5 optical depths. In a black-striped mixed wall, light below the surface sees stripes it cannot average over. This is why homogenisation fails and why the gap is worst with black.

## 3. Deterministic solvers that fit the geometry (all listed before choosing)

Geometry facts that decide the choice:

- The kernel's face geometry (`kernel.ts:17-21, 416-461`) is invariant along y. Walls are periodic in z with period P. The roof staircase is periodic along the face with the lattice vector (w, P), and a void wedge lies between the steps and the macro plane. Photons leave a facet into the void and may re-enter a lower step (`kernel.ts:487-503`).
- The facets reflect with a constant probability ri, specularly. There is no refraction and no entry loss (`kernel.ts:634-660`).
- Backings (solid, cavity, infill, mirror, lambert, escape) are laterally uniform, except the z-split core and the top-mode K|W window, which have one edge each (`types.ts` ZCore, ObsWindow).

| # | Solver | Fits which classes | Verdict |
|---|---|---|---|
| S1 | 1D adding-doubling (Prahl 1993; van de Hulst 1980; delta-M, Wiscombe 1977) | 1D rows | **Keep** (exact, 1-4 ms). It also supplies the tail operator for every other solver. |
| S2 | AD with homogenised laminate, roof as a tilted slab (today's AD_lo) | all, approximate | **Low fidelity only.** 9-41 % value error, 23-115 % gradient error (section 2). |
| S3 | Homogenisation or effective medium of the periodic laminate (Dumas and Golse 2000; Bal 2001 and later; atomic mix and Levermore-Pomraning closures for binary media, Pomraning 1991) | mixed walls and skins | **Rejected as exact.** The theory needs period << mean free path. Ours is 0.3-5 mean free paths. A corrector expansion has no small parameter here. |
| S4 | Fourier-mode (laterally periodic) adding-doubling or transfer matrix (matrix-operator method; spatial-frequency RTE, Liemert and Kienle 2013; the RCWA analogue in wave optics) | walls, mixed skins; roofs with a staircase layer | **Exact, too slow online.** The state is harmonics or zones x polar x azimuth, D of about 700-2000, and doubling is O(D^3). Sharp sub-layer edges give Gibbs ringing in a Fourier basis (M >= 16 harmonics for 1 %). 20 s to minutes per row and channel. Offline cross-check only. |
| S5 | **2D discrete ordinates (SN) on the periodic cross-section cell**, upwind DG in space (Lewis and Miller 1984; Adams 2001 for thick diffusive cells), GMRES with sweeps plus DSA (Adams and Larsen 2002; Wang and Ragusa 2010 for DG-consistent DSA) | mixed walls and skins, solo and mixed roofs, cavity far walls | **Recommended.** Exact up to discretisation (h, S order). Periodic and shifted-periodic boundaries are index maps on a structured grid. The void wedge is an exact per-direction ray map. Facet ri is a partial-reflection interface flux. The adjoint gives exact discrete gradients. |
| S6 | 2D method of characteristics (MOC) on the same cell (Askew 1972; Boyd et al. 2014, OpenMOC; Ferrer and Rhodes 2016, linear source; CMFD acceleration) | same as S5 | **Exact alternative.** It handles the diagonal macro plane and voids natively. Cyclic track laydown for periodic, reflective and partial-reflective interfaces is more work. Choose it if S5's void handling or thick-cell accuracy disappoints. |
| S7 | SHDOM, mixed spherical-harmonic and discrete-ordinate, periodic in 2D and 3D (Evans 1998) | same as S5 | Proven design for periodic 2D RT (atmospheric). A good reference design for S5's source representation. Its adaptive grid is unnecessary for a 0.2 mm cell. |
| S8 | Full PN spherical harmonics in 2D | walls | **Rejected.** Voids (roof wedge, cavity) are ill-conditioned in PN. Specular facets need high N. No gain over S5. |
| S9 | Simplified PN (SP3) and diffusion (Larsen, Morel and McGhee 1996; McClarren 2010) | none exactly | **Rejected as solver.** These are asymptotic in near-diffusive media. Our dark channels have albedo 0.27-0.56, the colour is set within 1-2 mean free paths of the face, and K|W interfaces have high contrast. Expected errors are several % to tens of %. Use only as DSA preconditioner or control variate. |
| S10 | Kubelka-Munk, two-flux | none | **Rejected** (diffusive limit of S1; methods audit section 5). |
| S11 | Tilted-slab AD plus a staircase-interface BSDF (V-groove multiple bounce: Xie and Hanrahan 2018; masking and shadowing, Heitz 2014) | solo roofs | **Approximate.** It needs tooth height (0.14 mm normal to the face) << mean free path. True only for the clearest channels (cyan red, magenta red, yellow green). For white and black, the teeth are themselves scattering medium. It also cannot represent the stepped recipe/backing boundary at depth. Rejected. |
| S12 | Layered-BSDF graphics methods: Jakob et al. 2014 (Fourier-azimuth AD), Zeltner and Jakob 2018 (layer laboratory), Belcour 2018 (statistical moments), Guo, Hasan and Zhao 2018 (position-free MC) | 1D only | **Not applicable.** All are plane-parallel. Jakob 2014 is S1 with a Fourier azimuth basis. Belcour is approximate. Guo 2018 is MC, so not noise-free. |
| S13 | Differentiable MC with smooth fixed-seed estimators (ratio tracking, path replay; methods audit 2.3) | all | Still MC: noisy, variance grows off the anchor. A complement, not a replacement. |
| S14 | Non-periodic 2D SN on a wide lateral domain (+-3 to 5 white diffusion lengths, about +-10 mm) | T:wedgeW, z-split cores | Exact but about 10x the cell cost (about 0.5-2 s per row and channel). Optional (step 6). |

Citations are from memory of the papers (authors, year, venue). I did not resolve their DOIs in this session, except those already cited in `methods-audit-2026-12.md`.

## 4. Per-class recommendation and cost

Cost model for S5 (single thread JS, scalar, about 0.5-1 Gflop/s; an estimate, not measured):

- Mesh: the cell is 0.2 mm (z) by 1.2 + 0.3 mm (depth). In z there are 10-16 cells, with faces aligned to every sub-layer boundary (the stack's `zend`). In depth there are 30-40 cells, graded from 0.01 mm at the face to 0.08 mm deep. That is about 400-600 cells with 4 bilinear DG unknowns each.
- Angles: a product quadrature on the half sphere uy > 0 (y symmetry), about 96 directions (S12-like). Isotropic scattering needs only the scalar flux moment, so a sweep is about 5-10 Mflop, 5-15 ms.
- Iterations: GMRES needs 10-30 sweeps. A white-rich cell (albedo 0.999) without DSA may need 50 or more. Forward is 50-250 ms and the adjoint about the same.
- Roofs: the cell is one step (0.2 x 0.2 mm at 45 deg) plus the recipe band (1.2 mm horizontal), the stepped recipe/backing boundary and a buffer. The macro-plane void wedge is a precomputed per-direction facet-to-facet or escape map, which does not depend on the parameters. Cost is similar to walls, 80-250 ms.
- Camera cone: the uncollided beam over the 19.47 deg cone (tilt psi) is computed analytically as a first-collision source, by ray marching through the piecewise constant cell. Cone integration uses about 6x8 directions, the same interpolation idea as AD's extra directions. This removes ray effects from the collimated input.
- Output: escape through the macro plane, checked against energy balance (in - absorbed - back losses).

| class                                             | solver                                                                                                                                                                 | exact?               | estimated ms per row-channel (fwd + adjoint)                 | exact gradients |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- | ------------------------------------------------------------ | --------------- |
| F:wall:0, F:skinK:0, F:skinW:0, T:top:*, T:wedgeK | S1 AD (unchanged)                                                                                                                                                      | yes                  | 1-4 (+ FD today; an AD adjoint would give exact derivatives) | yes             |
| F:wall:1, F:skinK:1 (mixed walls and skins)       | S5 cell (laminate + 0.3 mm of backing) + mode-0 AD tail                                                                                                                | yes (discretisation) | 100-500                                                      | yes (adjoint)   |
| F:skinW:1                                         | S5 cell over the skin + 0.3 mm of the W core, AD tail for the rest of the core                                                                                         | yes                  | 80-300                                                       | yes             |
| F:roofF:0/1, T:roofT:0/1                          | S5 skewed-periodic step cell + void map + AD tail                                                                                                                      | yes                  | 150-500                                                      | yes             |
| cavity far wall (behind a face)                   | in the same cell. The gap is a void with an exact periodic shift per direction (z shift G uz/ux); the far wall is a second laminate block; the terminal is the AD tail | yes                  | +30 %                                                        | yes             |
| T:wedgeW, z-split face cores (one edge)           | MC full kernel at the stage anchor, as now (or S14 later)                                                                                                              | MC / yes             | MC / 1000-4000                                               | no / yes        |

Why a 0.3 mm buffer is enough: in a homogeneous backing, lateral harmonic n of the field decays at least as exp(-k_n d), with k_1 = 2 pi / P = 31 /mm for walls and 22 /mm for the roof period of 0.28 mm. Over a 0.3 mm round trip that is below 1e-5, so everything past the buffer couples through mode 0 only, which AD supplies. The tail gate on F:skinW:1 passed with no buffer at all (section 2).

Parallelism: rows and channels are independent. Four web workers give about 4x, and WebGPU (`gpu-acceleration.md`) could take the sweeps later. Plate row counts by class were not counted here (open item). At about 100 non-1D row-channels per Jacobian, that is 10-50 s per LM iteration on 4 workers. This is comparable to today's 4000-photon pass, with zero noise.

## 5. What accuracy is "adequate"

Scales, from our own runs:

- Observation noise in the synthetic studies is 0.003-0.004 relative (`simulateObs` noise; E1b/E2 setup).
- The MC sd at the fit's own counts is about 5 % of the value at 4000 photons and about 2.5 % at 40 000 on F:wall:1. That is the MC "noise floor" every MC route lives with today.
- Model error on synthetic held-out sets: about 0.7-1.8 dE00 median at 40 000 photons (E1/E1b). Real data are larger (several dE00).
- Sensitivity of colour to an absolute error dR: dL* = (116/3) R^(-2/3) dR. That is about 285 dR at R = 0.05 and about 530 dR at R = 0.02. So 0.001 absolute is 0.3-0.5 L* on dark and black-striped rows, which is why the target must be relative, not absolute.

Rule. The solver error must not be a visible part of either the fit residual or the held-out error:

1. Value error at most 0.5 % relative per channel, and at most 0.5 obs sd. It then adds at most 25 % in quadrature to the residual sd and at most about 0.1 L* on R = 0.02.
2. Gradient error at most 5 % in norm ratio. Gauss-Newton tolerates this; today's 37-115 % does not.
3. Held-out: at most 0.1 dE00 median and 0.3 dE00 p95 on predictions made with the same parameters.

A solver that only reaches 1-2 % would still beat the MC noise at 40 000 photons and would be "mostly adequate" as the low fidelity of the hybrid, with a much smaller gap. Accepting such a floor as the final model is an owner decision (open question 1).

## 6. Plan (each step is its own implementer brief; synthetic data only; no locked set)

1. **Spike: S5 on a homogeneous wall cell (P x depth, periodic, solo recipe).** Gate G1 (no MC needed): it equals AD (S1) within 1e-4 absolute and 0.1 % relative on 8 prior draws (seeds 81..88), all three channels, all backings in the classes. The adjoint gradient equals central differences of S5 within 1 %. Report ms per row-channel. Stop if G1 fails after a mesh and S-order refinement study, or if the cost is over 500 ms forward. Then switch the scheme to S6 (MOC) or report.
2. **Laminate (mixed walls and skins, cavity far wall, AD tail).** Gate G2 against the full kernel at 2-5 million photons x 4 seeds per class (sim.yml, one job per class; draws 81..88, never 71..78): F:wall:1, F:skinK:1 and F:skinW:1 meet the section 5 rule (|S5 - MC| <= max(3 sd, 0.5 %) per channel; gradient norm ratio against CRN finite differences of MC at the same counts <= 5 %, or within the MC CI). Also run a buffer study (0, 0.15, 0.3, 0.6 mm) and a mesh and S-order convergence table. Stop if a class misses by more than 2x after refinement: report the residual with its likely cause (angular, spatial or buffer).
3. **Roofs (staircase cell, void map, stepped backing boundary).** Gate G3, as G2, on F:roofF:0/1 and T:roofT:0/1, including psi tilts. Stop as in step 2.
4. **Speed.** Measure G1-G3 timings in the browser build (node is fine), with and without DSA. Budget: median 250 ms forward per row-channel. Stop if over 1 s and report which part dominates.
5. **Fit wiring, as a new route 'cell' in `hybrid.ts` routing (after the current hybrid work lands).** Values and adjoint gradients come from S5. MC is kept only for edge rows. Then pre-register E3 _before any run_: fresh truths (not 71..78, not 81..88; grep as in E2), the E2 held-out set scored by MC at 40 000 photons with common seeds, variant S (cell route) against H and C at equal wall time, and the same paired bootstrap and accept rule as E2. Score once.
6. **Optional, only if edge rows matter in E3's per-row diagnostics: S14 for T:wedgeW and z-split cores.** Gate as G2 on T:wedgeW:0:1. Otherwise MC stays for them.
7. **MC role afterwards.** The kernel stays the reference. Nightly verify (`verify-nightly.yml`) adds a per-class S5-versus-MC check at 10^6 photons and the 3D lateral-leakage work. Nothing in the browser fit calls MC on plate rows except edge rows.

## 7. Rejected alternatives (summary)

- Better homogenisation for AD_lo (S2/S3). There is no small parameter, and black stripes are the worst case.
- Fourier/transfer-matrix AD (S4) online. It is O(D^3) with D about 10^3.
- SP3 and diffusion (S9) as the solver. They fail at low albedo and near the face.
- Staircase BSDF plus tilted slab (S11). The teeth are not thin against the mean free path.
- Graphics layered-BSDF methods (S12). They are plane-parallel only.
- Keeping AD + MC gap as the final architecture. The gap gradient is 37-115 % of AD's, so the MC gap must be re-measured often, and its noise and W-core ESS problems stay.

## 8. Open questions

1. Owner decision if steps 2-3 reach only 1-2 %: accept that error floor in exchange for noise-free fits, or keep the MC gap on top of S5?
2. Plate row counts per class (cost per LM iteration). Not counted.
3. Are the edge rows (T:wedgeW, z-split cores) informative enough to warrant S14, or is MC at the anchor fine?
4. Interface planes rLayer and rLoop stay 0 by owner decision. S5 could represent them later as partial-reflection faces at layer planes, like facets. Not assessed further.

## 9. What was not checked

- No code was written or run. All costs are estimates from flop counts, and accuracy claims for S5 and S6 rest on the literature and on the tail-gate evidence for mode-0 coupling. Steps 1-3 are where these get measured.
- I read `kernel.ts` (header, launch, facet and staircase code), `ad.ts` (header), `hybrid.ts` (header), `types.ts`, `geometryClasses.ts`, `ad_gate.sim.ts`, `ad-gate/summary.txt`, and `fit-methods-literature.md` (conclusion, E2 sections). In `methods-audit-2026-12.md` I read sections 2.3, 5 and 6.
- I did not read the kernel's cavity and far-wall code paths in detail, or the deposit and dispersed-material handling. I did not read the backing definitions of every class (the cavity gap width in particular).
- Literature is cited from memory, and DOIs were not resolved this session.
- No locked test set, plate v3 photo or held-out score was looked at.
