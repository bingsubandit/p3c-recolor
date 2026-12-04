# RAW (DNG) calibration photos

The photo step accepts `.dng` besides normal photos. RAW is linear light, so the camera tone curve (gamma) drops out of the fit (design report, section 3.4). Code: `app/src/lib/calibration/raw/` (`dng.ts`, `losslessJpeg.ts`, `tiff.ts`).

## Supported

- TIFF/DNG, little and big endian, IFDs and SubIFDs (the full-size raw image is picked behind a JPEG preview), tiles and strips.
- Compression: none (8 or 16 bit) and lossless JPEG (ITU T.81 SOF3, predictors 1 to 7, restart intervals, 1, 2 or 4 JPEG components for Bayer).
- LinearRaw (3 samples per pixel; Apple ProRAW, linear DNGs): used as is.
- Bayer CFA (2x2 pattern, any of RGGB/GRBG/...): reduced by 2x2 binning (R, mean of both G, B), no demosaic. The calibration reads patch medians over many pixels, so half resolution loses nothing that matters.
- Decoding downsamples tile by tile (box average) to at most 2400 px on the long side, so a 48 MP file never exists as full-size floats (iOS Safari memory).

## Tags used

BlackLevel (with BlackLevelRepeatDim), WhiteLevel, AsShotNeutral (white balance), ColorMatrix1/2 (interpolated by the as-shot colour temperature), CameraCalibration1/2, AnalogBalance, CalibrationIlluminant1/2, CFAPattern, CFARepeatPatternDim. Camera RGB goes through the matrix to XYZ, is Bradford-adapted from the as-shot white to D65, then to linear sRGB. Without a ColorMatrix only the white balance applies. `decodeDng` returns the list of tags actually used.

## Deliberately ignored

BaselineExposure(Offset), tone curves, ProfileGainTableMap (Smart-HDR gain), LinearizationTable, ForwardMatrix, hue/sat maps, DefaultCrop and ActiveArea (whole sensor image kept), opcode lists. These shape the look of the picture, not the light the sensor measured; the calibration normalises by the black and white reference nubs. The result lists which of them were present. Note the AsShotNeutral white balance is applied; the K/W normalisation removes any remaining cast.

## Unsupported (clear error, never garbage)

JPEG XL (iPhone 16 Pro and later, if chosen), lossy DNG, deflate or float DNG, planar layout, CFA with more than 2x2 or extra colours, 12-bit packed uncompressed, subsampled JPEG components. The user sees: "This DNG uses an unsupported compression; shoot ProRAW as JPEG Lossless (Most Compatible), or use a normal photo." (`DngError`, codes `unsupported-compression`, `unsupported-format`, `corrupt`, `not-dng`).

## What to shoot

ProRAW, 12 MP (not 48 MP), compression JPEG Lossless (Most Compatible). Live Photo off, white paper in frame as for normal photos. iOS may transcode a DNG to another format on upload from Photos; if the page does not see a `.dng`, use "Save to Files" first and pick it from Files. This is unverified.

## Status

Tested only on synthetic DNGs written by `app/tests/helpers/dngWriter.ts` (own lossless-JPEG encoder), so encoder and decoder share an author. No real ProRAW or phone DNG has been decoded yet; a device test with Maia's photo is the next step. Open: the v3 sampler (`calibration/v3/sample.ts`) still reads 8-bit data and has its own `raw` flag; it does not use the float path yet.
