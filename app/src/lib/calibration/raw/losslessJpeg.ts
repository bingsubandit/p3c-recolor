// Lossless JPEG (ITU T.81, SOF3) decoder for DNG tiles and strips. Huffman coded, predictors 1 to 7,
// point transform, restart intervals, 2 to 16 bit precision, 1 to 4 components (sampling 1x1 only).
import { DngError } from './errors';

export interface LosslessJpeg {
  /** samples per row of the frame (pixels, each with `components` samples) */
  width: number;
  height: number;
  components: number;
  precision: number;
  /** width * height * components samples, component-interleaved, row-major */
  data: Uint16Array;
}

interface HuffTable {
  /** indexed by the next 16 bits: (length << 8) | symbol; 0 = invalid code */
  lut: Uint16Array;
}

function buildTable(counts: number[], symbols: number[]): HuffTable {
  const lut = new Uint16Array(65536);
  let code = 0;
  let k = 0;
  for (let len = 1; len <= 16; len++) {
    for (let i = 0; i < counts[len - 1]; i++) {
      const sym = symbols[k++];
      const lo = code << (16 - len);
      const hi = lo + (1 << (16 - len));
      if (hi > 65536) throw new DngError('corrupt', 'bad Huffman table');
      lut.fill((len << 8) | sym, lo, hi);
      code++;
    }
    code <<= 1;
  }
  return { lut };
}

export function decodeLosslessJpeg(buf: Uint8Array): LosslessJpeg {
  let p = 0;
  const u16 = (o: number) => (buf[o] << 8) | buf[o + 1];
  if (buf.length < 4 || u16(0) !== 0xffd8)
    throw new DngError('corrupt', 'tile is not a JPEG stream');
  p = 2;
  const tables: (HuffTable | undefined)[] = [];
  let frame:
    | { precision: number; height: number; width: number; ids: number[] }
    | undefined;
  let restart = 0;
  for (;;) {
    if (p + 4 > buf.length) throw new DngError('corrupt', 'JPEG ends early');
    if (buf[p] !== 0xff) throw new DngError('corrupt', 'bad JPEG marker');
    const m = buf[p + 1];
    if (m === 0xff) {
      p++;
      continue;
    }
    const len = u16(p + 2);
    const seg = p + 4;
    const end = p + 2 + len;
    if (m === 0xc3) {
      const n = buf[seg + 5];
      const ids: number[] = [];
      for (let i = 0; i < n; i++) {
        const o = seg + 6 + i * 3;
        if (buf[o + 1] !== 0x11)
          throw new DngError(
            'unsupported-format',
            'subsampled lossless JPEG components',
          );
        ids.push(buf[o]);
      }
      frame = {
        precision: buf[seg],
        height: u16(seg + 1),
        width: u16(seg + 3),
        ids,
      };
    } else if (
      (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) ||
      m === 0xc8
    ) {
      // SOF0..2, 5..7, 9..15 (JPEG XL's wrapper is not a JPEG at all)
      throw new DngError(
        'unsupported-compression',
        `JPEG process ${m.toString(16)} (not lossless)`,
      );
    } else if (m === 0xc4) {
      let o = seg;
      while (o < end) {
        const tc = buf[o] >> 4;
        const th = buf[o] & 15;
        const counts: number[] = [];
        let total = 0;
        for (let i = 0; i < 16; i++) {
          counts.push(buf[o + 1 + i]);
          total += buf[o + 1 + i];
        }
        const syms = Array.from(buf.subarray(o + 17, o + 17 + total));
        if (tc === 0) tables[th] = buildTable(counts, syms);
        o += 17 + total;
      }
    } else if (m === 0xdd) {
      restart = u16(seg);
    } else if (m === 0xda) {
      if (!frame) throw new DngError('corrupt', 'JPEG scan before frame');
      const ns = buf[seg];
      const sel: HuffTable[] = [];
      for (let i = 0; i < ns; i++) {
        const cid = buf[seg + 1 + i * 2];
        const ci = frame.ids.indexOf(cid);
        const t = tables[buf[seg + 2 + i * 2] >> 4];
        if (ci < 0 || !t) throw new DngError('corrupt', 'JPEG scan tables');
        sel[ci] = t;
      }
      const predictor = buf[seg + 1 + ns * 2];
      const pt = buf[seg + 3 + ns * 2] & 15;
      if (ns !== frame.ids.length || predictor < 1 || predictor > 7)
        throw new DngError('unsupported-format', 'lossless JPEG scan layout');
      return scan(buf, end, frame, sel, predictor, pt, restart);
    }
    p = end;
  }
}

function scan(
  buf: Uint8Array,
  start: number,
  frame: { precision: number; height: number; width: number; ids: number[] },
  sel: HuffTable[],
  predictor: number,
  pt: number,
  restart: number,
): LosslessJpeg {
  const { width, height, precision } = frame;
  const nc = frame.ids.length;
  const out = new Uint16Array(width * height * nc);
  const rowLen = width * nc;
  const init = 1 << (precision - pt - 1);
  const mask = (1 << precision) - 1;
  let pos = start;
  let bitBuf = 0;
  let bitCnt = 0;
  const refill = () => {
    while (bitCnt < 16) {
      let b = 0;
      if (pos < buf.length) {
        b = buf[pos];
        if (b === 0xff) {
          const nx = buf[pos + 1];
          if (nx === 0) pos += 2;
          else b = 0; // a marker: feed zeros, do not advance
        } else pos++;
      }
      bitBuf = (bitBuf << 8) | b;
      bitCnt += 8;
    }
  };
  let segStart = 0;
  const total = width * height;
  for (let i = 0; i < total; i++) {
    if (restart && i > 0 && i % restart === 0) {
      // byte-align, skip to and over the RSTn marker
      while (
        pos + 1 < buf.length &&
        !(buf[pos] === 0xff && buf[pos + 1] !== 0 && buf[pos + 1] !== 0xff)
      )
        pos++;
      pos += 2;
      bitBuf = 0;
      bitCnt = 0;
      segStart = i;
    }
    const y = (i / width) | 0;
    const x = i - y * width;
    const o = i * nc;
    const s = i - segStart;
    for (let c = 0; c < nc; c++) {
      refill();
      const e = sel[c].lut[(bitBuf >>> (bitCnt - 16)) & 0xffff];
      if (!e) throw new DngError('corrupt', 'bad Huffman code in tile');
      bitCnt -= e >> 8;
      const cat = e & 255;
      let diff = 0;
      if (cat === 16) diff = 32768;
      else if (cat > 0) {
        refill();
        const v = (bitBuf >>> (bitCnt - cat)) & ((1 << cat) - 1);
        bitCnt -= cat;
        diff = v < 1 << (cat - 1) ? v - (1 << cat) + 1 : v;
      }
      const k = o + c;
      let pred: number;
      if (s === 0) pred = init;
      else if (s < width) pred = out[k - nc];
      else if (x === 0) pred = out[k - rowLen];
      else {
        const ra = out[k - nc];
        const rb = out[k - rowLen];
        const rc = out[k - rowLen - nc];
        switch (predictor) {
          case 1:
            pred = ra;
            break;
          case 2:
            pred = rb;
            break;
          case 3:
            pred = rc;
            break;
          case 4:
            pred = ra + rb - rc;
            break;
          case 5:
            pred = ra + ((rb - rc) >> 1);
            break;
          case 6:
            pred = rb + ((ra - rc) >> 1);
            break;
          default:
            pred = (ra + rb) >> 1;
        }
      }
      out[k] = ((pred + diff) & mask) << pt;
    }
  }
  return { width, height, components: nc, precision, data: out };
}
