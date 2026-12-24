# Methods audit: canonical formulations against what p3c-recolor does (Dec 7 2026)

Research and plan only; no code changed. Brief from the lead, after Maia's instruction of Dec 7: "What we are doing still generalizes to known mathematical problems and techniques in inverse rendering, calibration, etc. Make sure we are using the correct foundational methods rather than bandaid-fixing custom logic across the board." Added scope: should calibration use video instead of photos (section 2b).

Honest evaluation: this audit is about methods. It uses no plate v3 A' score, no `predictions*.json` value and no locked or held-out result. The only numbers quoted are synthetic method studies (`fit-methods-literature.md`, `fit-early-stop.md`). Every experiment proposed below is scored on synthetic truths with fresh seeds, on cross-validation inside Prusa's fitting set (row-disjoint folds, not by filament; corrected Dec 16), or on a new print with pre-registered predictions. Locked sets are scored once at the end of each change.

## 1. Conclusion

The project is closer to canonical practice than its size suggests. The light model is a Monte Carlo solution of the radiative transfer equation (RTE). The fit is MAP Levenberg-Marquardt on a sample-average approximation with common random numbers, and has a Laplace posterior. The camera fit is the normalised DLT with a reprojection refinement. Model selection is pre-registered cross-validation. These parts need no rewrite.

The custom logic sits in four places:

1. **The photo pipeline is sequential.** It normalises, then propagates sigma through a stack of hand rules: the glare kappas, `SIGMA_CALIBRATION` 0.62 (which shrinks sigma) and then a Birge ratio (which inflates it), the exclude-at-2.5 cut-off, sigma ×2 on clipping, and fixed Lab sigmas of 1.2 and 1.5. The canonical formulation is one joint likelihood. In it, the photo nuisances (field, gain, black and flare offset, sheen) are estimated with the optics, and the linear ones are eliminated by variable projection. This is photometric bundle adjustment over a known scene.
2. **The kernel's sample path is not smooth in its parameters at fixed seeds.** The extinction `mu_t` acts through binary null-collision decisions (`kernel.ts` null-collision test). R and Ri are sampled at their own value, so the score function fails at R = 0, hence the R floor of 0.005. The canonical fix is parameter-independent sampling with weights (ratio or weighted tracking, a fixed-proposal Bernoulli). The code already does this for the Lambert backing (`lambertWeight`). It makes the SAA cost smooth, which is what LM assumes. It is the root of the under-converged 4000-photon default.
3. **Missing physics is patched with empirical corrections.** The black patch and the `'physical'` black terms, the bleed coefficient beta (a stand-in for lateral transport in a laterally infinite 1D kernel), the 30-degree `effectiveAngle` blend with `roofWeight`, and the opacity-role thresholds. Their canonical replacements are already partly planned: general deposit and interface terms, the 3D box kernel and a fitted angle response.
4. **The priors are hand set.** The prior sds (log mut 0.7, logit albedo 1.5, Ri 0.15, gamma 0.1, gain 0.2, sheen 0.02) and the power-law hex+TD prior are chosen by hand. The canonical form is a hierarchical (empirical-Bayes) population prior conditioned on hex and TD. In it, the TD enters as a simulated observation of its own measurement experiment, not as a regression feature.

One generality question was never asked: the light model is three independent RGB channels. Beer-Lambert on broad bands is not multiplicative for stacked sub-layers with different dyes (the band average of a product is not the product of band averages). The canonical model is spectral transport integrated against the camera's sensitivities. This needs a cheap synthetic diagnostic before any decision (section 3).

