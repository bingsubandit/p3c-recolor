# Standing rules and decisions (Maia)

Current state of the work: `project/handoff.md`. Each rule keeps its reason, so a future session can judge edge cases.

## Decisions only from correct data

Never base a design decision, or a result told to Maia, on data measured off-protocol: references other than the assigned black and white patches, card-wide or fallback normalisation, clipped or hot-spot regions, or a substitute pipeline. If the assigned references are unusable, report the measurement as failed and ask for a re-shoot or re-print; do not fill in with other areas. State the data source and its flaws next to every result. Why: an analysis normalised with fallback references in a clipped hot spot nearly set the card depth; a permanent wrong direction costs far more than extra prints or photos. Brief every research, measurement and implementation agent with this rule.

## Colours on screen

The colours shown in the app must be as close as possible to the colours in the actual print, with no hacky workarounds. So the screen shows the prediction through one documented chain and one neutral light (`docs/generic-optics.md`, "From prediction to pixel"), with no per-colour or per-face correction; a wrong-looking colour that comes from the prediction stays visible and is fixed in the model.

## Project goal

Web tool (public, hosted on GitHub Pages, bingsubandit/p3c-recolor) that recolors multicolour 3MF and textured models with mixed filaments, calibrates by eye from a photo, and exports a 3MF for Bambu Studio. Full text: `docs/goals.md`.

- Generalise to ANY filament combination, any colour and transparency (CMYK plus clear, very translucent CMYK). Why: plans were too P3C-specific. This is the reason for the physical light model.
- Transparent model parts must be supported even if clear is rarely useful in mixes. Input is per-part or per-palette-colour transparency (clear or tinted, plus attenuation). Surface alpha only is out of scope. Clear-through sections are printable: any closed-mesh part gets its own slot through its volume; only painting and textures are surface-limited (about 1 mm). Clear parts need per-part 100% infill or all-walls.
- Best-effort pre-calibration from published hex plus TD; accuracy shines after calibration.
- Must beat Bambu FilamentMixer, Prusa ColorMix and FullSpectrum in accuracy (`data/benchmark/results.md`).
- Calibration is guided, dynamic, optimised for accuracy against print time and cost, and robust to lighting, phones and photo quality. Design it from first principles: one print that isolates each optical behaviour (extinction vs albedo via black/white backing and thickness wedges), not just chosen recipes.
- Foundational methods: every component maps onto a known problem (inverse rendering, camera and photometric calibration, radiative transfer, robust statistical estimation, experimental design). Use the established formulation and method for it, not custom logic, cut-offs or magic constants; any remaining hand rule needs a stated derivation. Audit: `project/research/methods-audit-2026-12.md`.
- No band-aids: band-aids exist only for model limits. Solve them in the physics and remove them; benchmark reports show results with and without each. Black is treated like every other filament, with no black-specific dose rule, optimiser rule or role; only the v2 model's `blackModel: 'patch'` variant keeps the black patch (`lightmodel/v2/materials.ts`). Evidence: `project/research/black-bandaids-2026-12.md`.

## Maia's decisions

