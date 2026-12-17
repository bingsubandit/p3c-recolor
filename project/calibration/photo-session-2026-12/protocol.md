# Photo session Dec 2026: protocol for Maia

You photograph the card you already printed on Dec 13 (the 16-cell card, standing up). Nothing is printed. About 45 minutes, 32 photos. The aim is to see whether light that comes in from behind or from the top shines through the coloured cells. The pre-registered predictions and the rule are in `preregistration.md` (committed before any photo exists); do not look at results until all photos are taken.

## What you need

- The Dec 13 card, standing upright, front towards you. Stand it so it cannot fall (a block behind or to the side, not touching the front).
- A sheet of white paper, flat on the table in front of the card, in the picture in every photo.
- A matte black occluder, two pieces if you can:
  - **Back occluder:** a piece of matte black card stock (or black felt or velvet on a board) about 160 mm wide and 40 mm tall, standing against the back of the card, with its top edge level with the top edge of the card. It must not stick up above the card, as seen from the front. It may touch the back of the card. It must not reach the front face or stand in front of it.
  - **Top occluder:** a flat piece of the same black card laid on the top face of the card, reaching backwards (away from you). Its front edge is flush with the front face of the card and does not overhang it. It must not shade the front face or show above the card in the photo. If a thin dark line shows above the card, that is fine; a broad dark band above the card is not (the app then reads the card upside down).
  - Not shiny paper, not a phone screen, not a printed part (a gloss black print reflects the lamp).
- Phone camera: RAW/ProRAW (DNG). Live Photo off. All filters, HDR and beauty modes off. No flash. If the camera app allows, lock exposure and focus once at the start of a session (press and hold on the card) so the black occluder does not change the exposure.

## One session (do it 4 times)

A session is one camera position and one lighting. Between sessions, move the camera (stand up, put the phone down, and set it up again: slightly different distance, height and angle, straight-on to the card, at most about 15 degrees off) and change the lighting (a different lamp position, or a window instead of a lamp, or a different time of day; keep the light above the camera and out of the mirror angle, so that no lamp shows as a reflection in a cell; diffuse light is best). Session 1 can be your usual setup. Within a session do not move the card, the paper, the phone's position or the light between the three parts below. A tripod or a phone leaned against a stack of books is best.

Each photo: straight on at the height of the middle of the card, the card filling most of the frame (the same as the Dec 13 photos), the white paper in view, nothing else touching the card.

1. **Normal, 4 photos.** Nothing behind or on the card. Take 4 photos.
2. **Back occluder, 2 photos.** Put the back occluder in place. Take 2 photos. Remove it.
3. **Top occluder, 2 photos.** Put the top occluder in place. Take 2 photos. Remove it.

Order within a session: normal, back, top. Check each occluded photo on the screen: you see the same card in the same place as in the normal photos, the cells are not shaded, and there is no broad dark band above the card.

## File names

The photos must map to their session and condition. Choose one way:

- **Rename (preferred).** `s<session>_<condition>_<n>.dng`, with the session 1 to 4, the condition `normal`, `back` or `top`, and n counting from 1 within that session and condition. Example: `s2_back_1.dng`, `s2_back_2.dng`, `s3_normal_4.dng`. Totals: 4 sessions x (4 normal + 2 back + 2 top) = 32 files.
- **Or a sheet.** Keep the phone's names and fill in `sheet-template.csv` (one line per photo: the phone's file name, the session, the condition; the template lists the expected names, replace the first column). Name it `sheet.csv` and put it in the same folder as the photos. If you send photos by chat uploads, say in the message which photos belong to which session and condition, in the order shot.

## Privacy and what is committed

- Photos carry GPS and a unique id. Before you hand a photo to anyone, remove location and metadata (Photos app: share, options, location off; or `exiftool -overwrite_original -gps:all= -XMP:all= -MakerNotes= -ImageUniqueID= *.dng` on the Mac). First, if you can, write down the hash of each original: `sha256sum *.dng > original-hashes.txt` (macOS: `shasum -a 256 *.dng > original-hashes.txt`) before stripping, and keep that file with the photos. The intake records only a short prefix of each original hash.
- **Photos are not committed.** The repository takes no photos and no DNG any more. Only derived values (per-cell `rel`, the decision table) and the sha256 of each photo as read (and the prefix of the original) go into the repository. The intake warns if a photo still carries a GPS block.

## Where the files go (placeholder)

A local folder outside the repository, for example `~/p3c-photo-session-2026-12/inbox/` on the machine that runs the intake. It holds the 32 DNG files, and `sheet.csv` and `original-hashes.txt` if used. The photos arrive as chat uploads or from your Mac; whoever receives them puts them in that folder. Nothing is created in the repository for them.

## Running the intake (agent, local, about 20 s per photo, 12 minutes for 32 photos)

From `app/` (the DNG is decoded locally, decision D3; a missing folder skips the test):

```bash
PHOTO_DIR=~/p3c-photo-session-2026-12/inbox OUT=~/p3c-photo-session-2026-12/out \
  npx vitest run -c sims/vitest.sims.config.ts sims/photo_session_intake.sim.ts
```

It reads the names or `sheet.csv`, checks the counts against this protocol, runs every photo through the frozen intake (decoder, detector and card measurement of `app/src/lib/benchmark/intake.ts`), combines the photos of each capture with the frozen centre rule, and writes in `OUT`:

- `rel.json`: per capture and cell the `rel` and its standard error, with the photo sha256 values (and the original prefix), plus `captureSets`: the 4 normal captures, the capture sets for 2B.
- `decision.json` and `decision.md`: the decision table and the outcome by the rule of `preregistration.md` (back skin, top cap, both, neither, or undecided).

The intake lists problems instead of repairing them: a photo that the detector refuses, fewer than 16 readable cells in a capture, a capture with the wrong number of photos, an occluded photo in which the card was found upside down or elsewhere than in the normal photos. A refused or flipped photo is reshot, never replaced by another pipeline (standing rule on off-protocol data). Then commit `rel.json`, `decision.json`, `decision.md` and the ledger entry (`data/measurements/README.md`), never the photos.

From `rel.json` to the 2B calibrations and the freeze, with no hand step: `app/sims/eval2b_calibrations.sim.ts` takes `CAPTURES=<rel.json>` and `SET=session<N>` and reads that session's normal capture through `app/src/lib/benchmark/captureSetsFromRel.ts` (the photo sha256 values go into every run record). After all 60 calibrations, `app/sims/job1_freeze.sim.ts` (`CAL_DIR`, `REL`, a new `SIM_OUT`) fills the optimizer slots, predicts them from the saved tables and writes recipes-v2, the predictions and the hashed manifest. Neither opens a photo. The real freeze runs on Actions or a runner (the estimate arms bake 32 recipes at reference photons; python3 is needed for the comparators).

## Why the occluder must not rise above the card

The detector tells the top of the card from the bottom by the dark foot below it: the band beyond the foot's end must be darker than the band beyond the other end. A black card or sheet standing above the card makes the top darker and the card is read upside down (shown by the synthetic test in `app/src/lib/benchmark/photoSession.test.ts`; the intake refuses such a photo with that reason). Hence: the back occluder is flush with the top of the card, and the top occluder lies flat.
