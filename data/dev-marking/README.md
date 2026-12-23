# Dev marking tasks (`?dev`)

`tasks.json` is the manifest of the `?dev` page (`src/components/DevPage.tsx`, `src/lib/devTasks.ts`). This folder
is outside the site: the dev server serves it at `/dev/` (`app/devMarking.ts`, `devMarkingServe`) and the production
build never copies it (`noDevPhotosInDist` fails the build if `dist/dev` or any of these photos is in `dist`). The `?dev`
page therefore works only on `npm run dev`; the e2e spec `e2e/dev.spec.ts` runs in the `chromium-dev` project. Files
here are plain, not LFS (`.gitattributes` override, as before the move); keep each photo under about 1 MB.

## Photos and the pixel grid

Each photo is the DNG decoded with the app's own reader (`readDngFile`, `maxDim` 2400, upright by the Orientation
tag), the same call as `data/measurements/scripts/bleed_decode.ts`, written as an sRGB JPEG (quality 90, no metadata) of
exactly the decoder's output size (2016 x 1512, or 1512 x 2016 for portrait shots). There is no resampling, so a click
at (x, y) on the JPEG is the pixel (x, y) of the decoded DNG that the offline measurement reads. Exported clicks files
carry the source DNG's name and SHA-256 as the image hash and the grid as its size, so they read like clicks made on the DNG.
The JPEG is 8-bit and lossy, so corner snapping can move a point by a fraction of a pixel against the DNG's.
Test: `tests/unit/devTasks.test.ts` (grid of the manifest = decoder output for the fixture).

Render (from `app/`): `npx tsx scripts/render_dev_photos.ts OUT_DIR APC_0042=/path/to/APC_0042.dng ...`; it prints the
`photos` entries for `tasks.json`.

## Tasks

`staged: true` tasks are hidden and their image is not committed (waiting for consent to publish). To switch one on:
put its JPEG in `photos/` and set `staged` to false (or remove it), in one commit.
Review tasks preload the committed clicks from `clicks/` (copies of `data/measurements/black_v/clicks_*.json`
entries). T photos were measured with their own corner set, so only the corners that coincide with the marker's are
preloaded; place the rest.

### Task fields (instructions are data, not prose)

Each task has `goal` (one line), `photoNote` (what the photo shows), `corners[]` (one short instruction per fit
corner, click order; absent = the plate's own labels), `checks[]` (the held-out check corners), `notes[]` (callouts
`{text, level: 'info'|'warn', at: [step, ...]}`, 0-based over corners then checks, shown only on those steps) and
`schematic` (`front`, `top`, `top-x-up`, `wedge-k-down`, `wedge-k-up`: the view and the turn of the diagram, see
`SCHEMATICS` in `src/lib/devTasks.ts`). The page shows one step at a time from these. The diagram is drawn from the
plate's own corner positions, so it cannot drift from what the marker asks for. The photo opens fitted to the window;
the buttons, mouse wheel and two-finger pinch zoom and pan; press and hold shows a magnifier, release places the
corner exactly at its crosshair (Esc or leaving the photo cancels).

## Set N (plate A', robustness set)

The tasks under the heading "Set N (robustness set, plate A')" are the natural-light photos APC_0020 to 0034 (APC_0018,
0019 and 0022, the back views, are not listed: no registered window is visible from the back and the click schemes need a
design decision). They are placement tasks on the plate A' descriptor (`plate: 'A'`, `platePrimeDescriptor`, front views
F, top view T of B, wedge T of C). Set N is held back: no readings are shown, and nothing is read from these photos until the
fair test has frozen its winner. The JPEGs carry no metadata (no EXIF, no GPS), rendered with `scripts/render_dev_photos.ts`.

## T1 (test print T1, as printed)

The group "T1 test print, as printed" has six tasks `t1-APC_0048-dng` ... `t1-APC_0052-dng`, each rendered from its DNG as
above (release plan R7: T1 is a fresh check of the frozen v1 model). APC_0048 (overhead, chosen by geometry before any
colour was read) is listed first and is the primary photo; the other five are the same print under other lighting and
angles, for the robustness check in `project/test-prints/T1/photos.md`. `sourceSha256` is the hash of the DNG: for APC_0048
the stripped file kept in `data/photos/APC_0048.dng` (GPS and image-unique-id removed), for the others the upload (not kept
in the repo); the exported clicks carry it. The upload hashes are in `project/test-prints/T1/photos.md`. Maia agreed the
photos may be public.
Plate `T1` (`src/lib/devT1.ts`): the unit labels are as printed (Amendment 1 of `project/test-prints/T1/preregistration.md`:
magenta where yellow was designed, Y30W70 where M30W70 was designed). The camera is fitted on known 3D points: three base
corners at z = 1 (the outermost point of the rounded K base corner, 1.17 mm in from the sharp corner on both axes) and five
top-face corners at their own height (6, 12.6 mm), eight in all; three held-out checks (tall column 20.6 mm, cavity-6 cap 8.6 mm,
cyan cap 12.6 mm). The registered windows are drawn as geometry only (no value). The last step of every task asks which unit
tops are in a shadow; the answer is exported as `shadowed: [unit labels]` and the export waits for it. `sims/t1_score.sim.ts`
takes the exported clicks and the photo (`CLICKS=... IMAGE=...`, DNG when there is one, else the P3 JPEG) and applies the
shadow rule of the amendment. Nothing has been read from the photos yet.

## List order and priority (Dec 12)

