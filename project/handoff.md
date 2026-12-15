# Current handoff

This is the single current handoff. Update it whenever durable state changes or a task is interrupted. Older dated handoffs (`handoff-2026-12-*.md`) are historical evidence.

- Plan of record: `project/release-plan-v2.md` (consultant revision, adopted by Maia on Dec 15 2026; baseline 0a67bd0). It supersedes `project/release-plan-v1.md`.
- Decisions and closed investigations: `project/decisions.md`.
- Owner rules: `docs/standing-rules.md`.

Last updated: Dec 15 2026, by the outgoing Claude lead.

## Where things stand

- **Branch:** `main` only. Everything else on origin is scratch or a sim branch (see "Loose ends").
- **Live site:** GitHub Pages deploys every main push that passes CI (`.github/workflows/pages.yml`, run on `workflow_run`). The last deploy observed was for b80603e (Dec 14). The deployed build is **unverified**: there is no build ID or clean-profile smoke check yet (plan, stage 0, "Release status").
- **CI on main:** green at b80603e. It was red from b5ab358 to 9717d9d (the card guards broke the calibrate e2e) and was fixed by 0a67bd0 (hand corners snap to the card edges).
- **Repository visibility:** public (GitHub API, Dec 15).

## Physical state

- **Calibration card:** printed and photographed by Maia. Five RAW photos arrived on Dec 15 and are in `data/photos/APC_0056-0060`. Intake is in `project/test-prints/card-2026-12-13/intake/`. The first run refused all five because of a false alarm on smooth shading. After the fix of Dec 15, APC_0056 and APC_0060 are readable (14 and 16 of 16 cells); On APC_0057 and 0059 the detector fits the wrong outline (top faces, foot): detector failures on good back-lit photos. APC_0058 is at about 60 degrees, not a calibration angle. Diagnosis and an unfinished fix (not on main): `project/research/card-detector-ends-2026-12-15/`; it needs a planned design (formulation, robust scale) before more code. Colours are still sealed.
  - **Detector redesign landed (Dec 15, main 3c921aa):** the back-lit card detector (fine stages take the height from the face's own features, per-group robust scale about zero, orientation ranked first, linear-light edges). APC_0057, 0059 and 0060 are accepted with all 16 cells; 0056 with 14 (cells 6 and 7: G4); 0058 is refused (80 % of the strip edges, about 60 degrees). Readings `intake/measured-dll.json`, scored against the pre-registered predictions in `score/README.md` ("Added photos 0057 and 0059"). The older text above on 0057/0059 is superseded.
  - Open for the detector: a 1-row back-lit swatch card is refused (no row boundary; far-end probes mislead); rows need a colour change in at least half of the columns; phone JPEG tone curves are not exactly sRGB (the linear-light step is exact for DNGs); runtime on the 4-core box, 12 MP: median 4.3 s against 3.4 s before in one noisy 5-run bench (+27 %, min 2.7 s against 3.0 s), so re-run `npm run bench:card` on CI before claiming a figure.
  - The design sent to Maia on Dec 13 was 16 cells, 6 mm deep, hollow cells, foot 123 x 14 mm (main 7457c7f).
  - The file and slice are saved in `project/test-prints/card-2026-12-13/`.
  - Maia confirmed on Dec 15 that this is the file she printed.
- **Slot mapping:**
  - Assumed default P3C set: 1 Cyan, 2 Magenta, 3 Yellow (Snapmaker CMY PLA), 4 Black (Overture opaque, presumed), 5 White (Bambu PLA Basic Jade White).
  - Maia confirmed on Dec 15 that slot 4 held Overture opaque black.
  - What sits in slot 6 is unknown.
- **Reserved:** Bambu PLA Palette CMYKW (five filaments, new to the project). These are sealed for the stage 5 evaluation and must not be used for development.
- **Print budget:** 10 jobs remain under the plan's ceiling (plan, section 4).

## Open work, in plan order

1. **Stage 0P:** knowledge transfer and a clean-session rehearsal.
   - This file, `decisions.md`, the README and AGENTS.md were done on Dec 15.
   - Not done:
     - workflow playbooks in `docs/workflows/`;
     - CI link and handoff checks;
     - the rehearsal itself.
2. **Calibration handoff, step 1:** done Dec 15 for the as-sent design (`project/test-prints/card-2026-12-13/predictions/`). Still needed: add a clean estimate arm after the 0B fixes, before reading any photo.
3. **Stage 0B checks:**
   - set isolation (async race in `sets.ts`/`store.ts`);
   - remove the `lookupOptics` owner-optics fallback (`calibration/library.ts`);
   - TD-aware estimate on creation;
   - card permutation and eligibility count.
4. **Stage 0C:**
   - correction leak;
   - 3MF whitespace parse bug (`threemf/load.ts`);
   - clean-browser paths.
5. **Release control:** require an explicitly approved commit for public deployment. Do not disable hosting.

## Waiting on Maia

- Nothing at the moment.

## Interrupted work (closed under the plan; do not resume without a gate)

All of these were stopped on Dec 15 by the plan ("Do not start another optical model generation"). Each one's state is recorded in `decisions.md`:

- LM convergence fix;
- plate v3 edge registration (Amendment 6 is committed; no code was pushed);
- set N scoring (all 13 click files fail registration);
- the built-in refit and re-bake.

No Actions runs are in flight.

## Loose ends

- **Root debris from Dec 9:** `full.log`, `smoke.log`, `vt.log`, `xrep2.out` are tracked at the repo root. Remove them after checking that nothing reads them.
- **Scratch and sim branches on origin:** there are about 60, for example `fitsearch-sim`, `rebake-sims`, `onestep-step2-sim`, `enginefit-sims`, `slimcard-wip`, `sim-*` and `claude/*`. Archive them by commit, then delete.
- **Archive tag:** `archive/pre-consolidation-2026-12` was never pushed; the agent proxy refused it. The code the research docs cite is still in main's history at 91152c9, so the tag is a convenience only.
