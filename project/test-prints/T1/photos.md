# T1 photos and how they are used (Dec 12 2026)

T1 is now used only as a fresh check of the frozen shipped v1 model (`project/release-plan-v1.md`, R7). The primary
photo is APC_0048 (taken straight from above, portrait; chosen by geometry before any colour was read). The dev page
has one task for it, `t1-APC_0048-dng`, rendered from the DNG (`app/public/dev/photos/APC_0048.jpg`, 1512 x 2016, the
decoder grid of `readDngFile`, no resampling). The six earlier JPEG tasks were replaced by six DNG tasks, `t1-APC_0048-dng` first (primary) and `t1-APC_0047-dng`, `-0049`, `-0050`, `-0051`, `-0052-dng` after it (rendered images committed like the other dev photos; only APC_0048.dng is committed). Scoring (`app/sims/t1_score.sim.ts`
with CLICKS and IMAGE=`data/photos/APC_0048.dng`) needs Maia's clicks and no model change.

SHA-256 of the six DNGs as uploaded (original files, GPS and metadata included; only APC_0048 is kept, stripped, in the repo):

| Photo        | sha256 of the upload                                             | In the repo                                  |
| ------------ | ---------------------------------------------------------------- | -------------------------------------------- |
| APC_0047.dng | ccec4a91c1431c1319c6bcf092d2ec958caa43d3f45dda1c803a9ae5907b7c37 | no                                           |
| APC_0048.dng | cbf99c6f70557a0b20199862c1643e7c033fdb11f483ea29e74a09c669be4cd6 | `data/photos/APC_0048.dng` (stripped, below) |
| APC_0049.dng | 0831872919bf7e2e800efb08b8b36004bf4ebbee3b0a514c89ceb0b833a30ade | no                                           |
| APC_0050.dng | 837204ad273d075f4230588edea011920b13b81bf5d8e7296a1e0315b69f357f | no                                           |
| APC_0051.dng | f7876c4a51df08379f5023facea6b88f67d04b30b8eb575624fb19ac8f301c77 | no                                           |
| APC_0052.dng | 3fd3196a5f6175ef5f10e90d9d556f20541c103d75d9af673e47017c3b7f11c9 | no                                           |

`data/photos/APC_0048.dng` is the upload with the GPS tags (`exiftool -gps:all= -XMP-exif:GPS*=`) and `ImageUniqueID`
removed; its sha256 is 367f3139cc06345539a7db7d8f85f18627ab69eb3bcae663e5399edf48bc198a (the `sourceSha256` of the dev
task and the hash the exported clicks carry). The rendered JPEG is byte-identical whether it is decoded from the upload
or from the stripped file. The five other DNGs were kept only in a scratch folder and deleted.

## Robustness check across the six photos (no scoring code yet)

The six photos show the same print under different lighting and angles, so once all six have clicks (corner fit, windows,
shadow flags) they give a model-free check of the per-unit K/W normalisation: for every unit, take its colour normalised by
the K and W reference pads of that photo and compute the spread of that normalised colour across the photos, as the largest
pairwise dE00 (and the mean distance to the per-unit mean), with the units that the existing shadow rule excludes
(`shadowed` in the clicks) left out in the photos where they are shadowed. A small spread means the normalisation removes the
lighting; a large one for some units points at the normalisation (or at unit height and gloss), independent of the model and
of the predictions. APC_0048 stays the only photo that is scored against the predictions; the other five enter only this check.