- V1 targets the P3C with Bambu Studio. Built first for her, designed for more printers and presets later. Recolor only. Client-side in the browser strongly preferred. Black is allowed but controlled by the optimiser. Calibration by eye from a photo (no colorimeter), depth up to the user. One switch-count slider (no exact purge or time math). Palette swaps re-solve automatically. Done means a preview she can trust.
- The light simulation (Monte Carlo wall slice) is the colour model, chosen over per-channel Yule-Nielsen on a real print.
- Each upward face takes the mix of the nearest of five design angles (0, 22.5, 45, 67.5, 90 wall), so the edges are 11.25, 33.75, 56.25 and 78.75 degrees, the same for every colour (the flat mix is the one nearest the wall mix, the three between are chosen together for a small step, [research](../project/research/s3b-five-mixes-2026-12-27.md)); undersides print the wall mix; sloped faces are predicted at their true angle ([research](../project/research/s3b-bands-2026-12-25.md)). Textured models keep the wall mix everywhere. On a calibrated or custom set the slope mixes are computed on demand, only for colours with a face painted in one, saved per set; background work gives way (one worker; nothing starts during an estimate or while the calibration dialog is open), and an export that needs a missing slope mix waits with progress and Cancel. Evidence for the slopes is simulation and development data only (not proven on a printed slope), confidence moderate. Two prints: a general calibration strip for first-time setup, and a project-specific palette print for by-eye adjustment.
- Work autonomously through the plan; report results, do not block on her. Real-model test step skipped; slug print deferred, site first.
- Sea slug (third-party) is scrubbed from git history: keep it only in gitignored `reference/samples/` (tests skip when absent). The bundled example is a self-made painted lighthouse (`project/design/lighthouse/`); the painted cube stays in `app/public/examples` for sims and tests.
- Every sudsy bug gets a minimal repro in `project/sudsy-bugs/README.md`. Unit, component and e2e tests are all wanted.
- One-step palette: choose the N printable mixes directly, minimising the area-weighted visible error over all model colours. Why: clustering first and mapping afterwards ignores which mixes are printable. Design and pre-registered evaluation: `project/research/onestep-palette-2026-12.md`.
- ΔE2000 throughout, for merging, mapping and the reported error. Why: one perceptual metric end to end.
- Out-of-gamut colours keep their hue, by hue-preserving gamut mapping per CIE 156. Why: a vivid blue printed as a purple reads as a wrong colour, worse than a duller blue.
- No automatic "Merge colors closer than ΔE" setting; manual merge stays. Why: the one-step solve decides how many distinct mixes there are; a threshold would double-count it.
- The palette size slider is the direct limit on mixes. The per-colour switch penalty is replaced by an optional cost per extra component. Why: the slider says what she wants (how many mixes).
- Custom mixes and target edits are fixed points of the solve. Why: a colour she set by hand must not move when the optimiser re-runs.
- Default colour process ("0.20mm CMYK" on P3C): 0.2 mm layers, 3 walls arachne, 5% infill, top 5 / bottom 3, prime volume Saving. Flush into infill off for calibration prints. Use as calibration defaults.
- Do not propose new model parameters or model changes without registered evidence (that is how the black patch got added).
- The recipe optimiser uses a filament in a mix either not at all or with a sub-layer of at least 0.024 mm, the same rule for every filament (no black-specific rule), expressed as a height so it adapts to the layer height (12% at 0.2 mm, 20% at 0.12 mm). Reason: 0.024 mm is the lowest film thickness at which the print V deposit uncertainty (G1 deposit 0.0036 mm, 95% upper 0.0131) changes the predicted colour by at most 2 dE00, the photo resolution (repeat photos agree to 1.3 to 1.9 dE00); the limiting case is M+K on flat tops, and a 10% limit-of-quantitation cross-check gives about 0.020 mm. Code: `MIN_SUBLAYER_MM` in `app/src/lib/optimizer.ts`, enforced in the feasible set (with sub-layer off, on the p/q snapped ratios).
- Keep tests small: a full plate of about 2 h is too long. Internal test prints (ours, made once to measure printer or model constants) may take longer when that buys a better measurement: an up-front cost is fine. Print time and filament matter most for the user calibration plates, which every user prints.

## Printer and filament setup