The list is sorted by `rank` (stable; absent = 0) and each task can carry a `label` shown after its title. Ranks: 0 T1
APC_0048 (primary), 1 the five other T1 photos, 2 set N priority, 3 set N optional, 4 the earlier V1 review and V2 re-click
tasks (heading "Earlier review tasks", label "optional, not needed for the release"). Set N priority = 7 of the 14 tasks:
two frames each of A front (APC_0032, 0033), B front (0024, 0030) and C wedge (0028, 0029), and the only B top-down
(0023). Chosen by geometry and sharpness only (variance of the Laplacian of the luminance of the dev JPEG, per frame; the
two sharpest of each view type, B top-down has one frame), before any colour or window was read. The rest are labelled "optional".

## Step examples (what the instruction panel draws)

The panel draws the printed object in 3D for the current step (`src/lib/devScene.ts`, `src/lib/devSteps.ts`,
`src/components/StepExample.tsx`): an overview with every point as a numbered dot (current one large, in the colour of
its kind: base plate corner, pin top corner, unit corner, roof ridge end), the part it is on outlined, and a close-up
with an arrow. Review tasks with committed clicks add "See this point on a real photo" (a 2x crop of the photo around
the accepted click). The step sentence names the part first (colour, count from the left) and comes from `devSteps.ts`
(plate A' and print V) or `devT1.ts` (T1). The point positions are never defined there: they are the plate
descriptor's own corner list (the scorer's `targets` and `checks`); `tests/unit/devSteps.test.ts` checks, for every
task, that each annotated point is a corner of the part its sentence names. `corners` / `checks` in a task still
override the generated sentences.

## Tops print (stage 3B): "click each measured face's 4 corners, twice"

Plate `TOPS` (`src/lib/devTops.ts`), group "Tops print (stage 3B)", listed first (rank -1). One task is one photo and one
slot `P<piece>_<view>`: `overhead` (flat top and 20 degree roof of every unit and pin of the piece), `frontal` (the walls),
`perp45` (the 45 degree faces). The faces, their corner order and the world corners are the frozen `topsGeometry.json`
(`READOUT-FREEZE.md`, "Registration"). Round 1 clicks every face of the slot (face kind, then element left to right, corners
1 to 4 in the face's own order), round 2 clicks them all again. Each step says the round, the face, the element and which corner
(for example "Flat top ... of unit C40M25K35 (number 2 from the left of 9): corner 3 of 4, the back-right ..."), and shows an
example drawing made by `topsSynth` from the same geometry and camera: the whole piece with the face outlined and, in a second
close-up drawing, the four corners numbered with the one to click in red (`TopsStepExample.tsx`, `devTopsExample.ts`).
The task `tops-example-P1_overhead` runs on a synthetic picture (`tops_example_photo.sim.ts` renders it; not a photo).

For a real photo, no file goes into the repository (no further photos are committed): open `?dev`, "Use a photo from this
device (tops print, stage 3B)", choose the DNG, check the slot (`P<1|2>_<overhead|frontal|perp45>`) and the photo number
1..3, and press "Open this photo". A file named `P<1|2>_<overhead|frontal|perp45>_<1|2|3>.dng` pre-fills both. The task is
made in memory (`src/lib/devTopsLocal.ts`) with the same steps, examples and export key `tops_<slot>_<photo number>` as the
example task. The photo is read and decoded in the browser (the app's DNG decoder, upright, longest side at most 2400 px,
the grid the scorer decodes to): no network request, nothing stored, only the exported clicks file is kept. A JPEG or PNG
opens as a preview only; its clicks are refused by the scorer (hash and grid differ). Make one task per photo and piece.

Manifest for the scorer: put the DNGs and the exported `tops_*.clicks.json` files in one folder and run (from `app/`)
`PHOTOS=<folder> npx vitest run -c sims/vitest.sims.config.ts sims/s3b_tops_manifest.sim.ts` (optional `CLICKS=<folder>`,
`OUT=<file>`). It pairs each DNG with the clicks made on it (image name and SHA-256), takes view and capture from the
names, lists every problem (photo without clicks, clicks made on another file, bad name) and only then writes
`manifest.json` (`s3b-tops-manifest-v1`). Then `MANIFEST=<folder>/manifest.json` goes to `sims/s3b_tops_score.sim.ts`.
If windows stay unreadable and the lead stops the reshoots, add `STOP_RESHOOTS=1` (READOUT-FREEZE.md, AMENDMENT3).

**8 corners (`READOUT-FREEZE.md`, AMENDMENT4).** For a photo from this device, "Open this photo (8 clicks)" asks for 8
fixed corners once (`tops/topsResection.ts`), with a drawing that marks the next one and an undo. The camera is fitted from
them; if every window keeps area, the outlines of all faces are drawn on the photo and the question is whether they lie on
the edges: "Looks right" saves `tops_<slot>_<n>_8corners.clicks.json` (`scheme: resection8`, `overlayConfirmed: true`).
"Mark this photo by hand" (also the only choice when the geometry check fails) saves that file as not accepted and opens
the full marking of the same photo; send both files. The manifest builder takes the full one. "Mark every corner by hand"
opens the full marking directly. No fit error is shown, and no pixel is read for the check.

Export: one `<exportKey>.clicks.json` per photo and slot (the marker's `p3c-v3-clicks` file, plate "Stage 3B tops print"). The
scorer `app/sims/s3b_tops_score.sim.ts` (`src/lib/calibration/tops/topsScore.ts`) reads each click by its position in the step order (checked
against the world corner) and takes the first round as the first click and the second as the repeat; it reads `raw`, the click
as placed, not the snapped corner, so the repeat keeps its scatter. A file with a missing click is not read at all (reshoot).
Rehearsal on synthetic renders: `project/rehearsals/tops-2026-12-21.md`.
