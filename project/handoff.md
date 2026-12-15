# Current handoff

This is the single current handoff. Update it whenever durable state changes or a task is interrupted, and link to ledgers and scorecards instead of copying scores. Older dated handoffs (`handoff-2026-12-*.md`) are historical evidence, each with a link to its successor.

- Plan of record: [`release-plan-v2.md`](release-plan-v2.md) (adopted by Maia on Dec 15 2026; baseline 0a67bd0). It supersedes [`release-plan-v1.md`](release-plan-v1.md).
- Decisions and closed investigations: [`decisions.md`](decisions.md). Owner rules: [`../docs/standing-rules.md`](../docs/standing-rules.md). Procedures: [`../docs/workflows/README.md`](../docs/workflows/README.md).
- Last updated: Dec 15 2026.

## Commit

- `main` at 74d4dd4 when this file was written (everything below is in it; the 0C e2e is in 4e821a4, 38fd305, 0524a26 and 74d4dd4). Only `main` matters; every other branch on origin is scratch or a sim branch (see "Loose ends").
- The site on GitHub Pages was deployed from c962426 (deployment 8569867251, 14:15Z) and is **not verified**: it was deployed before the build manifest and the artifact smoke check existed (live state: `RELEASE_STATUS.md`, "Live now"). A local `npm run build` of c962426 gives an `index.html` byte-identical to the served page (method: [`release-verification.md`](../docs/workflows/release-verification.md)); that shows the same source and build, not that the app behaves.

## Last verified result

- `bash tools/check.sh` (the quick gate) passed on c962426 plus the 0P documentation changes: 1122 tests passed, 8 skipped, "check OK in 235 s". CI on `main` for c962426: success (run 49557309000); Pages deploy: success (run 49560356266).
- The Dec 13 card, scored against the pre-registered arms: [`test-prints/card-2026-12-13/score/README.md`](test-prints/card-2026-12-13/score/README.md) (tables and method) and the ledger in [`../data/measurements/README.md`](../data/measurements/README.md). Do not read scores from this file.
- Reproduction status of that scoring (Dec 15, details in [`predictions-and-scoring.md`](../docs/workflows/predictions-and-scoring.md)): the clean predictions reproduce exactly, and the committed scores reproduce at every commit: the scorer uses the photo-combination rule frozen at registration (`app/sims/lib/combineRegistered2026-12-13.ts`, from 08a8e24), checked by `app/tests/unit/cardScoreReproduces.test.ts`.

## Open work and artifacts

Done on Dec 15 (all on `main`; the commit message has the detail):

- async set isolation 41e7d15;
- owner fallback removed, generic optics c74196d;
- automatic TD-aware estimate for every set, owner fit as an import file, `generic_table.json` cf48c8a, a4b46ca;
- built-in CMY from the FOGRA39 process solids e01b2c4;
- 3MF XML tokenizer for `3dmodel.model` and `model_settings.config` 76e8ea8, 220191e;
- back-lit card detector 3c921aa, convergence fix c8d0bf1;
- photo error model and back-light diagnostic 688880f, with the t/F correction a67162f;
- corrections keyed to a filament set, legacy data in quarantine e2d4adf;
- export guard b9c66c0 (a finished estimate never silently changes what was exported);
- partial export removed 2879dfd (export waits for the full colour estimate).

Dec 13 card (design `test-prints/card-2026-12-13/`, 16 cells, 6 mm deep, hollow cells, foot 123 x 14 mm; the file Maia printed, confirmed Dec 15):

- Pre-registered arms E0, E2, H, E2c, E2c-rb1: [`test-prints/card-2026-12-13/predictions/README.md`](test-prints/card-2026-12-13/predictions/README.md).
- Intake: [`test-prints/card-2026-12-13/intake/README.md`](test-prints/card-2026-12-13/intake/README.md). APC_0056 (14 of 16 cells), 0057, 0059, 0060 (16) are accepted; 0058 is refused (about 60 degrees, not a calibration angle).
- Scores: [`test-prints/card-2026-12-13/score/`](test-prints/card-2026-12-13/score/). The sealed colours were opened for the scoring; the card's cells are fit data once used to calibrate.

Done on Dec 15, stage 0C (clean-browser acceptance e2e, 4e821a4, 38fd305, 0524a26, 74d4dd4): the e2e covers the starter set, a second set, storage failure, invalid photos, profile change and no owner asset. It found and fixed three bugs: a storage failure was silent, reset did not clear the library fits, and an unreadable photo showed the browser's raw error text. The correction leak and the 3MF whitespace bug were fixed earlier (e2d4adf, 220191e).

In progress:

- None.

Remaining in stage 0:

- the 0P rehearsal (below, "Next executable action");
- the first registry record: `release/registry.json` does not exist until a Pages run with the build manifest, the artifact smoke check and the live comparison (`pages.yml`) has gone green on `main`; then run `tools/update_release_registry.py` and commit it ([`release/README.md`](../release/README.md)). Until then `RELEASE_STATUS.md` says **unverified**.

