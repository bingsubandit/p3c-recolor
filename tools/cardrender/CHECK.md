# Rendered photos: print split and check criterion

Written Dec 27, before any rendered photo of the new renderer and before any check photo is opened again. A change after
that point is named here with its date and reason, and the check it touches is then not a test.

## Split by print

| use    | print                  | photos                                        |
| ------ | ---------------------- | --------------------------------------------- |
| fit    | lateral-bleed coupon A | APC_0001, 0002, 0004, 0005, 0006              |
| fit    | Print V                | APC_0035 to 0037, 0039, 0043 to 0046          |
| fit    | T1                     | APC_0047 to 0052                              |
| fit    | depth ladder           | APC_0053 to 0055                              |
| fit    | Dec 13 card            | APC_0056, 0057, 0059, 0060 (0058: blur only)  |
| check  | plate v3 A', set D     | APC_0010 to 0012, 0014 to 0017                |
| check  | flat tops (stage 3B)   | APC_0066 to 0074                              |
| closed | plate v3 A', set N     | APC_0018 to 0034                              |
| closed | Dec 13 card, cloth     | APC_0061 to 0065                              |
| closed | Bambu PLA Palette      | the sealed set and every `sealed-*.json` file |

Fit prints give roughness, line cross-section, printing irregularities, lens blur and fringe. Both check prints were
read and scored for colour earlier (ledger), and were seen as 360 px thumbnails on Dec 27; no surface or camera value
was taken from them.

## Before the check photos are opened

The renderer, its surface and camera values (with their uncertainties) and the way the light of a photo is estimated are
committed. The light of a check photo is fitted only to bare paper and, for the plate, the bare base: never to a compared
window. The nine flat-top photos share one light (the print was turned, the light was not). Each check photo is rendered
once and reported as it comes out; after that the print is no longer held out.

## Criterion

Windows are those of the ledger (`project/test-prints/plate-v3-A/windows.json`, and the tiles, white strips and black
lines of the flat tops). Levels are linear luminance from the app's RAW decode, rendered and real alike.

| #   | quantity                                                                                                  | pass                                                                |
| --- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| C1  | black window over white window of the same face and piece (surface shine), every pair                     | median of \|rendered / real - 1\| at most 0.30                      |
| C2  | flat tops: black line over white strip against the print's rotation, nine photos                          | correlation at least 0.8, and peak-to-trough within a factor 1.5    |
| C3  | 10 to 90 % width of black/white edges, px of the full picture                                             | median of \|rendered - real\| at most 0.3 px                        |
| C4  | standard deviation in black and in white windows after removing a fitted plane                            | median of rendered / real within 0.85 to 1.15, black and white each |
| C5  | plate walls: amplitude of the layer lines (4 to 6 cycles/mm) in the row profile of black and dark windows | median of rendered / real within a factor 1.5                       |

"No signal" instead of pass or fail: C2 if the real peak-to-trough is under 10 % of the mean; C5 if the real band holds
less than twice the power of the neighbouring bands. The whole check passes only if no line fails. Colours of mixes are
not compared: that would test the light model, not the photo.

## Noise

Render noise may stand for a share of the sensor noise only after its distribution is shown to match (tails, outliers,
neighbour correlation, dark patches), not only its variance. Until then a render is taken deep enough that its noise is
small against the sensor's, or is shown without added noise and labelled so. No denoiser.
