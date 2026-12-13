# Standing rules and decisions (Maia)

Folded in from the old project memory (Dec 3 2026). Current state of the work: `project/handoff-2026-12-03.md`. Facts that git history already records (commit hashes, per-day status) are left out. Each rule keeps its reason, so a future session can judge edge cases.

## Decisions only from correct data (Maia, Dec 13)

Never base a design decision, or a result told to Maia, on data measured off-protocol: references other than the assigned black and white patches, card-wide or fallback normalisation, clipped or hot-spot regions, or a substitute pipeline. If the assigned references are unusable, report the measurement as failed and ask for a re-shoot or re-print; do not fill in with other areas. State the data source and its flaws next to every result. Why: the depth-ladder analysis normalised the shallow cells with fallback references, because they sat in a hot spot with clipped white strips. The lead reported "shallow cells are brighter, matches the box model", and that would have permanently set the card depth. A permanent wrong direction costs far more than extra prints or photos. Brief every research, measurement and implementation agent with this rule.

## Project goal

Web tool (public, hosted on GitHub Pages, bingsubandit/p3c-recolor) that recolors multicolour 3MF and textured models with mixed filaments, calibrates by eye from a photo, and exports a 3MF for Bambu Studio. Full text: `docs/goals.md`.

- Generalise to ANY filament combination, any colour and transparency (CMYK plus clear, very translucent CMYK). Why: Maia found plans too P3C-specific. This is the reason for the physical light model.
- Transparent model parts must be supported even if clear is rarely useful in mixes. Input is per-part or per-palette-colour transparency (clear or tinted, plus attenuation). Surface alpha only is out of scope. Clear-through sections are printable: any closed-mesh part gets its own slot through its volume; only painting and textures are surface-limited (about 1 mm). Clear parts need per-part 100% infill or all-walls.
- Best-effort pre-calibration from published hex plus TD; accuracy shines after calibration.
- Must beat Bambu FilamentMixer, Prusa ColorMix and FullSpectrum in accuracy (`data/benchmark/results.md`).
- Calibration is guided, dynamic, optimised for accuracy against print time and cost, and robust to lighting, phones and photo quality. Design it from first principles: one print that isolates each optical behaviour (extinction vs albedo via black/white backing and thickness wedges), not just chosen recipes.
- Foundational methods (Maia, Dec 7): every component maps onto a known problem (inverse rendering, camera and photometric calibration, radiative transfer, robust statistical estimation, experimental design). Use the established formulation and method for it, not custom logic, cut-offs or magic constants; any remaining hand rule needs a stated derivation. Audit: `project/research/methods-audit-2026-12.md`.
- No band-aids: band-aids exist only for model limits. Solve them in the physics and remove them; benchmark reports show results with and without each. The black-in-colours optimiser rule (with its toggle) and the opaque-dark role were both removed Dec 12 (Maia); evidence `project/research/black-bandaids-2026-12.md`. The black patch (dose 3x max(k, 5%)) was removed from the site's v1 model, the calibration fit, the bake and the preview on Dec 10 by Maia's decision ("stop using the patch"): black is treated like every other filament, with no black-specific dose rule. Only the v2 model's historical `blackModel: 'patch'` variant keeps it (`lightmodel/v2/materials.ts`).

## Maia's decisions

