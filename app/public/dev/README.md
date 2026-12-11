# Dev marking tasks (`?dev`)

`tasks.json` is the manifest of the `?dev` page (`src/components/DevPage.tsx`, `src/lib/devTasks.ts`). Nothing here
is LFS (`.gitattributes` override): the Pages deploy pulls LFS for `app/public` on every run, so keep every file
small (each photo under about 1 MB) and never add LFS files to this folder.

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

## Set N (plate A', robustness set)

The tasks under the heading "Set N (robustness set, plate A')" are the natural-light photos APC_0020 to 0034 (APC_0018,
0019 and 0022, the back views, are not listed: no registered window is visible from the back and the click schemes need a
design decision). They are placement tasks on the plate A' descriptor (`plate: 'A'`, `platePrimeDescriptor`, front views
F, top view T of B, wedge T of C). Set N is held back: no readings are shown, and nothing is read from these photos until the
fair test has frozen its winner. The JPEGs carry no metadata (no EXIF, no GPS), rendered with `scripts/render_dev_photos.ts`.
