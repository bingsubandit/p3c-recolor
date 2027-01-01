# RAW (DNG) calibration photos

The photo step accepts `.dng` besides normal photos. RAW is linear light, so the camera tone curve (gamma) drops out of the fit (design report, section 3.4). Code: `app/src/lib/calibration/raw/` (`dng.ts`, `losslessJpeg.ts`, `tiff.ts`).

## Supported

- TIFF/DNG, little and big endian, IFDs and SubIFDs (the full-size raw image is picked behind a JPEG preview), tiles and strips.
- Compression: none (8 or 16 bit) and lossless JPEG (ITU T.81 SOF3, predictors 1 to 7, restart intervals; Bayer with 1 JPEG component per sample, or 2 or 4 samples across the row, as LibRaw and tifffile read them).
- Orientation (TIFF tag 274, values 1-8): `decodeDng` returns it (`orientation`) with the pixels as the sensor wrote them; `readDngFile` (the PhotoMarker path) rotates/flips the float image and the 8-bit display copy upright (`raw/orient.ts`, pixels moved, never resampled). Patch medians are unaffected; nub clicks are made on, and stored in, the upright image (`orientedPos` maps a sensor pixel to its upright position), so no mapping back is needed.
- LinearRaw (3 samples per pixel; Apple ProRAW, linear DNGs): used as is.
- Bayer CFA (2x2 pattern, any of RGGB/GRBG/...): reduced by 2x2 binning (R, mean of both G, B), no demosaic. The calibration reads patch medians over many pixels, so half resolution loses nothing that matters.
- Decoding downsamples tile by tile (box average) to at most 2400 px on the long side, so a 48 MP file never exists as full-size floats (iOS Safari memory).

## Tags used

BlackLevel (with BlackLevelRepeatDim), WhiteLevel, LinearizationTable (Apple ProRAW: 12-bit codes to linear 16 bit, applied before black/white), AsShotNeutral or AsShotWhiteXY (white balance), ColorMatrix1/2 (interpolated by the as-shot colour temperature), CameraCalibration1/2, AnalogBalance, CalibrationIlluminant1/2, CFAPattern, CFARepeatPatternDim, ActiveArea, DefaultCropOrigin and DefaultCropSize, OpcodeList1 to 3 (FixVignetteRadial, GainMap). Camera RGB goes through the matrix to XYZ, is Bradford-adapted from the as-shot white to D65, then to linear sRGB. Without a ColorMatrix only the white balance applies. `decodeDng` returns the list of tags actually used.

## Geometry and lens correction (applied; this is measurement, not look)

ActiveArea and DefaultCrop: the image is cropped to the ActiveArea, then to the DefaultCrop (its origin is relative to the ActiveArea), so the principal point is the image centre and the zero padding some phones write at the sensor edge is gone. `DngResult.crop` is the cropped rectangle in raw px. Clicks made on an image decoded without the crop stay valid when the crop starts at the origin (0,0).

Opcode lists (DNG 1.6, chapter 7): OpcodeList1, 2 and 3 are read. FixVignetteRadial (3) and GainMap (9) are applied per sample; list 1 is in full-raw coordinates, lists 2 and 3 relative to the ActiveArea origin and normalised to the ActiveArea size. FixVignetteRadial: `g = 1 + k0 r^2 + ... + k4 r^10`, r = distance from the centre (centre given as a fraction of the area) over the distance from the centre to the farthest corner. GainMap: bilinear map, clamped outside, over an area with row and column pitch (one Bayer site). Any other opcode whose flags bit 0 is clear (required) is NOT applied and `warnings` carries a message that the photo page shows as an alert; an optional unknown opcode is skipped silently.

Why this must not be skipped: phone DNGs (Lightroom iOS, iPhone 16) carry the lens vignetting ONLY as a required FixVignetteRadial in OpcodeList3, a falloff of up to 4x towards the corners. It undoes a property of the lens, which the K/W normalisation cannot remove because it varies across the frame.

## Deliberately ignored

BaselineExposure(Offset), tone curves, ProfileGainTableMap (Smart-HDR gain), ForwardMatrix, hue/sat maps. These shape the look of the picture, not the light the sensor measured; the calibration normalises by the black and white reference nubs. The result lists which of them were present. Note the AsShotNeutral white balance is applied; the K/W normalisation removes any remaining cast.

## Unsupported (clear error, never garbage)

JPEG XL (iPhone 16 Pro and later, if chosen), lossy DNG, deflate or float DNG, planar layout, CFA with more than 2x2 or extra colours, the 4-component "2x2 quad" JPEG layout (typed `unsupported-format`; no real file uses it, LibRaw and tifffile read it differently), 12-bit packed uncompressed, subsampled JPEG components. The user sees: "This DNG uses an unsupported compression; shoot ProRAW as JPEG Lossless (Most Compatible), or use a normal photo." (`DngError`, codes `unsupported-compression`, `unsupported-format`, `corrupt`, `not-dng`).

## What to shoot

ProRAW, 12 MP (not 48 MP), compression JPEG Lossless (Most Compatible). Live Photo off, white paper in frame as for normal photos. iOS may transcode a DNG to another format on upload from Photos; if the page does not see a `.dng`, use "Save to Files" first and pick it from Files. This is unverified.

## Status

Validated against independent implementations (`app/tools/dng-validate/`, run by hand, needs Python with rawpy, tifffile, imagecodecs, numpy, colour-science):

- Decoder: our own synthetic DNGs read with LibRaw (rawpy) and tifffile+imagecodecs; samples identical, colour step within 3e-4 of a numpy implementation of the DNG spec.
- Encoder: DNGs written by libjpeg-turbo lossless (imagecodecs) with a separate Python TIFF container: exact to float32 rounding.
- Real files (raw.pixls.us, CC0; iPhone, Pixel and Galaxy phones): all decode, median difference to LibRaw 0 after a best 3x3 fit. Real files need the LinearizationTable (ProRAW is about 40x too dark without it), may carry AsShotWhiteXY instead of AsShotNeutral, and may put the calibration illuminants outside IFD0.
- Real Bayer DNGs use 2 JPEG components across the row (iPhone, Pixel); phone LinearRaw (ProRAW, Samsung) uses 3 components. Not seen in real files: 4-component Bayer, restart intervals. A restart interval that is not a multiple of the row width is valid T.81 and decodes here, but libjpeg-turbo and LibRaw reject it. The 4-component "2x2 quad" layout gives `unsupported-format`.
- Regression fixture: `app/tests/fixtures/dng/iphone12pro-crop.dng` (crop of an Apple iPhone 12 Pro DNG from raw.pixls.us, CC0), test `raw/dng.real.test.ts`.

Not yet: iPhone 16 Pro style JPEG XL DNG (no public sample found), a device test with Maia's photo. The v3 sampler (`calibration/v3/sample.ts`) reads `ImageLike.dataF32` (linear sRGB floats, unclamped) when the image is `linear`; clip, crush and the p30 ordering use the sRGB-encoded copy of the floats so they match the 8-bit path (tests in `v3/sample.test.ts`). 8-bit images keep the old path and the `raw` flag of the photo.