- V1 targets the P3C with Bambu Studio. Built first for her, designed for more printers and presets later. Recolor only. Client-side in the browser strongly preferred. Black is allowed but controlled by the optimiser. Calibration by eye from a photo (no colorimeter), depth up to the user. One switch-count slider (no exact purge or time math). Palette swaps re-solve automatically. Done means a preview she can trust.
- The light simulation (Monte Carlo wall slice) is the colour model, chosen over per-channel Yule-Nielsen on a real print.
- Faces steeper than 30 degrees are treated as walls (45 degree roofs look like walls). Two prints: a general calibration strip for first-time setup, and a project-specific palette print for by-eye adjustment.
- Work autonomously through the plan; report results, do not block on her. Real-model test step skipped; slug print deferred, site first.
- Sea slug (third-party) is scrubbed from git history: keep it only in gitignored `reference/samples/` (tests skip when absent). The bundled example is a self-made painted cube.
- Every sudsy bug gets a minimal repro in `project/sudsy-bugs/README.md`. Unit, component and e2e tests are all wanted.
- One-step palette (Maia, Dec 12): choose the N printable mixes directly, minimising the area-weighted visible error over all model colours. Why: the two-step cluster-then-map picks clusters without knowing which mixes are printable, so error is lost between the steps. Design and pre-registered evaluation: `project/research/onestep-palette-2026-12.md`.
- ΔE2000 throughout, for merging, mapping and the reported error (Maia, Dec 12). Why: one perceptual metric end to end; the old pipeline clustered in CIELAB Euclidean and reported ΔE00.
- Out-of-gamut colours keep their hue (Maia, Dec 12), by hue-preserving gamut mapping per CIE 156. Why: a vivid blue printed as a purple reads as a wrong colour, worse than a duller blue.
- The automatic "Merge colors closer than ΔE" setting is removed; manual merge stays (Maia, Dec 12). Why: the one-step solve decides how many distinct mixes there are; an extra threshold would double-count it.
- The palette size slider is the direct limit on mixes (Maia, Dec 12). The per-colour switch penalty (`simplicityPenalty`, App.tsx) is replaced by an optional cost per extra component. Why: the slider says what she wants (how many mixes); the penalty only approximated it.
- Custom mixes and target edits are fixed points of the solve (Maia, Dec 12). Why: a colour she set by hand must not move when the optimiser re-runs.
- Default colour process ("0.20mm CMYK" on P3C): 0.2 mm layers, 3 walls arachne, 5% infill, top 5 / bottom 3, prime volume Saving. Flush into infill off for calibration prints. Use as calibration defaults.
- Long simulations and fits run on GitHub Actions, not on Maia's laptop (Dec 9: a local run took over 6 h with sleeps and 2-h command limits).
- Do not propose new model parameters or model changes without registered evidence (Maia, Dec 9: "this is exactly how the black patch got added").
- Decision (Maia, Dec 10): the recipe optimiser uses a filament in a mix either not at all or with a sub-layer of at least 0.024 mm, the same rule for every filament (no black-specific rule), expressed as a height so it adapts to the layer height (12% at 0.2 mm, 20% at 0.12 mm). Reason: 0.024 mm is the lowest film thickness at which the print V deposit uncertainty (G1 deposit 0.0036 mm, 95% upper 0.0131) changes the predicted colour by at most 2 dE00, the photo resolution (repeat photos agree to 1.3 to 1.9 dE00); the limiting case is M+K on flat tops, and a 10% limit-of-quantitation cross-check gives about 0.020 mm. Code: `MIN_SUBLAYER_MM` in `app/src/lib/optimizer.ts`, enforced in the feasible set (with sub-layer off, on the p/q snapped ratios).
- Keep tests small: a full plate of about 2 h is too long. Internal test prints (ours, made once to measure printer or model constants) may take longer when that buys a better measurement: an up-front cost is fine (Maia, Dec 12). Print time and filament matter most for the user calibration plates, which every user prints.

## Printer and filament setup

- Bambu Lab P3C, Bambu Studio 2.9.2. It had 5 nozzle heads; Maia has 6 heads since Dec 6 (how the project and export carry N heads: `docs/bambu-studio-notes.md`, "6-head P3C"; the app has a head-count input and a per-slot "use for colours" switch, and never assigns supports: that is chosen in Studio). Slots: 1 Cyan (Snapmaker CMYK PLA), 2 Magenta, 3 Yellow, 4 Black, 5 Bambu White.
- Slot 4 is Overture opaque black. SUNLU Transparent Mist Black (no published TD) was swapped into slot 4 at times while there were only 5 heads. Say which black a print used. The in-app opaque-black reminder was removed (Maia, Dec 5).
- Bambu sub-layer mechanics: with `enable_mixed_color_sublayer` each layer is split per component, higher slot on top, no minimum height in code. Sublayer off snaps ratios to p/q (q <= 10). Details and quirks: `docs/bambu-studio-notes.md`. Add every new Bambu quirk or test-print mistake there.
- Maia owns a P3C. The P3C is the only printer verified on hardware; the other catalogue printers are not marked as verified or unverified in the UI. Calibrations record the printer they were made on (absent = P3C); the app says "Calibrated on a P3C, not on this printer" only when the active printer differs from it.
- Other filaments she has: SUNLU Transparent Mist Black PLA (slot 4 at times), cloudy white PETG, fully transparent PETG and black PETG (fully opaque). The PETG filaments are different brands (brands unknown, ask when needed) and print with standard default settings. She can do test prints with them.
- Decision (set by the lead, changeable via `REQUIRE_PAPER_WHEN_LOW_CONTRAST`): CMY with no black or white requires white paper in the photo, otherwise calibration is refused. Reference contrast must be at least 1/3 of paper white (`docs/calibration-reference-contrast.md`).
- Decision (Maia, Dec 5): the export block for non-PLA filaments (PETG etc.) is removed; they export normally. A recipe still only mixes filaments of the same material (`app/src/lib/materials.ts`).
- Set notes (calibration dialog "check the set" area and trust popover) are plain language, never the word role: no white, no opaque black, clear or see-through filament, non-PLA, single filament, calibration done on another printer (`lib/setNotes.ts`).
- Keep the template's `slice_info.config`, Application version (02.09.02.62) and `filament_settings_*.config` in every export, otherwise Bambu Studio shows a custom "project inside preset" printer.

