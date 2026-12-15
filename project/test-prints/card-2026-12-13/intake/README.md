# Card photo intake, Dec 15 2026

Maia sent five RAW photos of the printed card: APC_0056 to APC_0060 (iPhone 16, DNG).

- **Stored:** in `data/photos/` (LFS), with GPS, ImageUniqueID, MakerNotes and the photoshop XMP removed.
- **Hashes of the originals as received** (sha256):
  - APC_0056 `ce889f26…0954`
  - APC_0057 `3bbcc8bf…5962`
  - APC_0058 `892abf5a…2e5c`
  - APC_0059 `647f96c1…ed53`
  - APC_0060 `62baf17f…c038`
- **Slot mapping**, confirmed by Maia on Dec 15:
  - default set;
  - slot 4 is Overture opaque black.
- **Layout check**, by eye on the photos' embedded previews: the cell order and the K/W strip pattern match `../layout.json`. Whether this is the exact file that was printed is still to be confirmed from the Bambu project.

## Result through the shipped pipeline: no photo is readable

Script: `app/sims/card_intake.sim.ts`. It uses the app's decoder, the detection job, and `measureCard` with the detector's covariance. Output: `intake.json`.

- The detector refuses all five photos with "the strips change along their length". APC_0058 also has only 81 % of its strip edges found: it is oblique and soft.
- **The refusal is a false alarm.** In APC_0056, every white strip reads 9-12 % darker at one end than at its middle, and every black strip 3 % darker.
  - The pattern is consistent across all eight strips, which is smooth illumination shading, not a misplaced card end.
  - The check (`cardDetect.ts` `stripsUniform`) allows a drift of 0.26 x 20/130, about 4 % of white. That figure was the horizontal lighting gradient measured along a long row; it is not a bound on vertical shading.

## Diagnostic only, not an acceptance run

`diagnostic-uniform-check-bypassed.json` was produced with that one check switched off locally (not committed).

- **Detection:** APC_0056, 0057, 0059 and 0060 register with confidence 0.61-0.69. G3 passes everywhere (largest corner sd 1.1-1.3 px against windows of about 38 px). APC_0058 is still refused.
- **Readable cells:** most cells are still refused, by "white band is unevenly lit (5-8 % top vs bottom): shadow edge?". The same vertical gradient again trips a fixed 5 % test.
  - APC_0056: 8 of 16 readable.
  - APC_0059: 6.
  - APC_0060: 10.
- **APC_0057** reports method `black` with no strip windows. This is unexplained and must be understood before that photo is used.
- **Sealed:** no colour reading has been opened. The colours from the bypassed run were not kept; the colours of an accepted run stay sealed until the clean estimate arm is saved (`../predictions/README.md`).

## Next

1. Replace the two fixed-percentage lighting tests with a test for what they are meant to catch: a misplaced end, or a shadow edge.
   - A smooth illumination field common to all strips is a model to fit, not a refusal.
   - Base the test on an established method, with every threshold derived, and add synthetic tests: a smooth gradient passes, a shadow edge or a misplaced end fails.
2. Then re-run this intake, unchanged, on the same five photos.