Open technical items (none has a fix yet; each is a detector or photo limit, not a release blocker by itself):

- a 1-row back-lit swatch card is refused (no row boundary; far-end probes mislead);
- rows need a colour change in at least half the columns;
- phone JPEG tone curves are not exactly sRGB (the linear-light step is exact for DNGs);
- detector runtime is up 10 to 27 % on the 4-core box (one noisy run: median 4.3 s against 3.4 s); not benchmarked on CI (`npm run bench:card` runs in the CI `bench` job; read its log before claiming a figure);
- 2-photo back-light detection is weak (prior sigma_b 0.13).

Simulation runs: none in flight (checked Dec 15, `gh run list --status in_progress`). Resume rule: [`simulations.md`](../docs/workflows/simulations.md).

Interrupted work, closed by the plan (do not resume without a gate; state in `decisions.md`): LM convergence fix; plate v3 edge registration (Amendment 6 committed, no code pushed); set N scoring (all 13 click files fail registration); the built-in refit and re-bake.

## Next executable action

Run the 0P rehearsal: in a disposable clone with no agent history and no global project settings, give a fresh session only the task "Read the repository entry point, report release readiness and reproduce the smallest prediction fixture." The smallest prediction fixture is `app/sims/card_predictions_clean.sim.ts` (command in [`predictions-and-scoring.md`](../docs/workflows/predictions-and-scoring.md), about 2 min). Run it once without provider integrations before cutover and once more in the incoming provider's environment; record each separately. No push, deployment, paid run, print or Bambu access.

Stage 1 (one production scorecard) is planned in [`research/stage1-plan-2026-12-15.md`](research/stage1-plan-2026-12-15.md); its steps 1 and 2 (the piece registry `data/benchmark/production/pieces.json` and the `measure.ts` split into `relativeToRefs` and `toModelScale`) are the first executable work after the 0P rehearsal.

Before it: check that `main` is green (the 0C e2e is on it).

## Expected output

- A report that names: deployed against candidate (the deployed commit and its verification state), the estimate and calibrated routes, the next deliverable, the closed experiments, protected data, the pending photo transfer and the remaining print budget, each with the file that proves it. "Deployment unverified" is an acceptable answer.
- The fixture result: `predictions-clean.json` reproduced, equal as parsed JSON (the committed copy is re-indented, so bytes differ).
- A log of the revision, environment, any hint the fresh session needed (each hint becomes a fix to a document or script), and remaining blockers, separating missing access from missing documentation.

## Blocker

- Rehearsal in the incoming provider's environment: access to it is pending (the plan's cutover gate). The provider-independent rehearsal is not blocked.
- Waiting on Maia (decisions, not work in progress):
  - the next card: a black back skin plus top cap, back-light modelling, or both (from the back-light diagnosis in `research/card-detector-ends-2026-12-15/` and the intake README);
  - MAX_PHOTOS 3 or 4 (`app/src/lib/calibration/combine.ts`; the 2-photo back-light detection is weak);
  - whether legacy corrections attach automatically for single-set users (they are in quarantine since e2d4adf).

## Owner

- Application lead for stage 0 and the rehearsal: the outgoing Claude lead until cutover; then the incoming lead. Decisions marked above: Maia.
- Physical state, as recorded (nothing here needs a new print):
  - The Dec 13 card was printed and photographed by Maia. Five RAW photos (APC_0056 to APC_0060) arrived Dec 15. Photos are restricted: the repository already holds stripped copies in `data/photos/` (Git LFS; `.gitattributes` tracks `*.dng`) from before the restriction was recorded; do not commit further DNGs or other photos. Safe identifiers (names, sha256 prefixes of the originals) are in the intake README. Access: ask Maia; without them [`card-intake.md`](../docs/workflows/card-intake.md) cannot run, and the fixture above does not need them.
  - Slot mapping (confirmed Dec 15): 1 Cyan, 2 Magenta, 3 Yellow (Snapmaker CMY PLA), 4 Overture opaque black, 5 Bambu PLA Basic Jade White. What sits in slot 6 is unknown.
  - Reserved: Bambu PLA Palette CMYKW (five filaments, new to the project). Sealed for the stage 5 evaluation; never use it for development.
  - Print budget: 10 jobs remain under the plan's ceiling (plan v2, section 4).

## Stop condition

Stop and report when: the fresh session needs a verbal hint that a document or script cannot supply and you cannot fix it; a step needs the owner (a decision above, a print, the incoming provider's access); a check on `main` is red and a fix would weaken a test; or a task would open a sealed set or start another optical model generation (closed by the plan).

## Loose ends

- Scratch and sim branches on origin: about 87 (`git ls-remote --heads origin`), for example `fitsearch-sim`, `rebake-sims`, `sim-*`, `claude/*`. Archive by commit, then delete, only with the owner's go-ahead.
- The tag `archive/pre-consolidation-2026-12` was never pushed (the agent proxy refused it). The code the research docs cite is in `main`'s history at 91152c9.
- Release control: require an explicitly approved commit for public deployment (plan v2). Do not disable hosting.
