# RAW (DNG) calibration photos

The photo step accepts `.dng` besides normal photos. RAW is linear light, so the camera tone curve (gamma) drops out of the fit (design report, section 3.4). Code: `app/src/lib/calibration/raw/` (`dng.ts`, `losslessJpeg.ts`, `tiff.ts`).

## Supported

- TIFF/DNG, little and big endian, IFDs and SubIFDs (the full-size raw image is picked behind a JPEG preview), tiles and strips.
- Compression: none (8 or 16 bit) and lossless JPEG (ITU T.81 SOF3, predictors 1 to 7, restart intervals; Bayer with 1 JPEG component per sample, or 2 or 4 samples across the row, as LibRaw and tifffile read them).
- Orientation (TIFF tag 274, values 1-8): `decodeDng` returns it (`orientation`) with the pixels as the sensor wrote them; `readDngFile` (the PhotoMarker path) rotates/flips the float image and the 8-bit display copy upright (`raw/orient.ts`, pixels moved, never resampled). LibRaw reports flip 6 on the iPhone 12 Pro ProRAW and 3 on the Pixel 7 Pro sample. Patch medians are unaffected; nub clicks are made on, and stored in, the upright image (`orientedPos` maps a sensor pixel to its upright position), so no mapping back is needed.
- LinearRaw (3 samples per pixel; Apple ProRAW, linear DNGs): used as is.
- Bayer CFA (2x2 pattern, any of RGGB/GRBG/...): reduced by 2x2 binning (R, mean of both G, B), no demosaic. The calibration reads patch medians over many pixels, so half resolution loses nothing that matters.
- Decoding downsamples tile by tile (box average) to at most 2400 px on the long side, so a 48 MP file never exists as full-size floats (iOS Safari memory).

## Tags used

BlackLevel (with BlackLevelRepeatDim), WhiteLevel, LinearizationTable (Apple ProRAW: 12-bit codes to linear 16 bit, applied before black/white), AsShotNeutral or AsShotWhiteXY (white balance), ColorMatrix1/2 (interpolated by the as-shot colour temperature), CameraCalibration1/2, AnalogBalance, CalibrationIlluminant1/2, CFAPattern, CFARepeatPatternDim. Camera RGB goes through the matrix to XYZ, is Bradford-adapted from the as-shot white to D65, then to linear sRGB. Without a ColorMatrix only the white balance applies. `decodeDng` returns the list of tags actually used.

## Deliberately ignored

BaselineExposure(Offset), tone curves, ProfileGainTableMap (Smart-HDR gain), ForwardMatrix, hue/sat maps, DefaultCrop and ActiveArea (whole sensor image kept), opcode lists. These shape the look of the picture, not the light the sensor measured; the calibration normalises by the black and white reference nubs. The result lists which of them were present. Note the AsShotNeutral white balance is applied; the K/W normalisation removes any remaining cast.

## Unsupported (clear error, never garbage)

JPEG XL (iPhone 16 Pro and later, if chosen), lossy DNG, deflate or float DNG, planar layout, CFA with more than 2x2 or extra colours, the 4-component "2x2 quad" JPEG layout (typed `unsupported-format`; no real file uses it, LibRaw and tifffile read it differently), 12-bit packed uncompressed, subsampled JPEG components. The user sees: "This DNG uses an unsupported compression; shoot ProRAW as JPEG Lossless (Most Compatible), or use a normal photo." (`DngError`, codes `unsupported-compression`, `unsupported-format`, `corrupt`, `not-dng`).

## What to shoot

ProRAW, 12 MP (not 48 MP), compression JPEG Lossless (Most Compatible). Live Photo off, white paper in frame as for normal photos. iOS may transcode a DNG to another format on upload from Photos; if the page does not see a `.dng`, use "Save to Files" first and pick it from Files. This is unverified.

## Status

Validated against independent implementations (`app/tools/dng-validate/`, run by hand, needs Python with rawpy, tifffile, imagecodecs, numpy, colour-science):

- Decoder: our own synthetic DNGs read with LibRaw (rawpy) and tifffile+imagecodecs; samples identical, colour step within 3e-4 of a numpy implementation of the DNG spec.
- Encoder: DNGs written by libjpeg-turbo lossless (imagecodecs) with a separate Python TIFF container, known random pixels, 20 layouts (LinearRaw and Bayer, 1/2/4 JPEG components, predictors 1 to 7, 8/12/14/16 bit, tiles and strips, both byte orders): exact to float32 rounding.
- Real files (raw.pixls.us, CC0): 11 phone DNGs (iPhone 8, SE, XS, 12 Pro ProRAW; Pixel 3a, 4a, 6 Pro, 7 Pro, 8 Pro 50 MP; Galaxy S22 and S23 Ultra) decode; against LibRaw (best 3x3 fit, which removes matrix choices) the median difference is 0.0000 and the max at most 0.07 (colour-matrix edge pixels). Real ProRAW needed the LinearizationTable (12-bit codes, otherwise about 40x too dark); a Pixel 8 Pro file has AsShotWhiteXY instead of AsShotNeutral; both were bugs found this way and are fixed. Summary: 11 real CC0 files, three bugs found and fixed (LinearizationTable ignored, AsShotWhiteXY ignored, calibration illuminants read from IFD0 only).
- Real Bayer DNGs use 2 JPEG components across the row (iPhone, Pixel); phone LinearRaw (ProRAW, Samsung) uses 3 components. Not seen in real files: 4-component Bayer, restart intervals. A restart interval that is not a multiple of the row width is valid T.81 and decodes here, but libjpeg-turbo and LibRaw reject it. The 4-component "2x2 quad" layout the test writer once had was dropped: it was invented with the writer, and a file using it now gives `unsupported-format`.
- Speed (Node, includes ~130 MB runtime): 12 MP 1.5 to 1.9 s, peak RSS 210 to 300 MB; 50 MP Pixel 8 Pro 3.3 s, peak RSS 279 MB.
- Regression fixture: `app/tests/fixtures/dng/iphone12pro-crop.dng` (48x32 crop, 12 KB, Apple iPhone 12 Pro IMG_1361.DNG from raw.pixls.us, CC0), test `raw/dng.real.test.ts`.

Not yet: iPhone 16 Pro style JPEG XL DNG (no public sample found), a device test with Maia's photo. The v3 sampler (`calibration/v3/sample.ts`) reads `ImageLike.dataF32` (linear sRGB floats, unclamped) when the image is `linear`; clip, crush and the p30 ordering use the sRGB-encoded copy of the floats so they match the 8-bit path (tests in `v3/sample.test.ts`). 8-bit images keep the old path and the `raw` flag of the photo.
