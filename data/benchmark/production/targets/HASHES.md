# Frozen benchmark targets and masks

Pinned by `app/src/lib/benchmark/frozen.test.ts` (the committed bytes must hash to these lines) and recorded in every
run manifest. A frozen file is never edited: a changed detector, decoder, measure version or combination rule is a new
version (`targets-v2`, `mask-v2`) with its own line here. Hash format: `sha256sum` (hash, two spaces, path).

## card-2026-12-13, version 1 (Dec 15 2026, stage 1 step 4)

| Hash line below | What                                                                                                         |
| --------------- | ------------------------------------------------------------------------------------------------------------ |
| targets-v1      | per-photo and combined reference-relative readings of every card cell, all four accepted photos              |
| mask-v1         | every card cell: `calibrated: fit`, `estimate: development` (from pieces.json), valid where a reading exists |

```
751f34cbf75a97c10a73a4487e34f2b94b2fb1120475d96fef739122bdd909be  data/benchmark/production/targets/dec13/targets-v1.json
ce6a99e618118e1baa53701f3d3605f667828c82971f926a486ded5c406f395a  data/benchmark/production/targets/dec13/mask-v1.json
```

Inputs (all in the header of targets-v1.json too):

- photos (stored sha256): APC_0056.dng 4dfb2def109be51cfd331600fe4d5e512770562ca9a7f0a0431f0e6c72327c33; APC_0057.dng d15b92e9a6390a896c5da75b159290bc3af5c994a9d984f7d11ae829e6fcce3a; APC_0059.dng 5515de2b41a3f94541d7657e633cb6953f60b56b5ab7dbc1fa53dd6b82ff9417; APC_0060.dng 98f0ceac60d97d7bc1cd917ced999a43e5303edbe8eb7190eb47f9942841d1b9
- photos in the targets: APC_0056.dng, APC_0057.dng, APC_0059.dng, APC_0060.dng (APC_0058, oblique, is refused at intake and not used)
- design sha256 b24ae41f5e3e3e8c1190e2c14b9e5cfb2bb4ee9ad7ac2c19769ebfed4bcbcdac; layout sha256 4c998aa216ca37a3282a9c6d612f7534576b5c5c1efa3d814c7c2bff52622754
- detector back-lit-dll-2026-12-15-gn-converged; decoder dng-orient-maxpx2400; measure card-rel-v1; combine rule registered-2026-12-13-on-rel
- generated at commit 63ed8f9 by `app/benchmark/freeze.bench.ts`; piece card-2026-12-13
- note: four-photo combination is a new version, not a reproduction of the registered Dec 13 three-photo combined
  figure (stage 1 plan, section 3 item 8)

## card-2026-12-13, version 2 (Dec 15 2026, between-photo variance term)

Rule change, decided on synthetic validity (false-alarm rate, power, coverage on synthetic photos with known se, tau and
photo offsets: `app/src/lib/benchmark/targetsV2.test.ts`), NOT on scores. The card is opened development data.
v1 flagged every region "disagree" (Cochran Q on luma with weights 1/se^2, no between-photo term). v2 tests each channel
with weights 1/(se^2 + tau^2), tau pooled per channel, leave-one-region-out, against F(K-1, nu), Bonferroni over the
three channels. The target values (rel, spread, perPhoto) are v1's bit for bit; combined.se and status differ.

| Hash line below | What                                                                                                                   |
| --------------- | ---------------------------------------------------------------------------------------------------------------------- |
| targets-v2      | targets-v1 values; combined.se with the between-photo term; status from the F test; tau, nu, Q, photo effects          |
| mask-v2         | same rule as mask-v1 (every card cell calibrated: fit, estimate: development); the "photos disagree" reasons follow v2 |

```
c540bba67fc298fb8cd6fd864775b311fc3a818639d2ac81f39bfa92b4196272  data/benchmark/production/targets/dec13/targets-v2.json
5d31ac82a6b36f4405a8a6aea8a1ac858bc4aed2877e0e9a5818ed7cd9908a86  data/benchmark/production/targets/dec13/mask-v2.json
```

- pooled tau per channel (rel units) 0.01181501985626707, 0.010341778222469821, 0.011195273851345037; nu 24.033571543939015; 16 cells with two or more photos
- regions flagged disagree under v2: 6 of 16 (v1: 16)
- combine rule registered-2026-12-13-on-rel+between-photo-v2; generated at commit 27460ab by `app/benchmark/freeze.bench.ts` (FREEZE=v2)
- mask-v2 differs from mask-v1 only in the reasons of regions whose status changed

## Assignment targets, version 1 (stage 1 step 10, Dec 16 2026)

The fixed target list of the gamut and assignment score (`app/src/lib/benchmark/assign.ts`). Committed before any
assignment run. Rule: every sRGB colour with each channel in {0, 64, 128, 192, 255} (125 colours); no data, no seed,
no choice made after a score. It is a coverage list, not a sample of real models; the bundled painted cube is run
separately by `exportRun.ts`.

```
dc5f8ea27927cdbc6c699c961364cdbffd6bdd0f12a62e41acafe2888b7bfe9e  data/benchmark/production/assign/targets-v1.json
```
