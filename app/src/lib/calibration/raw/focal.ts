// The lens as a photo's EXIF gives it: FocalLengthIn35mmFilm, from a TIFF structure. A DNG is one; a JPEG or HEIC
// holds one behind the marker "Exif\0\0". Nothing else of the metadata is read.

const EXIF_IFD = 0x8769;
const FOCAL_35MM = 0xa405;

/** The tag's value (mm) in the TIFF structure starting at `base`; undefined when it is not there. */
function inTiff(view: DataView, base: number): number | undefined {
  const order = view.getUint16(base);
  if (order !== 0x4949 && order !== 0x4d4d) return undefined;
  const little = order === 0x4949;
  if (view.getUint16(base + 2, little) !== 42) return undefined;
  /** offset of the entry `tag` of the directory at `at` */
  const entry = (at: number, tag: number) => {
    const n = view.getUint16(at, little);
    for (let i = 0; i < n; i++) {
      const e = at + 2 + i * 12;
      if (view.getUint16(e, little) === tag) return e;
    }
    return undefined;
  };
  const ifd0 = base + view.getUint32(base + 4, little);
  const pointer = entry(ifd0, EXIF_IFD);
  const found =
    pointer === undefined
      ? entry(ifd0, FOCAL_35MM)
      : entry(base + view.getUint32(pointer + 8, little), FOCAL_35MM);
  if (found === undefined) return undefined;
  // SHORT (3) per the EXIF standard; 0 means unknown
  const value =
    view.getUint16(found + 2, little) === 3
      ? view.getUint16(found + 8, little)
      : view.getUint32(found + 8, little);
  return value > 0 ? value : undefined;
}

/** FocalLengthIn35mmFilm of a photo file (DNG, JPEG, HEIC), mm; undefined when the file does not say. */
export function focal35(buf: ArrayBuffer): number | undefined {
  const bytes = new Uint8Array(buf);
  const view = new DataView(buf);
  const at = (base: number) => {
    // a damaged directory points outside the file: the photo then has no lens to tell
    try {
      return inTiff(view, base);
    } catch (e) {
      if (e instanceof RangeError) return undefined;
      throw e;
    }
  };
  if (bytes.length < 8) return undefined;
  const direct = at(0);
  if (direct !== undefined) return direct;
  // "Exif" 00 00
  const marker = [0x45, 0x78, 0x69, 0x66, 0, 0];
  for (let i = bytes.indexOf(marker[0]); i >= 0; i = bytes.indexOf(0x45, i + 1))
    if (marker.every((b, k) => bytes[i + k] === b)) {
      const value = i + 14 <= bytes.length ? at(i + 6) : undefined;
      if (value !== undefined) return value;
    }
  return undefined;
}
