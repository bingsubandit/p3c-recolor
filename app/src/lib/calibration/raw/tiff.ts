// Minimal TIFF container reader (classic TIFF, both byte orders): IFDs, SubIFDs and tag values.
import { DngError } from './errors';

export interface Entry {
  tag: number;
  type: number;
  count: number;
  /** byte offset of the value data */
  at: number;
}
export interface Ifd {
  entries: Map<number, Entry>;
}

const TYPE_SIZE: Record<number, number> = {
  1: 1,
  2: 1,
  3: 2,
  4: 4,
  5: 8,
  6: 1,
  7: 1,
  8: 2,
  9: 4,
  10: 8,
  11: 4,
  12: 8,
  13: 4,
};

export class Tiff {
  readonly view: DataView;
  readonly little: boolean;
  readonly bytes: Uint8Array;
  readonly ifds: Ifd[] = [];

  constructor(buf: ArrayBuffer) {
    this.bytes = new Uint8Array(buf);
    this.view = new DataView(buf);
    if (buf.byteLength < 16) throw new DngError('not-dng', 'file too short');
    const b0 = this.bytes[0];
    const b1 = this.bytes[1];
    if (b0 === 0x49 && b1 === 0x49) this.little = true;
    else if (b0 === 0x4d && b1 === 0x4d) this.little = false;
    else throw new DngError('not-dng', 'no TIFF byte-order mark');
    const magic = this.view.getUint16(2, this.little);
    if (magic !== 42) throw new DngError('not-dng', `TIFF magic ${magic}`);
    // IFD0 and its chain; SubIFDs are followed from tag 330
    const seen = new Set<number>();
    const walk = (off: number) => {
      while (off && !seen.has(off)) {
        seen.add(off);
        const ifd = this.readIfd(off);
        this.ifds.push(ifd);
        for (const sub of this.numbers(ifd, 330)) walk(sub);
        off = this.u32(off + 2 + ifd.entries.size * 12);
      }
    };
    walk(this.view.getUint32(4, this.little));
    if (!this.ifds.length) throw new DngError('corrupt', 'no IFD');
  }

  private u32(o: number): number {
    if (o + 4 > this.bytes.length) return 0;
    return this.view.getUint32(o, this.little);
  }

  private readIfd(off: number): Ifd {
    if (off + 2 > this.bytes.length)
      throw new DngError('corrupt', 'IFD offset');
    const n = this.view.getUint16(off, this.little);
    if (off + 2 + n * 12 > this.bytes.length)
      throw new DngError('corrupt', 'IFD truncated');
    const entries = new Map<number, Entry>();
    for (let i = 0; i < n; i++) {
      const o = off + 2 + i * 12;
      const type = this.view.getUint16(o + 2, this.little);
      const count = this.view.getUint32(o + 4, this.little);
      const size = (TYPE_SIZE[type] ?? 1) * count;
      const at = size <= 4 ? o + 8 : this.view.getUint32(o + 8, this.little);
      if (at + size > this.bytes.length)
        throw new DngError('corrupt', 'tag data outside file');
      entries.set(this.view.getUint16(o, this.little), {
        tag: this.view.getUint16(o, this.little),
        type,
        count,
        at,
      });
    }
    return { entries };
  }

  has(ifd: Ifd, tag: number): boolean {
    return ifd.entries.has(tag);
  }

  /** Tag values as numbers (rationals as num/den); empty if the tag is absent. */
  numbers(ifd: Ifd, tag: number): number[] {
    const e = ifd.entries.get(tag);
    if (!e) return [];
    const out: number[] = [];
    const v = this.view;
    const l = this.little;
    for (let i = 0; i < e.count; i++) {
      switch (e.type) {
        case 1:
        case 2:
        case 7:
          out.push(v.getUint8(e.at + i));
          break;
        case 6:
          out.push(v.getInt8(e.at + i));
          break;
        case 3:
          out.push(v.getUint16(e.at + i * 2, l));
          break;
        case 8:
          out.push(v.getInt16(e.at + i * 2, l));
          break;
        case 4:
        case 13:
          out.push(v.getUint32(e.at + i * 4, l));
          break;
        case 9:
          out.push(v.getInt32(e.at + i * 4, l));
          break;
        case 5: {
          const d = v.getUint32(e.at + i * 8 + 4, l);
          out.push(d ? v.getUint32(e.at + i * 8, l) / d : 0);
          break;
        }
        case 10: {
          const d = v.getInt32(e.at + i * 8 + 4, l);
          out.push(d ? v.getInt32(e.at + i * 8, l) / d : 0);
          break;
        }
        case 11:
          out.push(v.getFloat32(e.at + i * 4, l));
          break;
        case 12:
          out.push(v.getFloat64(e.at + i * 8, l));
          break;
        default:
          throw new DngError('corrupt', `tag type ${e.type}`);
      }
    }
    return out;
  }

  first(ifd: Ifd, tag: number, dflt: number): number {
    const v = this.numbers(ifd, tag);
    return v.length ? v[0] : dflt;
  }
}