## Print design rules

- Every test or calibration print is split into pieces of at most 130 mm, each on its own base with its own white and black references. Never one long row. Why: close-up photos give pixels per patch, and the lighting gradient along a long row (up to 26%) hurts accuracy. Brief every design or generator agent with the checklist in `docs/bambu-studio-notes.md` ("Test-print design checklist") and check the result against it.
- Test prints are minimal: only new variants, no repeats, plain rounded-rectangle base fitted to the pieces.
- Plate v3: two 8-unit pieces plus a separate wedge piece (W reference pins 6 mm, K pins 3 mm, alternating); reference pins have the unit's full outline and alternate black and white; skin-over-K and skin-over-W side by side; flat faces kept over round (a same-angle black pin cancels sheen); an optional add-on plate for very clear filaments. Print v3 after the confirmatory re-score and the pre-registration of predictions (the information-loss question was settled Dec 3 at 64k photons: Monte Carlo noise; see `project/handoff-2026-12-03.md`).
- Slicing: in a multi-part object Bambu merges infill of touching parts into one filament even at 100%; set top/bottom shell layers high (about 20) for swatches. With the prime tower on, separate objects share one layer height; use one multi-part object plus `layer_config_ranges.xml` for layer-height tests.

## 3MF validation rule

Run `python3 tools/check_3mf.py FILE` on every 3MF before giving it to Maia (app export, hand-built or merged). It must print OK, then still verify the slice. Why: a hand splice reused object ids across model files, so Bambu pulled the nub mesh into the wedge object, and the app exporter wrote triangle soup with open edges. The checker also warns for any piece longer than 130 mm.

## Evaluation protocol (honest evaluation)

Never score a change on data used to fit it or to choose it (model family, constants, thresholds, hand rules). Why: the pre-calibration prior was reported on sets that had influenced its design, so the 6.8 holdout figure was optimistic; the shipped benchmark gave 8.6, worse than Prusa's 7.8.

- Fit and select on Prusa's fitting set only, with cross-validation by filament inside it.
- Locked test sets: the Prusa holdout, our calibration check print, the translucent black prints. Score once per change, at the end, report as it comes out. The model test print (IMG_2751) was retired from the locked sets by Maia, Dec 11 2026, because it was already used to fit v1 and v2 (`project/research/v2-takeover-results.md` discloses this); it is now fitting data for the fair test (`project/research/v2-fair-test-plan.md`).
- If a test set influenced a decision, say so and stop calling it held out. The holdout and check print are NOT clean for the muPrior rule; the TK prints are not held out for the black-patch question.
- New prints are fresh test sets: pre-register predictions before photos arrive (plate v3 predictions are in `project/calibration/`).
- Brief every research or implementation agent with this rule.
- Fit black's optics excluding nubs at <= 10% black (dose-floor region); model the floor separately as a minimum effective dose.

## Calibration photo protocol

- Live Photo and phone filters off, ideally RAW/ProRAW, white paper in frame (also under the overhead photo). Why: iPhone processing crushes shadows; unfiltered dark nubs measured 8-11 L* lighter. Lamp photos have strong left-right falloff, so normalise by the baseplate next to each nub or per-row K+W references.
- Observed physics worth remembering: black dominates in every mix (even 5% makes 3 walls effectively opaque); filaments are translucent top-down (wedge results in `project/calibration/wedge-results/`); retraction is a minor contributor to the low-dose floor.

## Measurement ledger rule

Every swatch measurement from every test print goes into `data/measurements/README.md` + `measurements.json` (scripts in `data/measurements/scripts/`, overlay images in `project/measurements/overlays/`) in the same turn it is measured, with per-swatch values and the normalisation method, not just summaries. Why: the calibration-check 3.6/3.3 pass used paper normalisation whose per-nub values were never saved, so it could not be reproduced (stored W-nub values give 11.0/5.7). Commit after each update.

## Git