- Bambu Lab P3C with 6 nozzle heads, Bambu Studio 2.9.2 (how the project and export carry N heads: `docs/bambu-studio-notes.md`, "6-head P3C"). The app has no head-count input or "use for colours" switch (at the owner's request) and never assigns supports: that is chosen in Studio. Slots: 1 Cyan (Snapmaker CMYK PLA), 2 Magenta, 3 Yellow, 4 Black, 5 Bambu White; head 6 holds nothing relevant and is free for a session filament.
- Slot 4 is Overture opaque black. SUNLU Transparent Mist Black (no published TD) has also been in slot 4; say which black a print used. The app shows no opaque-black reminder.
- Bambu sub-layer mechanics: with `enable_mixed_color_sublayer` each layer is split per component, higher slot on top, no minimum height in code. Sublayer off snaps ratios to p/q (q <= 10). Details and quirks: `docs/bambu-studio-notes.md`. Add every new Bambu quirk or test-print mistake there.
- Maia owns a P3C. The P3C is the only printer verified on hardware; the other catalogue printers are not marked as verified or unverified in the UI. Calibrations record the printer they were made on (absent = P3C); the app says "Calibrated on a P3C, not on this printer" only when the active printer differs from it.
- See-through filaments she has: SUNLU Transparent Mist Black PLA; Bambu PETG Translucent Clear (colourless; her "fully transparent PETG"); Bambu PETG Translucent Teal (the cyan one); SUNLU Transparent PLA, 4 x 250 g: Clear, Red, Orange, Blue (see-through like colored glass, got for real see-through cases, so CMY plus clear can be printed; test: `project/research/s3c-prereg-2026-12-24.md`). Published inputs and sources: `project/test-prints/s3c-job1/filament-provenance.json`. Neither Bambu PETG nor the SUNLU bundle is part of the sealed Bambu PLA Palette set.
- Other PETG: cloudy white ("pretty highly opaque") and opaque black (she has it; brand unknown; not transparent).
- Older PETG stock (cloudy white, fully transparent, opaque black; different brands, unknown): still available is unconfirmed, ask before planning on it. They print with standard default settings.
- Decision (set by the lead, changeable via `REQUIRE_PAPER_WHEN_LOW_CONTRAST`): CMY with no black or white requires white paper in the photo, otherwise calibration is refused. Reference contrast must be at least 1/3 of paper white (`docs/calibration-reference-contrast.md`).
- Mix with whatever the user provides, and give a generic warning about mixed filament types: every filament of a set may be mixed with every other (palette, hand mixes, calibration and swatch cards, export), and non-PLA filaments (PETG etc.) export normally. "For calibration only" and the user's own choices stay; a colourless clear filament is still not put into opaque colours by itself (unverified clear optics, not material).
- Warnings (hidden in the filaments dropdown they get missed): one list, `app/src/lib/warnings.ts`, shown by the chip in the top bar and on the export page; the spool concerned carries the mark only. A new warning is added there and nowhere else; errors that stop an action stay where they happen. Few and true: a warning everyone always sees is none.
- Set notes (calibration dialog "check the set" area and trust popover) are plain language, never the word role: no white, no opaque black, non-PLA, single filament, calibration done on another printer (`lib/setNotes.ts`).
- Keep the template's `slice_info.config`, Application version and `filament_settings_*.config` in every export, otherwise Bambu Studio shows a custom "project inside preset" printer.

## Print design rules

- **Read `project/evidence-index.md` before proposing a print or photos**, and name the rows you checked and why each does not suffice.
- Every test or calibration print is split into pieces of at most 130 mm, each on its own base with its own white and black references. Never one long row. Why: close-up photos give pixels per patch, and the lighting gradient along a long row hurts accuracy. Brief every design or generator agent with the checklist in `docs/bambu-studio-notes.md` ("Test-print design checklist") and check the result against it.
- Test prints are minimal: only new variants, no repeats, plain rounded-rectangle base fitted to the pieces.
- Two kinds of print, two aims. **Research prints** (including research top prints) exist to answer our questions and may take the time that needs; still no repeats that decide nothing. **User calibration prints** are designed for minimal printing time: the fewest tiles, layers and filament changes that calibrate well enough, and no print at all where the evidence says none is needed. Never judge one by the other's aim. Why: every user prints the calibration, we print a research plate once.
- Flat top tests are flat: square tiles let into a black plate, all faces in one plane, nothing hollow, no supports, no ramps. Why: avoid depth; a hollow unit made the slicer put supports inside it.
- Plate v3: two 8-unit pieces plus a separate wedge piece (W reference pins 6 mm, K pins 3 mm, alternating); reference pins have the unit's full outline and alternate black and white; skin-over-K and skin-over-W side by side; flat faces kept over round (a same-angle black pin cancels sheen); an optional add-on plate for very clear filaments. Superseded: v3 is not the next print. The calibration card replaced it; the prints that are due are in `project/tracker.md`.
- Slicing: in a multi-part object Bambu merges infill of touching parts into one filament even at 100%; set top/bottom shell layers high (about 20) for swatches. With the prime tower on, separate objects share one layer height; use one multi-part object plus `layer_config_ranges.xml` for layer-height tests.

## 3MF validation rule

Run `python3 tools/check_3mf.py FILE` on every 3MF before giving it to Maia (app export, hand-built or merged). It must print OK, then still verify the slice. Why: a hand splice reused object ids across model files, so Bambu pulled the nub mesh into the wedge object, and the app exporter wrote triangle soup with open edges. The checker also warns for any piece longer than 130 mm.

## Saved data

**Before launch nothing reads or converts what older versions saved** (no backwards compatibility until launch, when it is built in as a feature). Such code and its fixtures are deleted. The public preview site is not a launch; the owner says when the launch is.

Kept ready for launch: a version number in everything that is saved, a plain-words refusal of an unknown version, and the recalculation of U.18 ([`project/tracker.md`](../project/tracker.md)).

From launch on: an update never forces a new print or photo, and an old calibration keeps working. The formats of that release are the first ones kept readable.

If the test of `calibration/stageLedger.json` fails, the output of a calculation stage changed: add a version, never adjust an old entry.

## Evaluation protocol (honest evaluation)

Never score a change on data used to fit it or to choose it (model family, constants, thresholds, hand rules). Why: a prior reported on sets that had influenced its design looked better than it was.

- Fit and select on Prusa's fitting set only, with cross-validation inside it (the `prusa-fitting` folds of `app/sims/enginefit/locked.json` are row-disjoint, not filament-disjoint: every filament of a test row also occurs in training; material-disjoint folds of that set do not exist); `app/scripts/benchV2Cv.ts` builds its own filament-grouped folds.
- Locked test sets: the Prusa holdout, our calibration check print, the translucent black prints. Score once per change, at the end, report as it comes out. The model test print (IMG_2751) is not a locked set: it was used to fit v1 and v2 (`project/research/v2-takeover-results.md`); it is fitting data for the fair test (`project/research/v2-fair-test-plan.md`).
- If a test set influenced a decision, say so and stop calling it held out. The holdout and check print are NOT clean for the muPrior rule; the TK prints are not held out for the black-patch question.
- New prints are fresh test sets: pre-register predictions before photos arrive (plate v3 predictions are in `project/calibration/`).
- Brief every research or implementation agent with this rule.
- Fit black's optics excluding nubs at <= 10% black (dose-floor region); model the floor separately as a minimum effective dose.

## Calibration photo protocol

- Live Photo and phone filters off, ideally RAW/ProRAW, white paper in frame (also under the overhead photo). Why: iPhone processing crushes shadows; unfiltered dark nubs measure clearly lighter. Lamp photos have strong left-right falloff, so normalise by the baseplate next to each nub or per-row K+W references.
- Observed physics worth remembering: black dominates in every mix (even 5% makes 3 walls effectively opaque); filaments are translucent top-down (wedge results in `project/calibration/wedge-results/`); retraction is a minor contributor to the low-dose floor.

## Measurement ledger rule

Every swatch measurement from every test print goes into `data/measurements/README.md` + `measurements.json` (scripts in `data/measurements/scripts/`, overlay images in `project/measurements/overlays/`) in the same turn it is measured, with per-swatch values and the normalisation method, not just summaries. Why: a pass whose per-nub values were never saved could not be reproduced. Commit after each update.

## Git

- PNG/JPG/3MF/PKL/NPZ/TGZ/ZIP/GLB/WEBP are Git LFS (see `.gitattributes`); run `git lfs install` once per computer; a clone then needs only `git config core.hooksPath .githooks` (`AGENTS.md`).
- History was rewritten once; old to new commit map: `project/commit-map-pre-lfs.txt`.
- Workflows do not check out with `lfs: true` (GitHub free LFS bandwidth is 1 GiB/month; a full pull in each job would use it up). `ci.yml` and `pages.yml` check out with `lfs: false` and then run `git lfs install --local && git lfs pull --include="app/public,app/src/assets,app/tests/fixtures"`, the only LFS files the app, its tests and the build read. `ci.yml` does this in `.github/actions/lfs-pull`, which caches the objects on the content of those folders, so a run downloads from LFS only when one of them changed. `sim.yml` and `verify-nightly.yml` pull no LFS files (their scripts and verify tests read only JSON). If a job reads other LFS files (for example `project/...`), add that directory to `--include` (comma-separated) in the workflow's pull step; a missing pull shows up as a pointer file.

## Long runs on GitHub

For authorized ablations, identifiability checks, slow tests and fits over about ten minutes, use GitHub Actions. Long simulations and fits do not run on Maia's laptop. Put the script in `app/sims/<name>.sim.ts` on a branch. Follow `docs/workflows/simulations.md` for `sim.yml` with one variant per job and a six-hour maximum. Nightly physics verification uses `verify-nightly.yml`.

Record the revision, inputs, workflow, run ID and expected artifacts. On interruption, check existing runs before dispatch. Verify the final exit status and artifact identity before reporting results. Do not use partial output to select a model.

## Testing

Test each behaviour at the cheapest level (unit, then component, then e2e); every bug fix gets a failing-first regression test and every new control a test that drives it; large generated meshes on load and export paths; e2e on Chromium and WebKit; speed budgets. Full guideline `docs/testing.md`, open gaps `project/testing/coverage-gaps.md`.

## Site facts

- Run `sudsy check` from the repo root before pushing (CI checks the whole repo; the exclusions and their reasons are in `sudsy.yaml`).
- Open work is listed only in `project/tracker.md`.
- Published filament data (OpenPrintTag): `docs/openprinttag.md`.
- Prior art: spoolmix (`project/spoolmix-deep-dive.md`), community findings (`project/community-research.md`).
