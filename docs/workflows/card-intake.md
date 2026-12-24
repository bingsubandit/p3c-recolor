# Card intake: read a photographed calibration card

Turns phone photos (DNG, RAW) of the printed calibration card into per-cell colour readings, using the app's own decoder, detector and measurement code.

## Inputs

- The card design: `project/test-prints/card-2026-12-13/layout.json` (16 colour cells, K and W reference strips) and the slot mapping recorded in `project/handoff.md`.
- One or more photos. For the Dec 13 card these are `data/photos/APC_0056.dng` to `APC_0060.dng` (Git LFS; GPS, unique ids, maker notes and XMP were stripped). **Photos are restricted.** The repository already holds these five stripped copies (a decision made before the restriction was written down); do not add others, and do not commit any DNG or other photo. Safe identifiers (file name and the sha256 prefix of the original) are in `project/test-prints/card-2026-12-13/intake/README.md`. Without the photos the playbook cannot run; a missing photo is missing access, not missing documentation.
- Pull what you need: `git lfs pull --include="data/photos/APC_0056.dng,data/photos/APC_0060.dng"` (14 MB each).
- The photo protocol (Live Photo and filters off, RAW, white paper in frame): `docs/raw-photos.md` and `docs/standing-rules.md`, "Calibration photo protocol".

## Commands

From `app/`:

```bash
mkdir -p /tmp/intake-out    # any scratch directory outside the repository
PHOTOS=../data/photos/APC_0060.dng OUT=/tmp/intake-out \
  npx vitest run -c sims/vitest.sims.config.ts sims/card_intake.sim.ts
```

`PHOTOS` is a comma-separated list. About 18 s per photo on a 4-core box. The script is `app/sims/card_intake.sim.ts` (its header says what it does).

## Outputs

- `OUT/intake.json`: the plan, the detector's geometry and the guard verdicts (G1 to G6), per photo. Safe to read and share.
- `OUT/sealed.json`: the colour readings. **It stays unopened until every prediction arm is saved and committed** ([`predictions-and-scoring.md`](predictions-and-scoring.md)). Reading it earlier makes the card a spent test set.
- Photos the detector refuses are reported with the reason (for example the strips are too oblique). Never replace a refused photo or an unreadable cell with a substitute pipeline; report it and ask for a re-shoot.

## Failure handling

- LFS pointer instead of a DNG: pull it ([`setup.md`](setup.md)).
- Refusal "the strips change along their length", all photos: the shading check; known and fixed on Dec 15 (see `project/test-prints/card-2026-12-13/intake/README.md`). A new refusal is a stop condition: report it.
- Known open detector limits, listed in `project/handoff.md`: a 1-row back-lit swatch card is refused; rows need a colour change in at least half the columns; phone JPEG tone curves are not exactly sRGB.
- A photo at about 60 degrees (APC_0058) is refused by design; it is not a calibration angle.

## Checks

- `intake.json` lists 16 cells for an accepted photo (14 or 16 is recorded for the Dec 13 card; see its intake README for the per-photo result).
- Add every measurement you take to the ledger in the same turn (`data/measurements/README.md`, rule in `docs/standing-rules.md`, "Measurement ledger rule").

## Verified runs

Dec 15 2026, c962426: the command above with `PHOTOS=../data/photos/APC_0060.dng` ran in 18 s, 1 test passed, wrote `intake.json` (plan of 18 entries) and `sealed.json` into a scratch directory. `sealed.json` was not opened. Not re-run here: the other four photos, and `card_score_renorm.sim.ts` (needs the DNGs of the scored set).
