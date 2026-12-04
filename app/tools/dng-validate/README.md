# DNG reader validation against independent implementations

Hand-run scripts (not in CI). Python deps: `pip install rawpy tifffile imagecodecs numpy colour-science`.

- `dump.ts` + `compare.py`: our synthetic test DNGs (`tests/helpers/dngWriter.ts`) decoded by us, LibRaw (rawpy) and tifffile+imagecodecs; samples, black/white/WB path, DNG colour step (numpy + colour-science) and LibRaw colour compared.
  `npx tsx tools/dng-validate/dump.ts DIR && python3 tools/dng-validate/compare.py DIR`
- `encoder_check.py` + `decode.ts`: DNGs written by imagecodecs (libjpeg-turbo lossless) in a Python container, known pixels, decoded by us.
  `python3 encoder_check.py gen DIR; npx tsx tools/dng-validate/decode.ts DIR; python3 encoder_check.py check DIR`
- `decode_one.ts` + `real_compare.py`: a real DNG (for example from raw.pixls.us, CC0) with our reader (time, peak RSS) against LibRaw.
- `make_fixture.py`: builds `tests/fixtures/dng/iphone12pro-crop.dng` from the real file.

Known, expected differences from LibRaw: LibRaw scales a LinearRaw file to the data maximum unless `adjust_maximum_thr=0`; per-channel black levels of LinearRaw are not honoured by LibRaw; strips with lossless JPEG and a restart interval that is not a multiple of the row width fail in LibRaw/libjpeg-turbo.