- PNG/JPG/3MF/PKL/NPZ/TGZ/ZIP/GLB/WEBP are Git LFS (see `.gitattributes`); every clone needs `git lfs install`.
- History was rewritten on 2026-12-04. Old to new commit map: `project/commit-map-pre-lfs.txt`. The backup mirror at `/home/user/lfs-backup.git` is ephemeral.
- Workflows do not check out with `lfs: true` (GitHub free LFS bandwidth is 1 GiB/month; a full pull is 67 MiB per job). `ci.yml` and `pages.yml` check out with `lfs: false` and then run `git lfs install --local && git lfs pull --include="app/public,app/src/assets,app/tests/fixtures"` (about 1 MB), the only LFS files the app, its tests and the build read. `sim.yml` and `verify-nightly.yml` pull no LFS files (their scripts and verify tests read only JSON). If a job reads other LFS files (for example `project/...`), add that directory to `--include` (comma-separated) in the workflow's pull step; a missing pull shows up as a pointer file.

## Long runs on GitHub

Ablations, identifiability checks, slow test sets and fits over about 10 min run on GitHub Actions free runners, not the 4-core dev box. Why: three agents' simulations put load at 13-16 and made everything 3-4x slower. Put the script in `app/sims/<name>.sim.ts` on a branch (Actions dispatches from a pushed ref; everything else goes straight to main, `CLAUDE.md` "Git workflow"), push, dispatch `.github/workflows/sim.yml` with one variant per job (6 h max); how-to in `app/sims/README.md`. Nightly physics verify is `verify-nightly.yml`, one job per test file. Brief every agent that runs simulations with this.

- Waiting on long jobs (Maia, Dec 9, corrected). The agent that needs the result waits for it itself, without polling and without handing the work back: after dispatching, it starts ONE background watcher (a shell loop that sleeps 1 min between status checks and exits when the runs are complete; template `tools/watch_runs.sh`) and ends its turn with a one-line status. It is re-invoked automatically when the watcher exits and carries on. No Monitor loops, repeated short checks or foreground sleeps. Why: short-timeout polling wasted tokens, and handing back to the lead was worse (the lead reads a report and must resume the agent, reloading its context). Long jobs on Maia's machines (a background command there never wakes the agent): start the job in the background so that it writes a `.done` marker with its exit code when it ends, then wait with ONE blocking foreground call of up to 10 min that loops on the marker (sleep 30 inside the call) and prints only 'running' or the exit code; repeat only that call, and read the results once the marker exists. Never peek at partial output or JSON between short sleeps. Tested on Maia's laptop (Dec 10): a background job there runs to completion but never wakes the agent; the blocking marker wait returned exactly when the job ended (one call for a 2-min job). Write the loop with a literal list (`for i in 1 2 ... 19`), not `$(seq ...)`, so the laptop's permission check can read it. Remove every scratch folder and file on Maia's machines when the work is done.

## Testing

Test each behaviour at the cheapest level (unit, then component, then e2e); every bug fix gets a failing-first regression test and every new control a test that drives it; large generated meshes on load and export paths; e2e on Chromium and WebKit; speed budgets. Full guideline `docs/testing.md`, open gaps `project/testing/coverage-gaps.md`.

## Delegation

See `CLAUDE.md` (agent rules, including "Git workflow": fresh clone, push straight to main). The owner's reasons: save the orchestrator's tokens; implementation, debugging, CI fixing, pushing, dispatching and monitoring runs and log reading are not the lead's work. Hard research and planning go to Opus, implementation to Sonnet, mechanical work to Haiku.

## Site roadmap facts still true

- Built (see git log for detail): first-time calibration with photo measure and in-browser fit and rebake, generalised printer and filament setup (`PrinterSetup`, `filaments.ts`, `printers.ts`, `sets.ts`), banded calibration plate with per-nub normalisation, unit, component and e2e suites, CI and Pages.
- Run `sudsy check` from the repo root before pushing (CI runs sudsy 0.0.4 over the whole repo; only gitignored output, `**/*.config`, the crash repro and the size-budgeted `openprinttag.json` are excluded, each with its reason in `sudsy.yaml`).
- Open: transparency in mix targets and the optimiser, adaptive calibration design, lighting and phone robustness study, plan workstreams WS8, WS10 to WS14 (`project/research/plate-v3-app-plan.md`).
- The OpenPrintTag database (github.com/OpenPrintTag/openprinttag-database) has about 126 entries with TD and could seed starting TD guesses for presets; SUNLU Mist Black is not in it.
- Prior art: spoolmix (`project/spoolmix-deep-dive.md`), community findings (`project/community-research.md`).
