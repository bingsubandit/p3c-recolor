import { describe, expect, it } from 'vitest';
import { focal35 } from './focal';

/** A little-endian TIFF: IFD0 points to an Exif directory that holds FocalLengthIn35mmFilm (SHORT). */
function tiff(mm: number): number[] {
  const u16 = (v: number) => [v & 255, v >> 8];
  const u32 = (v: number) => [...u16(v & 65535), ...u16(v >>> 16)];
  const entry = (tag: number, type: number, value: number) => [
    ...u16(tag),
    ...u16(type),
    ...u32(1),
    ...u32(value),
  ];
  const ifd = (e: number[]) => [...u16(1), ...e, ...u32(0)];
  return [
    ...[0x49, 0x49],
    ...u16(42),
    ...u32(8),
    ...ifd(entry(0x8769, 4, 26)),
    ...ifd(entry(0xa405, 3, mm)),
  ];
}
const buffer = (bytes: number[]) => new Uint8Array(bytes).buffer;
const text = (s: string) => [...s].map((c) => c.charCodeAt(0));

describe('the 35 mm focal length of a photo', () => {
  it('is read from a TIFF (DNG)', () => {
    expect(focal35(buffer(tiff(26)))).toBe(26);
  });

  it('is read from behind the Exif marker (JPEG, HEIC)', () => {
    const jpeg = [0xff, 0xd8, 0xff, 0xe1, 0, 60, ...text('Exif\0\0')];
    expect(focal35(buffer([...jpeg, ...tiff(48)]))).toBe(48);
  });

  it('is unknown without the tag, with the value 0 and in a damaged file', () => {
    expect(focal35(buffer(text('not a photo at all')))).toBeUndefined();
    expect(focal35(buffer(tiff(0)))).toBeUndefined();
    expect(focal35(buffer(tiff(26).slice(0, 20)))).toBeUndefined();
    expect(focal35(buffer([]))).toBeUndefined();
  });
});
