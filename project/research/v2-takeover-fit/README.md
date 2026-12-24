# v2 takeover: P3C global fit (FROZEN, 2026-12-10)

**This fit is frozen for the locked-set scoring** (`project/research/v2-takeover-registration.md`). Nothing is tuned afterwards: no parameter, bound, prior, window, weight or start is changed after any locked set has been scored. Model F of `project/test-prints/black-V/global-refit/sensitivity/README.md` (K free, d free), selected by the lead on the pre-stated likelihood-ratio threshold (2 x delta cost 15.4 > 12.6 on the data that included IMG_2768; this fit drops IMG_2768, which is not in the registration).

Data (`data.json`, sha256 of every input file): the 32 ledger wall swatches of print 1 (`project/prototypes/samples.json`) with their 3 white nubs as references, the Dec 3 wedge (3 photos), print V V1 and V2 (V2 T frame only). Not used: IMG_2768, check print, model test print, TK prints, Prusa holdout, plate A'. Method: joint photometric likelihood (`fitv2/joint.ts`), deterministic route (adding-doubling, cell solver, no Monte Carlo), cavity interior, shared deposit d, no dark patch, `app/sims/black_v_joint_refit.sim.ts` (env `P1=1 NO2768=1`). 335 windows.

Result (`parameters.json`, all optics with sd): d = 0.0084 +- 0.0024, ri = 0.583 +- 0.036, cost 1907.60. K mut 28.1 / 26.0 / 19.6 (sd 2.3 to 3.1), K alb 0.454 / 0.274 / 0.195 (sd 0.10 to 0.15); C alb red 0.599 +- 0.067. The ratio-form G1 value was d = 0.0041.

Starts and confirmation (runs 48674875778, 48676511086): 5 fresh starts (g1, prior, lhs0, lhs1, lhs2) end at 1921.0 to 1927.6; restarts from the earlier F optimum and the G optimum (K at its frozen values) end at 1908.8 and 1907.6; a restart from the best returns the same parameters (cost 1909.79). The formal confirmation (a second start within 1 cost unit) is not met by 0.2: the two best independent fits differ by 1.2, and the cost of one point varies by about 2 between runs because the model-error scales are re-estimated. The parameters of the three lowest fits agree within 0.3 sd (table in `parameters.json`). The fresh starts do not reach this basin: the surface is multimodal and the fit depends on warm starts from the earlier F and G fits.

Caveats: statRel 0.01 assumed; wedge photos treated as linear raw; tile windows as 1D stacks (up to 8 % off the window kernel for Y over W); print-1 geometry assumed equal to print V's unit depth; sRGB medians decoded to linear. The d interval of an earlier fit (0.0075 to 0.041) is not recomputed here.

## Lead's acceptance (2026-12-10)

The lead accepts this fit as frozen for the takeover scoring although the confirmation gap is 1.2 against the 1.0 target: the parameters of the three best fits agree within 0.3 sd and the cost noise is about 2. Recorded before any locked-set prediction was written.
