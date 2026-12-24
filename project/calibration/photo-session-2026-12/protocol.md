# Dec 13 card photos: protocol

**The photo session is closed (Dec 24; preregistration.md, Amendment 3). No further photo of this card is asked for.** Five RAW photos with a black T-shirt behind the card (APC_0061 to APC_0065, taken Dec 23) exist and are one capture set of job 1, `cloth1`. The leak question (light from behind or above) is closed without a measurement; light from above stays open.

## Photo instruction (users and job 1)

Put something dark and matt, such as a black T-shirt, directly behind the card, touching it. Keep lamps and windows in front of the card, not behind it. This holds for the photos of both job 1 cards too, taken the same way for both.

## Intake of the five photos (agent)

- Before anything decodes them, Amendment 3 is on `main`.
- Location and metadata are removed from working copies outside the repository; the originals are not changed; no photo is committed.
- One `normal` capture through the decoder, detector and measurement of 5495f58a with the registered half-turn correction. Refused photos and failed guards are reported, never worked around.
- The set counts if the combined valid photos read all 16 cells; then the readings and hashes go into the ledger (`data/measurements/README.md`).
- Job 1 takes pairA, pairB (frozen `targets-v2`) and `cloth1`; without `cloth1`, pairA and pairB.

Run (from `app/`, agent): `PHOTO_DIR=<working copies> OUT=<scratch> npx vitest run -c sims/vitest.sims.config.ts sims/cloth1_intake.sim.ts` (`app/src/lib/benchmark/cloth1.ts`). `OUT/cloth1.json` is committed here. Job 1: `eval2b_calibrations.sim.ts` takes `CAPTURES=<cloth1.json>` and `SET=pairA | pairB | cloth1`; `job1_freeze.sim.ts` takes `CLOTH1=<cloth1.json>`. The 32-photo session intake (`photo_session_intake.sim.ts`) is not run.

**Run once on Dec 24 (result: `cloth1` does not count, 11 of 16 cells).** As Amendment 2 requires, it was run from a checkout of commit 5495f58a with `cloth1.ts` and `cloth1_intake.sim.ts` copied onto it; the same run on main was made first and stopped at the same point. Both stop on APC_0061 (`measurement carries no rel`: its card falls back to a black-only scale), as they would on 0062 and 0063. None of the three has a cell normalised by its own strips, so the intake was then run on 0064 and 0065, which decides the set. All five photos show the card's other face (mirrored), which neither the detector nor the intake can see, so the cell ids in `cloth1.json` and `cloth1-readings.json` are positions as seen (ledger section 3d maps them). A photo of this card must be taken from the face with Magenta top left.