**Capture modality (Maia's video question):** multi-view RAW stills, not video. Use 3 to 5 viewpoints of the same plate under one fixed lamp, Bayer DNG from a third-party app (the iPhone 16 has no ProRAW), with exposure and white balance locked. The joint likelihood then separates sheen from body colour through its view dependence. Video only degrades the radiometry (section 2b).

## 2. Component audit

Legend: **Gap** none / minor / band-aid. **Priority** P1 changes correctness or generality, P2 robustness, P3 hygiene. "Keep" marks parts that are canonical and must not be rewritten.

### 2.1 Photo geometry

What we do:

- `fitCamera` (`app/src/lib/calibration/v3/camera.ts:109-189`) fits a normalised DLT from at least 6 clicked points (smallest eigenvector of A'A, Hartley normalisation). It then runs LM on the reprojection error (`camera.ts:181-183`, `lm` at `camera.ts:213`).
- The option `principal` gives a constrained pinhole with 7 parameters: f, rotation, translation, square pixels, no skew and a fixed principal point (`camera.ts:192-201`, `fitPinhole` at `camera.ts:312-368`).
- There is no lens distortion model. The DNG decoder applies the vignetting opcodes but not `WarpRectilinear`; for a required opcode it only warns (`raw/dng.ts:289`, `raw/dng.ts:547`).
- Corner snap: sub-pixel edge crossings, a robust line per edge family and their intersection (`cornerFit.ts:1-3`).
- Gate: a chi-square of the residuals over the click sigmas, with p < 0.01 blocking (`quality.ts:223-312`, Wilson-Hilferty critical values at `quality.ts:229`), plus held-out check corners at no more than 1.5 px (`quality.ts:26-33`).
- Placement sigma: a 12-draw Monte Carlo of the camera fit (`measure.ts:26-27`, `measure.ts:43`).
- Six clicks per photo are required (`measure.ts:23`).

Canonical formulation:

- Perspective-n-Point with known or estimated intrinsics and radial distortion: Zhang's model, Brown-Conrady terms, and IPPE for planar targets. Intrinsics come from EXIF and the DNG lens opcodes, or are estimated once per phone.
- Features are detected automatically from fiducials (AprilTag or ArUco) rather than clicked.
- Bundle adjustment across the frames of one session: shared intrinsics, one pose per frame.
- The gate is the chi-square of the BA residuals, with covariance propagation by first-order J Σ J'.

References: Hartley and Zisserman, _Multiple View Geometry_, ch. 4 and 7 ([book page](https://www.robots.ox.ac.uk/~vgg/hzbook/)); Zhang 2000 ([MSR](https://www.microsoft.com/en-us/research/publication/a-flexible-new-technique-for-camera-calibration/)); Triggs et al. 2000, "Bundle adjustment, a modern synthesis" ([doi](https://doi.org/10.1007/3-540-44480-7_21)); Olson 2011, AprilTag ([page](https://april.eecs.umich.edu/papers/details.php?name=olson2011tags)).

Gap: minor. Normalised DLT plus LM is the "gold standard" algorithm of Hartley and Zisserman (keep it), and so are the corner snap and the chi-square gate. The gaps:

- No distortion model.
- 6 clicks and an 11-parameter DLT leave the chi-square 1 degree of freedom, so the gate has almost no power. The pinhole option leaves 5.
- Frames are registered one by one, not by bundle adjustment.
- Clicks are a usability cost and a source of error that fiducials remove.

Cost and risk of switching:

- Printed fiducials (2 to 3 tags per piece, in K on W) are a small plate-generator change, but they change the plate, and plate v3 is already printed.
- A distortion term (k1, k2) inside the pinhole LM is about 50 lines.
- BA over 3 to 5 frames is small: 7 to 9 shared intrinsics and 6 pose parameters per frame.
- Risk: low.

Priority: **P2**. Fiducials and multi-view BA become P1 if the multi-view protocol of section 2b is adopted, since tracking 5 views by hand is not practical.

### 2.2 Photometric calibration

What we do: a sequential chain (`project/research/robust-photo-pipeline.md`).

- **Illumination field.** Huber IRLS of log luminance on the white pins, with the polynomial order chosen by leave-one-pin-out (`field.ts:2`, `field.ts:94-95`). It is a luminance-only field.
- **Glare.** Hand-tuned gains and floors: `kappaMedian` 0.4, `kappaP30` 0.25, `stripeGain` 1.5, `mirrorDeg` 20, `mirrorGain` 3 and others (`lightfield.ts:66-82`).
- **Black level.** A robust level per pin family.
- **Bleed.** `W_k = G(x_k)(1 - beta(1 - rho_nbr))`, with prior beta ~ N(0.05, 0.04) (`lightfield.ts:42`), pooled by Frisch-Waugh (`lightfield.ts:737`).
- **Frame merge.** An inverse-variance mean with 3-sigma rejection, or the median of 3 (`uncertainty.ts:242-306`).
- **Propagation to dE00.** JCGM 101 Monte Carlo propagation, then times `SIGMA_CALIBRATION = 0.62`. That factor was fitted on synthetic scenes because the components are "conservative bounds" (`uncertainty.ts:19-25`).
- **Window weights.** Full weight at sigma ≤ 1.0, weighted up to 2.5, excluded above (`uncertainty.ts:10-11`).
- **Birge ratio per view.** `sqrt(max(1, chi2/dof))` (`robust.ts:260-276`).
- **In the observation builder.** Fixed Lab sigmas `{ face: 1.2, roof: 1.5, top: 1.5 }` (`observations.ts:55`), sigma ×2 on clipping or crushing (`observations.ts:360-372`), and the robust sigma added in quadrature (`observations.ts:373-377`).
- **In the fit.** A ratio normalisation `q = (x - K)/(W - K)` with K and W predicted by the same model (`fitv2/obsfn.ts:7-12`, `obsfn.ts:116-140`). Gain and offset cancel in that ratio, so with references they are prior-only parameters (`params.ts:350-375`). Per-photo gamma and sheen are fitted (`params.ts:330-395`).
- **Residual.** Lab difference over a scalar sigma (`obsfn.ts:146-155`): a dE76-shaped likelihood, while scoring uses dE00.
- **DNG.** BlackLevel, WhiteLevel, the linearisation table, AsShotNeutral, ColorMatrix1/2 with CameraCalibration, the vignetting and GainMap opcodes, and crops (`raw/dng.ts:1-31`).

Canonical formulation: analysis-by-synthesis, the photometric form of bundle adjustment. The window means in linear camera space are modelled as

y\_{p,w,c} = a\_{p,c} · L\_p(u\_w) · [ R\_c(θ; geometry\_w) + s\_{p,o(w)} ] + b\_{p,c} + ε,

where:

- a is the per-photo white balance and exposure gain;
- L_p is a smooth illumination field in plate coordinates, linear in its basis coefficients;
- s is specular sheen per orientation (or a dichromatic term with a geometric prior);
- b is the black and flare offset;
- ε is a heavy-tailed (Student-t) noise whose scale comes from the pixel statistics and an estimated model-discrepancy variance.

The optics θ and all nuisances are estimated in one MAP problem. The linear nuisances (field coefficients, gains, offsets, sheen) are eliminated at every LM step by variable projection, the Schur complement used in bundle adjustment. Uncertainty comes from the Laplace posterior of the joint problem, and the nuisance uncertainty is marginalised automatically.

References: Alismail, Browning and Lucey 2016, photometric bundle adjustment ([arXiv](https://arxiv.org/abs/1608.02026)); Engel, Usenko and Cremers 2016, photometric calibration of response, vignetting and exposure ([arXiv](https://arxiv.org/abs/1607.02555)); Golub and Pereyra 2003, variable projection ([doi](https://doi.org/10.1088/0266-5611/19/2/201)); Lange, Little and Taylor 1989, robust Student-t regression ([doi](https://doi.org/10.1080/01621459.1989.10478852)); Kennedy and O'Hagan 2001, model discrepancy ([doi](https://doi.org/10.1111/1467-9868.00294)); Shafer 1985, dichromatic reflection model ([doi](https://doi.org/10.1002/col.5080100409)).

Gap: **band-aid level in the error model**; the estimators are fine.

- Keep:
  - the DNG decode, done the DNG-spec way;
  - Huber IRLS with leave-one-out order selection, a standard robust smoother;
  - the K/W two-point normalisation, the remote-sensing "empirical line" estimator;
  - JCGM 101 propagation as a method;
  - the chi-square camera gate.
- Custom and to be replaced:
  - the glare kappas and gains;
  - `SIGMA_CALIBRATION` and the Birge ratio, which correct each other in opposite directions;
  - the 1.0 and 2.5 thresholds and the ×2 rules;
  - the fixed Lab sigmas.
- Not modelled:
  - errors in the references themselves (errors in variables): one K/W pair normalises many windows, so their residuals are correlated, and the per-window sigma treats them as independent;
  - clipping, which is censoring;
  - lateral bleed (section 2.3).

#### Joint versus sequential: recommendation

Adopt the joint likelihood, in steps (plan items 2 and 3).

- **Identifiability.**
  - One degeneracy: overall scale, gain × field × white albedo. It already exists and is fixed the same way, by tying the white to the predicted W pin (or a prior on W's optics).
  - Field and material separate only where references sit next to samples on a smooth field. That holds on the plate by design: pins beside units.
  - The joint form makes this checkable, by profile likelihood or the posterior correlation between field coefficients and optics. The sequential form hides it inside a propagated sigma.
  - Sheen and body colour are confounded within a single view. They separate across views (section 2b), or through a geometric prior on the mirror direction, which the pipeline already estimates.
- **Cost.**
  - The nuisances are linear given the kernel's predictions, so variable projection costs a small dense solve per photo per LM step and no extra kernel runs. K and W are already predicted per observation (`obsfn.ts`).
  - The engineering cost: a new observation function (raw domain instead of the ratio), moving the field basis from `field.ts` into `fitv2`, and IRLS weights inside `lmGen`. Roughly one implementer step for the observation model and one for the robust weights.
- **Robustness.** Student-t IRLS inside LM is the canonical robust bundle adjustment (Triggs et al. 2000, section 3.6). It down-weights a glared or mis-clicked window by its own residual rather than by a hand-tuned glare score. The pipeline's glare statistics stay as a prior on the per-window scale, not as fixed sigma inflations.
- **What stays sequential.**
  - Pixel statistics per window: the median, clipping, and the pixel-noise sigma from the spread.
  - The user-facing gates: blur, clipping, too dark, camera chi-square.
  - The robust field as the LM's initial value.
  - The MEASURABLE / INCONCLUSIVE verdicts, which should then come from the joint posterior.
- **Risk.**
  - A misspecified field basis leaks into the optics in both designs. The joint form shows it in the residuals and the posterior correlations.
  - The coverage study (`app/sims/robust_coverage.sim.ts`) and the synthetic renderer (`synth.ts renderRealistic`) are the validation, on fresh seeds and the held-out scene family. They are not the seeds used to set `SIGMA_CALIBRATION`.

### 2.2b Capture modality: stills, video or hybrid (Maia's question)

Facts checked:

- The iPhone 16 (non-Pro) records 4K Dolby Vision HDR up to 60 fps. ProRes and Log are listed only for the Pro models ([Apple iPhone 16 specs](https://www.apple.com/bh/iphone-16/specs/)).
- ProRAW stills are Pro-only ([Apple: About ProRAW](https://support.apple.com/en-gb/119916)). Bayer RAW DNG is available to third-party camera apps, and our decoder reads Bayer CFA (`raw/dng.ts:7-9`).
- Blackmagic Camera for iOS sets shutter speed or angle (with a lock), ISO (21 to 5472), and white balance (locked, auto or manual, 2500 to 10 000 K). It records HEVC or H.264, and ProRes only "based on model". Colour spaces: Rec.709, Rec.2020 HDR, P3 D65, and Apple Log on supported models ([Blackmagic Camera tech specs](https://www.blackmagicdesign.com/nl/products/blackmagiccamera/techspecs/W-DOC-04)). No exposure lock is listed beyond the manual shutter and ISO.

| Option                                    | Radiometry                                                                                                                                                                                                                               | Geometry and specular separation                                                                                            | Verdict                                                                                                               |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| RAW stills, 3 to 5 viewpoints, lamp fixed | Linear 12-bit-plus sensor data; ColorMatrix and opcodes known; no tone mapping; exposure and WB lockable in the RAW app                                                                                                                  | Multi-view BA with fiducials; sheen varies with view, body colour does not, so the joint model separates them (dichromatic) | **Recommended**                                                                                                       |
| Video only                                | HEVC 4:2:0 compression, display-referred Rec.709 or HLG/Dolby Vision tone curve (a per-video response curve must be estimated, as in Debevec and Malik 1997), AE/AWB drift unless locked, about 8 MP at 4K, motion blur, rolling shutter | Automatic tracking and dense views; the best for geometry                                                                   | Rejected for colour                                                                                                   |
| Hybrid: RAW stills plus a video sweep     | Stills carry the radiometry                                                                                                                                                                                                              | The sweep adds views for geometry and specular separation                                                                   | Not needed if the stills are multi-view; adds a second pipeline (video decode, sync, registration between modalities) |

Reasons:

- The fit needs about 0.5 dE00 radiometric accuracy per window (`uncertainty.ts:13`). Compression and tone mapping are the errors we cannot model well, while geometry is solved by fiducials on stills.
- Specular separation needs a few distinct viewpoints, not dozens. Multi-view diffuse/specular separation works from image sequences (Lin et al. 2002, ECCV, "Diffuse-specular separation and depth recovery from image sequences"), and 3 to 5 stills give the same view diversity for planar faces of known normal.
- An optional cheap add-on that removes most glare at the source: cross-polarised capture, with a linear polariser film on the lamp and one on the lens. This is standard in appearance capture (Ma et al. 2007, polarised spherical gradient illumination, EGSR). Caveat: low-order scattering keeps some polarisation, which would bias the kernel's comparison slightly. Test it on a synthetic scene and one print before adopting.

Priority: **P2** (it changes the protocol; adopt together with the joint likelihood and fiducials).

### 2.3 The light model

What we do:

- A reciprocal Monte Carlo slab and staircase kernel (`app/src/lib/lightmodel/v2/kernel.ts:1-46`).
- Woodcock (null-collision) tracking with majorant `max(60, max mu_t)` (`types.ts` `KernelInput.mumax`), Henyey-Greenstein scattering, Russian roulette, and a sub-layer stack per recipe (sub-layers by component, following Bambu's mechanics).
- Physical backings: solid, cavity, infill and Lambert.
- Score-function gradients with a control variate, and pathwise gradients for albedo and for the Lambert backing (`lambertWeight`).
- Per filament and channel, the parameters are mut and alb, with an optional g. Shared parameters are `ri` and `rback`.
- The surface reflection `ri` is a constant probability, not a Fresnel law (`kernel.ts:581-614`, `kernel.ts:681-694`). It is fitted in [0.2, 0.85] (`params.ts:280`).
- Camera cone half-angle 19.47 degrees (`lightmodel/mc.ts:7`).
- The model has three independent RGB channels (`types.ts` `FilamentOpticsV2`, `KernelMaterials` per channel).
- General terms: deposit d, plus `rLayer` and `rLoop` as angle-independent reflectance planes (`kernel.ts:26-40`), with an R floor of 0.005 because the score function needs sampled reflections (`params.ts:58-60`).
- The black patch (`lightmodel/model.ts:29`, `effectiveRatios` at `model.ts:76`), the `'physical'` black terms dK, dC, hW, hC (`v2/materials.ts:6-9`, `v2/materials.ts:86-109`; prior constants at `params.ts:228-229`) and the opacity roles (`v2/opacity.ts:23-29`).
- The kernel is laterally infinite. Lateral bleed is corrected in the photo pipeline (beta), not modelled (`project/research/lateral-leakage.md`).

Canonical formulation:

- The RTE in a plane-parallel or periodic layered medium. Solvers: Monte Carlo (MCML, Wang, Jacques and Zheng 1995; [doi](https://doi.org/10.1016/0169-2607(95)01640-F)), or adding-doubling for plane-parallel layers (Prahl 1993, inverse adding-doubling; [doi](https://doi.org/10.1364/AO.32.000559)). Kubelka-Munk is the two-flux diffusive limit, with Saunderson's interface correction ([doi](https://doi.org/10.1364/JOSA.32.000727)).
- Parameters: absorption and reduced scattering (mu_a, mu_s' = mu_s(1 - g)) by the similarity relation, or (mu_t, albedo, g). A Fresnel boundary from a refractive index (n ≈ 1.46 to 1.5 for PLA), with total internal reflection beyond the critical angle. A microfacet BRDF for the first-surface specular (Walter et al. 2007, EGSR).
- Differentiation at fixed random numbers needs sampling that does not depend on the parameters. Examples: ratio or residual-ratio tracking for transmittance (Novák, Selle and Jarosz 2014; [doi](https://doi.org/10.1145/2661229.2661292)), decomposition and weighted tracking (Kutz et al. 2017; [doi](https://doi.org/10.1145/3072959.3073665)), path replay (Vicini, Speierer and Jakob 2021; [doi](https://doi.org/10.1145/3450626.3459804)), differential ratio tracking (Nimier-David et al. 2022; [doi](https://doi.org/10.1145/3528223.3530073)), and perturbation Monte Carlo in tissue optics (Hayakawa et al. 2001, Optics Letters 26:1335).
- Spectral rendering where the material spectra matter, with RGB-to-spectrum upsampling for priors (Jakob and Hanika 2019; [doi](https://doi.org/10.1111/cgf.13626)).
- 3D printing appearance: Brunton, Arikan and Urban 2015 ([arXiv](https://arxiv.org/abs/1506.02400)), Babaei et al. 2017 ([doi](https://doi.org/10.1145/3072959.3073605)), Sumin et al. 2019 ([doi](https://doi.org/10.1145/3306346.3322992)), Urban et al. 2019, "Redefining A in RGBA" ([doi](https://doi.org/10.1145/3319910)).

Gaps:

1. **Keep:** the MC RTE kernel, the reciprocity estimator, Woodcock tracking, HG scattering, physical backings, the control-variate score gradients, and the sub-layer stack (more faithful than homogenising). These are canonical.
2. **Fixed-seed roughness (P1).** The null-collision accept/reject makes the fixed-seed value a step function of mu_t. E0 measured it: slope about 1.1 along mut at the fitted point, and more photons do not fix it (`fit-methods-literature.md`, E0 result). Sampled reflection at probability R and Ri has the same property, and it is what forced the R floor and the one-sided limits (commit b9a9bc3). Canonical fix:

   - draw flights from a majorant that is fixed per fit, independent of the parameters;
   - replace binary acceptance by a weight (ratio tracking: multiply by `1 - mu_t/mumax` at null events), or keep analog sampling at a fixed proposal and weight by the likelihood ratio;
   - sample reflection with a fixed probability q (for example 0.5, or a defensive mixture) and weight by R/q or (1 - R)/(1 - q).

   Value and gradient are then smooth at fixed seeds and the derivative exists at R = 0. `lambertWeight` (`types.ts` `KernelInput.lambertWeight`) is this same idea, already in the code. Variance must be bounded. Weights grow with the distance from the proposal, so re-centre the majorant and q at accepted LM points, and use a defensive mixture for R near 0.

3. **Constant Ri instead of Fresnel (P2).** A fitted constant Ri is Saunderson's r_i, the diffuse-average internal reflectance. In a Monte Carlo that tracks directions, the Fresnel law from one index n (fitted in [1.4, 1.65] or fixed at 1.5) is the standard, has fewer degrees of freedom and gives the angle dependence (total internal reflection beyond 42 degrees) that the roof and top views depend on. Validate by pre-registered model selection: cross-validation on Prusa's fitting set (row-disjoint folds, not by filament; corrected Dec 16) plus synthetic recovery.
4. **Parametrisation (P3).** (mut, alb, g = 0) is equivalent to (mu_a, mu_s') in the diffusive regime. Fitting in log mu_a and log mu_s' usually decorrelates the posterior (Stolz et al. 2024 report mu_s and g inseparable but mu_s' stable). Check the Laplace correlations before changing anything.
5. **RGB channels instead of spectra (P1 for generality, research first).**
   - Our sub-layers are stacked in series: a C sub-layer next to a Y sub-layer. Within one camera band, a path's attenuation is a product of per-layer factors, and the band average of that product is not the product of the band-average factors (Jensen gap). For dyes with sharp absorption edges inside a band (yellow near 500 nm, cyan near 600 nm) this can bias mixes.
   - The calibrated per-channel parameters absorb some of the bias for the plate's own recipes, but not for recipes off the plate.
   - Diagnostic first (synthetic, minutes, local): take published or measured transmission spectra of CMY PLA or dye analogues, simulate spectral truth, fit the RGB model to a plate's worth of recipes, and score held-out mixes.
   - If the RGB collapse costs more than about 1 dE00 at the median, move to 6 to 9 bands with camera spectral sensitivities and a smoothness prior. Cost: about 2 to 3 times the kernel runs.
6. **Black patch and black-specific terms (band-aid, P1, already planned).** `black-physics-plan.md` replaces them with general deposit d and interface planes, selected by pre-registered prints. That plan follows the canonical route (physical terms, selected by cross-validation). Keep it.
7. **Lateral transport (P1).** A 1D kernel corrected by an empirical beta for a 3D effect of 5 to 7 dE00 on 3 mm W pins (`lateral-leakage.md`) is a band-aid. The canonical fix is the per-patch box geometry in the kernel, validated against `mc3d.py`, already recommended there. Once it exists, beta and `poolBleed` leave the photo pipeline.
8. **Interface planes (minor).** A constant R per crossing with no refraction is an empirical surrogate. Acceptable while it is zero by default and chosen by pre-registered selection. If adopted, it should eventually become Fresnel at thin air gaps or a thin scattering layer.
9. **Adding-doubling as a deterministic partner (P3, optional).**
   - Top mode is plane-parallel. There, adding-doubling gives a noise-free value with exact derivatives.
   - Homogenised walls in adding-doubling make a strong control variate for the Monte Carlo wall (multi-fidelity Monte Carlo), cutting variance at fixed photons.
   - Worth a spike only after item 2.

### 2.4 The fit

What we do (`app/src/lib/calibration/fitv2/`):

- **Solver.** Damped Gauss-Newton, `lmGen` (`lm.ts:185`). Common random numbers, so this is SAA (`engine.ts:209`). `DEFAULT_PHOTONS` 4000 and `DEFAULT_MAX_ITER` 12 (`engine.ts:60-62`).
- **Priors.** Residual rows, so the fit is MAP (`params.ts:107`). The sds are hand set: log mut 0.7, logit alb 1.5, g 0.25, Ri 0.15, rback 0.08, gamma 0.1, gain 0.2, offset 0.01, sheen 0.02, paper 0.05 (`params.ts:250-395`). Black-term defaults are at `params.ts:228-229`. The general terms have box bounds and a 1e3 "prior" (`params.ts:296-305`).
- **Bounds.** Transforms (log, logit, softplus) plus clamps (`params.ts:61-104`).
- **Starts.** Two starts for the general terms (`engine.ts:446-476`).
- **Uncertainty.** Laplace from two independent re-score Jacobians (cross-normal) plus a Monte Carlo sandwich term (`engine.ts:569-599`). Values on a bound are reported as "lower bound + 1.645 sd" (`engine.ts:601-607`).
- **Retrospective approximation.** Implemented as the opt-in `staged` mode (`engine.ts:535-560`). It is not the default: E1 and E1b each failed one pre-registered criterion. On synthetic held-out data C was within 0.06 dE00 of the 40 000-photon fit and 2.4 better than the default, at 40 % of the photon budget.

Canonical formulation:

- Sample-average approximation with common random numbers (Kleywegt, Shapiro and Homem-de-Mello 2002), and retrospective approximation (Pasupathy 2010, [doi](https://doi.org/10.1287/opre.1090.0741)).
- Gauss-Newton or LM with Monte Carlo gradients on a smooth sample objective (Gkioulekas et al. 2013, [doi](https://doi.org/10.1145/2508363.2508377), for a volumetric inverse problem).
- MAP with a hierarchical population prior (Gelman et al., _Bayesian Data Analysis_, ch. 5, [book page](https://sites.stat.columbia.edu/gelman/book/)), estimated by type-II maximum likelihood or by cross-validation.
- Laplace posterior.
- Profile likelihood for parameters near a bound or practically non-identifiable (Raue et al. 2009, [doi](https://doi.org/10.1093/bioinformatics/btp358)).
- Cross-validation for model selection.
- Multi-start or homotopy for local minima.

Gap: minor in the solver and band-aid level in the priors. The solver family, CRN/SAA, the transforms, Laplace with the sandwich term, two-start, and pre-registered cross-validation are canonical: **keep**. Gaps:

1. The SAA objective is not smooth (section 2.3, item 2). That is why rejected trials pile up, the 4000-photon fit is under-converged, and the cost-noise stop rules failed (`fit-early-stop.md`). Fix the kernel, then re-run the RA question.
2. The shipped default is the under-converged 4000-photon fit, although the synthetic evidence favours RA or more photons. A product decision held by the budget criterion. Re-decide after item 1, with a fresh pre-registration.
3. The priors should be a population model:

   - mean conditioned on hex and TD;
   - covariance across channels and between mut and alb;
   - hyperparameters estimated by empirical Bayes (type-II ML) or cross-validation on Prusa's fitting set (row-disjoint folds, not by filament; corrected Dec 16).

   The `PRIOR_SD` hand constants and the power-law prior of `precalibration-prior.md` become special cases.

4. The observation sigmas (`observations.ts:55`) are a model-discrepancy variance chosen by hand. Estimate one discrepancy variance per orientation class: REML on Prusa's fitting set by cross-validation, or as a hyperparameter in the joint likelihood (Kennedy and O'Hagan).
5. With references, gain and offset are prior-only parameters, since they cancel in `obsfn.ts:116-140`. Drop them in that case or move to the joint form (section 2.2), where they are identified.
6. Bound handling: replace "bound + 1.645 sd" with a one-sided profile likelihood interval for terms on a bound. This is cheap for 1 to 3 terms (P3).
7. Lab-space residuals with a scalar sigma do not form a likelihood of the measurement. Under the joint form the residual lives in linear camera space with heteroscedastic noise. dE00 stays the evaluation metric, as `docs/goals.md` requires.

### 2.5 Evaluation and experiment design

What we do:

- Pre-registration of predictions and accept rules (`fit-early-stop.md`, `fit-methods-literature.md` E1 and E1b, `black-physics-plan.md`).
- Locked sets scored once, cross-validation on Prusa's fitting set (row-disjoint folds, not by filament; corrected Dec 16), synthetic truths with fresh seeds per decision.
- Plate design by Fisher/Jacobian predicted sd on hand-built candidate layouts, at 64 000 photons (handoff Dec 3, "PLATE CHECK RESOLVED"; `plate-v3-unit-design.md`).
- A hand rule to suggest the add-on plate: mu_t < 1/mm in at least 2 channels and contrast above 12 dE00 (handoff Dec 3).

Canonical formulation:

- Cross-validation and pre-registration, as we do.
- Optimal experimental design: D- or A-optimality on the parameters or, since the target is colour accuracy on unseen mixes, I-optimality (V-optimality) on the integrated prediction variance over the recipe space. Bayesian design averages over the prior to handle nonlinearity (Chaloner and Verdinelli 1995, [doi](https://doi.org/10.1214/ss/1177009939)).
- Candidates chosen by Fedorov exchange or greedy selection under a cost constraint (print time, filament).
- Sequential (adaptive) design: the next print is chosen from the current posterior. This is Maia's "adaptive calibration" goal.

Gap: minor.

- The evaluation protocol is canonical: keep.
- The design criterion is canonical, but candidates are hand-picked and compared on a few layouts, not optimised.
- The add-on-plate trigger is a hand rule. The canonical form is the expected reduction in I-optimal prediction variance per gram and per minute, from the current posterior.

Cost: the Jacobians exist. A greedy I-optimal selector over a candidate unit library is a sim job on GitHub.

Priority: **P2**.

### 2.6 The recolour optimiser

What we do (`app/src/lib/optimizer.ts`):

- **Per colour.** Each palette colour independently takes the argmin over a precomputed table of 1905 recipes of `dE00 + simplicityPenalty × (components - 1) + 1e3 × [black in a colour mix]` (`optimizer.ts:327-361`). The switch-count slider sets `simplicityPenalty = 6 - value` (`App.tsx:1122-1126`). Defaults: `maxBlack` 0.05 and `blackInColors` false (`optimizer.ts:308-312`).
- **Out of reach.** dE00 above 6 (`optimizer.ts:49`). No gamut mapping.
- **Angle rules.** Prediction at 90 degrees for the choice. The preview uses `effectiveAngle`: 30 degrees and steeper is a wall, with a linear blend to 10 degrees (`optimizer.ts:285-294`), plus `roofShare` and `roofWeight`, default 0 (`optimizer.ts:245-283`).
- **Alternatives.** Up to 12 within a 0.75 dE00 diversity rule (`optimizer.ts:349-351`).

Canonical formulation:

- Colour reproduction as constrained optimisation over the feasible recipe set: a discrete simplex grid of p/q ratios.
- A perceptual metric, CIEDE2000 (Sharma, Wu and Dalal 2005, [doi](https://doi.org/10.1002/col.20070)).
- Gamut mapping for out-of-gamut targets: CIE 156:2004 guidelines; Morovič, _Color Gamut Mapping_ (Wiley 2008). Hue-preserving minimum-dE clipping, or a palette-wide mapping that preserves the differences between palette colours.
- The cost and accuracy trade-off as a bi-objective problem: a Pareto front, or a Lagrangian (our penalty) with lambda in interpretable units.
- Prediction uncertainty in the choice: minimise the expected dE00 under the posterior predictive, or penalise recipes with large predictive sd.

Gap: band-aid (the black rule) plus minor.

- The 1e3 black penalty and `maxBlack` are the documented band-aid. They leave with the black physics.
- The per-colour independence can collapse two palette colours onto one recipe. The canonical fix is a joint assignment with a pairwise distinctness term (a small integer program over at most 16 colours, or a greedy repair).
- There is no gamut mapping beyond a flag.
- The angle blend is a hand rule (Maia's standing decision, kept "until roofs are measured properly"). Its canonical replacement is the kernel's own angle response at the true face angle, once fitted on roof data and validated by pre-registration.
- The slider's lambda is in dE units per extra component, which is fine as a Lagrangian. Showing the Pareto front per colour would make it interpretable.

Priority: **P2** for gamut mapping and joint assignment, **P3** for the rest.

### 2.7 Other custom logic (inventory)

| Item                                                                              | Where                                          | Canonical replacement                                                                  | Priority |
| --------------------------------------------------------------------------------- | ---------------------------------------------- | -------------------------------------------------------------------------------------- | -------- |
| `SIGMA_CALIBRATION` 0.62 (sigma shrink fitted on synthetic scenes)                | `uncertainty.ts:25`                            | Unbiased component variances in a joint likelihood; a scale hyperparameter if needed   | P2       |
| Birge factor `max(1, chi2/dof)` (one-sided)                                       | `robust.ts:271`                                | Estimated variance scale or Student-t in the joint likelihood                          | P2       |
| Weight cut-offs at 1.0 and 2.5 dE00                                               | `uncertainty.ts:10-11`                         | 1/sigma² weighting with Student-t, no hard exclusion                                   | P2       |
| Sigma ×2 on clipping or crushing                                                  | `observations.ts:360-372`                      | Drop clipped pixels before the window statistic, or a censored likelihood              | P3       |
| Lab sigmas 1.2 and 1.5                                                            | `observations.ts:55`                           | Estimated model-discrepancy variance per orientation                                   | P2       |
| Glare kappas, gains, floors                                                       | `lightfield.ts:66-82`                          | Dichromatic specular term in the joint model (multi-view); optional cross-polarisation | P2       |
| Bleed beta prior 0.05 ± 0.04                                                      | `lightfield.ts:42`                             | 3D box kernel                                                                          | P1       |
| Placement sigma from a 12-draw Monte Carlo                                        | `measure.ts:26-27`                             | First-order covariance J Σ J' from the camera LM (exact to first order, cheaper)       | P3       |
| 6 clicks, DLT, no distortion                                                      | `measure.ts:23`, `camera.ts`                   | Fiducials, PnP with intrinsics and distortion, BA                                      | P2       |
| R floor 0.005 for interface planes                                                | `params.ts:58-60`                              | Fixed-proposal reflection sampling (section 2.3, item 2)                               | P1       |
| Ri constant in [0.2, 0.85]                                                        | `params.ts:280`, `kernel.ts:581`               | Fresnel from an index n                                                                | P2       |
| Black patch ×3 with a 5 % floor; dK, dC, hW, hC; opacity role (2 dE00, TD 2.5 mm) | `model.ts:29-76`, `materials.ts`, `opacity.ts` | General deposit and interface physics (black plan)                                     | P1       |
| `effectiveAngle` 30 degrees and `roofWeight`                                      | `optimizer.ts:245-294`                         | The kernel's angle response, fitted and validated on roof data                         | P2       |
| Hand prior sds and the power-law hex+TD prior                                     | `params.ts:250-395`, `precalibration-prior.md` | Hierarchical empirical-Bayes prior; TD as a simulated observation                      | P1       |
| `OUT_OF_REACH` 6 dE00                                                             | `optimizer.ts:49`                              | Gamut mapping, with out-of-gamut distance reported                                     | P3       |
| Add-on plate trigger (mu_t < 1/mm, 12 dE00)                                       | handoff Dec 3                                  | Expected I-optimal variance reduction per cost                                         | P3       |

The pre-calibration prior inverts the TD through a regression of mu_t on TD and hex. TD is the result of a defined transmission measurement (the HueForge-style TD tool). The canonical route models that experiment with the kernel in `transmit` mode (`ObsGeometry.mode`) and treats the published TD as an observation with its own noise, inside the hierarchical prior. This replaces the 3.06 and the exponents -0.4 and -0.375. Whether the TD tool's geometry is documented well enough to simulate was not checked.

## 3. Prioritised plan

Each step: what to do, how to check it honestly, and the stop condition. Long runs go through `sim.yml` (`app/sims/README.md`), one variant per job.

1. **Smooth fixed-seed kernel (P1).** Implementer, kernel and fit.
   - Add a weighted mode to `kernel.ts`: a majorant fixed per fit; ratio-tracking weights at null events instead of binary acceptance for mut; fixed-proposal sampling for Ri and R (a defensive mixture q = max(0.25, R)) with likelihood-ratio weights.
   - The gradients become pathwise for mut, Ri and R (as for albedo and the Lambert backing).
   - Remove the R floor once the derivative at R = 0 is tested.
   - Verify:
     - identity in expectation against the legacy kernel at 60 000 photons on the 14 geometry classes of `continuity.test.ts`;
     - E0 re-run: the slope along mut should approach 2;
     - gradient variance not above 2 times legacy at typical parameters.
   - Then pre-register E1c on fresh synthetic truths (not 51 to 58 or 61 to 68): today's default against the smooth kernel at 4000 photons and RA.
   - Stop condition: if the weight variance cannot be held within 2 times legacy, report and stop.
2. **Joint photometric likelihood, step A (P1/P2).** Implementer, `fitv2/obsfn.ts`, `engine.ts`, `v3/field.ts`.
   - Make the residual raw-domain, in linear camera RGB.
   - Per-photo nuisances: field basis coefficients (the `field.ts` orders), gain per channel, black and flare offset per channel, sheen per orientation.
   - Eliminate the linear nuisances by variable projection inside `lmGen`.
   - Keep the ratio form as an option for A/B.
   - Verify on `synth.ts renderRealistic` scenes with fresh seeds and the held-out scene family: coverage of the posterior intervals (q68 and q95 of |error|/sd) and synthetic held-out dE00 against the sequential chain, pre-registered.
3. **Joint likelihood, step B: robust and discrepancy (P2).**
   - Student-t IRLS weights inside LM, with the glare statistics as a prior on the per-window scale.
   - One discrepancy variance per orientation class, estimated by cross-validation on Prusa's fitting set or as a hyperparameter.
   - Retire `SIGMA_CALIBRATION`, the Birge factor, the 1.0 and 2.5 cut-offs and the fixed Lab sigmas once the coverage holds.
   - Same verification as step 2.
4. **3D lateral transport (P1).** Box geometry per patch in the kernel (`lateral-leakage.md`, Plan), validated against `mc3d.py`. Then remove beta and `poolBleed`. Score on the lateral-bleed coupon, whose predictions were pre-registered, once.
5. **Hierarchical prior (P1 for pre-calibration).**
   - Population model of (log mu_a, log mu_s') per channel, conditioned on hex and TD, with cross-channel covariance.
   - The TD as a simulated transmission observation.
   - Hyperparameters by empirical Bayes with cross-validation on Prusa's fitting set (row-disjoint folds, not by filament; corrected Dec 16) only.
   - Score the locked sets once at the end.
6. **Spectral diagnostic (P1 research, local, minutes).** Synthetic spectral truth against the RGB-channel model as in section 2.3, item 5. Proceed to a multi-band kernel only if the median held-out cost of the RGB collapse is above 1 dE00.
7. **Capture protocol and geometry (P2).**
   - Fiducials on future plates.
   - PnP with EXIF intrinsics and k1, k2 distortion; BA across 3 to 5 RAW viewpoints.
   - Sheen per view inside the joint model (dichromatic).
   - Optional cross-polarisation test.
   - Instructions for a Bayer-RAW app on the iPhone 16, with exposure and WB locked.
8. **Fresnel and parametrisation (P2/P3).**
   - Ri becomes Fresnel(n), with model selection by cross-validation on Prusa's fitting set plus synthetic recovery.
   - Optionally fit in (mu_a, mu_s') if the Laplace correlations warrant it.
9. **Black physics and angle response (P1, in progress per `black-physics-plan.md`).** Continue as planned. Add the roof-angle response as a fitted model check that replaces `effectiveAngle` and `roofWeight` after pre-registered roof predictions.
10. **Experiment design (P2).** Greedy I-optimal (prediction-variance) unit selection from the Laplace Jacobians at at least 64 000 photons, under a cost limit. Then an adaptive second-print recommender from the posterior. Validate on synthetic truths and then one pre-registered print.
11. **Optimiser (P2/P3).** Hue-preserving gamut mapping, joint palette assignment with distinctness, a Pareto view for the switch slider, expected dE00 under the predictive sd. The black rule goes after step 9.
12. **Hygiene (P3).** Profile-likelihood intervals for bounded terms; analytic placement covariance; drop the dead gain and offset under the ratio form.

## 4. In-progress work: continue, redirect or pause

- **Robust photo pipeline (Birge ratio, Student-t weights): pause new tuning.** Commit what is done (0ebc793), but do not tune more sigma-budget constants (glare kappas, `SIGMA_CALIBRATION` refits, Birge variants). Implement Student-t in the fit's likelihood (plan item 3), not as a pre-normalisation weight. The pipeline's pixel statistics, gates and field initial values stay.
- **Interface-plane kernel: continuity at R → 0 (b9a9bc3).** A real bug fix; keep it.
- **Bounded-variance R gradient: redirect** to fixed-proposal sampling with likelihood-ratio weights (plan item 1). It is the standard construction, it already exists in the code as `lambertWeight`, it removes the R floor, and it generalises to Ri and mut.
- **Black physics plan, Print V: continue.** It is the canonical route for the black band-aids.

## 5. Alternatives rejected

- **Full MCMC or simulation-based inference for the fit.** Too many kernel runs for a browser fit (`fit-methods-literature.md`, "Rejected"). Laplace plus profile likelihood is enough.
- **SGD or Adam instead of LM.** Our 76 parameters with a full Jacobian per pass favour Gauss-Newton (same note).
- **Replacing the Monte Carlo kernel by Kubelka-Munk or adding-doubling.** Walls are periodic in z and the staircase faces are not plane-parallel, so both are approximations here. Adding-doubling is useful only as a control variate or for tops.
- **Video as the colour source.** Section 2b.
- **Keeping the sequential chain and adding more sigma rules.** Each rule needs its own calibration constant, and the constants interact (`SIGMA_CALIBRATION` against Birge).

## 6. What was not checked

- No code was run and no experiment done. Claims about smoothness after reweighting, the cost of variable projection, and the size of the spectral (RGB-collapse) error are reasoning, to be confirmed by plan items 1, 2 and 6.
- I did not read in full: `engine.ts` and `lm.ts` beyond the parts cited, `lightfield.ts` and `robust.ts` beyond the constants and the Birge block, `synth.ts`, `clicks.ts`, `plate.ts`, `bakeCore.ts`, and the black-physics plan beyond its conclusion.
- Literature: most references are cited from memory of their abstracts, and their DOIs were not resolved in this session. Opened this session: the Apple and Blackmagic pages (Blackmagic's spec page lists no exposure lock beyond manual shutter and ISO; whether HEVC is 10-bit there was not stated). Whether the iPhone 16's third-party Bayer RAW is 12 MP only was seen in a user forum post, not confirmed.
- I did not check whether the DNGs from Maia's phone app carry `WarpRectilinear` as required or optional, or how large the distortion is at the windows.
- While reading `precalibration-prior.md` for its method, I saw its summary table of holdout scores. They were not used for any recommendation here.
