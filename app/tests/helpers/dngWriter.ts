// Synthetic DNG writer for tests: known raw sample values in, a TIFF/DNG file out. Covers little and
// big endian, tiles and strips, uncompressed or lossless JPEG (SOF3, own encoder), LinearRaw and Bayer.

export interface DngSpec {
  width: number;
  height: number;
  layout: 'linear' | 'bayer';
  little?: boolean;
  /** tile size; omit for strips of `rowsPerStrip` rows */
  tile?: { w: number; h: number };
  rowsPerStrip?: number;
  /** 1 none, 7 lossless JPEG, or any other number to fake an unsupported compression */
  compression?: number;
  /** JPEG components for Bayer: 1 (one sample per pixel), 2 (pairs across a row) or 4 (four samples across a row, as LibRaw and tifffile read it) */
  jpegComponents?: 1 | 2 | 4;
  predictor?: number;
  restart?: number;
  precision?: number;
  /** raw integer sample at pixel (x, y), channel c (0 for Bayer) */
  value: (x: number, y: number, c: number) => number;
  black?: number[];
  blackDim?: [number, number];
  white?: number;
  neutral?: number[];
  cm1?: number[];
  cm2?: number[];
  illum1?: number;
  illum2?: number;
  cfa?: number[];
  /** raw image in a SubIFD behind a JPEG-like preview IFD0, as ProRAW does */
  subIfd?: boolean;
  /** extra tags (id, type, values) put in IFD0, e.g. BaselineExposure */
  extra?: [number, number, number[]][];
  /** replace the JPEG payload of every chunk with these bytes (for failure tests) */
  chunkBytes?: Uint8Array;
}

const SOF3 = 0xc3;

/** Bytes written so far, growing as needed (a JS array of numbers stops near 128 M elements). */
class ByteSink {
  private buf: Uint8Array;
  length: number;
  constructor(zeros: number) {
    this.buf = new Uint8Array(Math.max(1024, zeros));
    this.length = zeros;
  }
  private room(n: number) {
    if (this.length + n <= this.buf.length) return;
    const g = new Uint8Array(Math.max(this.buf.length * 2, this.length + n));
    g.set(this.buf.subarray(0, this.length));
    this.buf = g;
  }
  push(...v: number[]) {
    this.room(v.length);
    for (const b of v) this.buf[this.length++] = b;
  }
  append(v: ArrayLike<number>) {
    this.room(v.length);
    this.buf.set(v as ArrayLike<number>, this.length);
    this.length += v.length;
  }
  set(at: number, v: number[]) {
    this.buf.set(v, at);
  }
  bytes(): Uint8Array {
    return this.buf.slice(0, this.length);
  }
}

class Bits {
  out: number[] = [];
  acc = 0;
  n = 0;
  put(v: number, len: number) {
    for (let i = len - 1; i >= 0; i--) {
      this.acc = (this.acc << 1) | ((v >> i) & 1);
      if (++this.n === 8) this.flushByte();
    }
  }
  private flushByte() {
    this.out.push(this.acc);
    if (this.acc === 0xff) this.out.push(0);
    this.acc = 0;
    this.n = 0;
  }
  align() {
    while (this.n) this.put(1, 1);
  }
}

/** Lossless JPEG with a fixed 17-symbol, 5-bit Huffman table (symbol = category). */
export function encodeLosslessJpeg(
  data: ArrayLike<number>,
  width: number,
  height: number,
  nc: number,
  precision: number,
  predictor: number,
  restart = 0,
): Uint8Array {
  const head: number[] = [0xff, 0xd8];
  const seg = (m: number, body: number[]) =>
    head.push(
      0xff,
      m,
      (body.length + 2) >> 8,
      (body.length + 2) & 255,
      ...body,
    );
  const bits = new Array(16).fill(0);
  bits[4] = 17;
  seg(0xc4, [0, ...bits, ...Array.from({ length: 17 }, (_, i) => i)]);
  const comps: number[] = [];
  for (let c = 0; c < nc; c++) comps.push(c + 1, 0x11, 0);
  seg(SOF3, [
    precision,
    height >> 8,
    height & 255,
    width >> 8,
    width & 255,
    nc,
    ...comps,
  ]);
  if (restart) seg(0xdd, [restart >> 8, restart & 255]);
  const sc: number[] = [nc];
  for (let c = 0; c < nc; c++) sc.push(c + 1, 0);
  sc.push(predictor, 0, 0);
  seg(0xda, sc);
  const bw = new Bits();
  const mask = (1 << precision) - 1;
  let segStart = 0;
  let rst = 0;
  for (let i = 0; i < width * height; i++) {
    if (restart && i > 0 && i % restart === 0) {
      bw.align();
      bw.out.push(0xff, 0xd0 + (rst++ & 7));
      segStart = i;
    }
    const x = i % width;
    const s = i - segStart;
    for (let c = 0; c < nc; c++) {
      const k = i * nc + c;
      let pred: number;
      if (s === 0) pred = 1 << (precision - 1);
      else if (s < width) pred = data[k - nc];
      else if (x === 0) pred = data[k - width * nc];
      else {
        const ra = data[k - nc];
        const rb = data[k - width * nc];
        const rc = data[k - width * nc - nc];
        pred = [
          0,
          ra,
          rb,
          rc,
          ra + rb - rc,
          ra + ((rb - rc) >> 1),
          rb + ((ra - rc) >> 1),
          (ra + rb) >> 1,
        ][predictor];
      }
      let d = (data[k] - pred) & 0xffff;
      if (d >= 32768) d -= 65536;
      void mask;
      const a = Math.abs(d);
      const cat = d === -32768 ? 16 : a === 0 ? 0 : 32 - Math.clz32(a);
      bw.put(cat, 5);
      if (cat > 0 && cat < 16) bw.put(d < 0 ? d - 1 + (1 << cat) : d, cat);
    }
  }
  bw.align();
  return Uint8Array.from([...head, ...bw.out, 0xff, 0xd9]);
}

export function writeDng(spec: DngSpec): ArrayBuffer {
  const le = spec.little ?? true;
  const bayer = spec.layout === 'bayer';
  const spp = bayer ? 1 : 3;
  const comp = spec.compression ?? 1;
  const precision = spec.precision ?? 16;
  const tw = spec.tile?.w ?? spec.width;
  const th = spec.tile ? spec.tile.h : (spec.rowsPerStrip ?? spec.height);
  const across = Math.ceil(spec.width / tw);
  const down = Math.ceil(spec.height / th);

  const chunks: Uint8Array[] = [];
  for (let cy = 0; cy < down; cy++)
    for (let cx = 0; cx < across; cx++) {
      const h = spec.tile ? th : Math.min(th, spec.height - cy * th);
      const s = new Uint16Array(tw * h * spp);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < tw; x++)
          for (let c = 0; c < spp; c++) {
            const gx = cx * tw + x;
            const gy = cy * th + y;
            s[(y * tw + x) * spp + c] =
              gx < spec.width && gy < spec.height ? spec.value(gx, gy, c) : 0;
          }
      if (spec.chunkBytes) chunks.push(spec.chunkBytes);
      else if (comp === 7) {
        const jc = bayer ? (spec.jpegComponents ?? 1) : 3;
        let jd: ArrayLike<number> = s;
        let jw = tw;
        let jh = h;
        if (bayer && jc > 1) jw = tw / jc;
        chunks.push(
          encodeLosslessJpeg(
            jd,
            jw,
            jh,
            jc,
            precision,
            spec.predictor ?? 1,
            spec.restart ?? 0,
          ),
        );
      } else {
        const b = new Uint8Array(s.length * 2);
        const dv = new DataView(b.buffer);
        s.forEach((v, i) => dv.setUint16(i * 2, v, le));
        chunks.push(b);
      }
    }

  // a growable byte buffer: a 48 MP file is over the length limit of a JS array
  const out = new ByteSink(8);
  const w16 = (v: number) => (le ? [v & 255, v >> 8] : [v >> 8, v & 255]);
  const w32 = (v: number) =>
    le
      ? [v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255]
      : [(v >>> 24) & 255, (v >> 16) & 255, (v >> 8) & 255, v & 255];
  const dvw = new DataView(new ArrayBuffer(8));
  const wF = (v: number, size: 4 | 8) => {
    if (size === 4) dvw.setFloat32(0, v, le);
    else dvw.setFloat64(0, v, le);
    return Array.from(new Uint8Array(dvw.buffer, 0, size));
  };
  const offsets: number[] = [];
  const counts: number[] = [];
  for (const c of chunks) {
    offsets.push(out.length);
    counts.push(c.length);
    out.append(c);
    if (out.length & 1) out.push(0);
  }

  type Ent = [number, number, number[]];
  const writeIfd = (ents: Ent[]): number => {
    ents = ents.slice().sort((a, b) => a[0] - b[0]);
    const at = out.length;
    const size = (t: number) =>
      ({ 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 10: 8, 11: 4, 12: 8 })[
        t
      ] as number;
    const enc = (t: number, vals: number[]): number[] => {
      const r: number[] = [];
      for (const v of vals) {
        if (t === 1 || t === 2 || t === 7) r.push(v);
        else if (t === 3) r.push(...w16(v));
        else if (t === 4) r.push(...w32(v));
        else if (t === 5 || t === 10)
          r.push(...w32(Math.round(v * 1e6) >>> 0), ...w32(1e6));
        else if (t === 11) r.push(...wF(v, 4));
        else r.push(...wF(v, 8));
      }
      return r;
    };
    const dataStart = at + 2 + ents.length * 12 + 4;
    const ext: number[] = [];
    const body: number[] = [...w16(ents.length)];
    for (const [tag, type, vals] of ents) {
      const bytes = enc(type, vals);
      body.push(...w16(tag), ...w16(type), ...w32(vals.length));
      if (vals.length * size(type) <= 4)
        body.push(...bytes, ...new Array(4 - bytes.length).fill(0));
      else {
        body.push(...w32(dataStart + ext.length));
        ext.push(...bytes);
        if (ext.length & 1) ext.push(0);
      }
    }
    body.push(0, 0, 0, 0, ...ext);
    out.push(...body);
    return at;
  };

  const rawEnts: Ent[] = [
    [254, 4, [0]],
    [256, 4, [spec.width]],
    [257, 4, [spec.height]],
    [258, 3, new Array(spp).fill(comp === 1 ? 16 : precision)],
    [259, 3, [comp]],
    [262, 3, [bayer ? 32803 : 34892]],
    [277, 3, [spp]],
    [284, 3, [1]],
  ];
  if (spec.tile) {
    rawEnts.push(
      [322, 4, [tw]],
      [323, 4, [th]],
      [324, 4, offsets],
      [325, 4, counts],
    );
  } else {
    rawEnts.push([273, 4, offsets], [278, 4, [th]], [279, 4, counts]);
  }
  if (bayer)
    rawEnts.push([33421, 3, [2, 2]], [33422, 1, spec.cfa ?? [0, 1, 1, 2]]);
  const meta: Ent[] = [];
  if (spec.black) meta.push([50714, 3, spec.black]);
  if (spec.blackDim) meta.push([50713, 3, spec.blackDim]);
  meta.push([50717, 4, [spec.white ?? 65535]]);
  if (spec.neutral) meta.push([50728, 5, spec.neutral]);
  if (spec.cm1)
    meta.push([50721, 10, spec.cm1], [50778, 3, [spec.illum1 ?? 21]]);
  if (spec.cm2)
    meta.push([50722, 10, spec.cm2], [50779, 3, [spec.illum2 ?? 17]]);
  for (const e of spec.extra ?? []) meta.push(e as Ent);

  let ifd0: number;
  if (spec.subIfd) {
    const sub = writeIfd(rawEnts.concat(meta));
    ifd0 = writeIfd([
      [254, 4, [1]],
      [256, 4, [4]],
      [257, 4, [4]],
      [259, 3, [1]],
      [262, 3, [2]],
      [330, 4, [sub]],
      ...(spec.extra ?? []),
    ] as Ent[]);
  } else ifd0 = writeIfd(rawEnts.concat(meta));
  out.set(0, [...(le ? [0x49, 0x49] : [0x4d, 0x4d]), ...w16(42), ...w32(ifd0)]);
  return out.bytes().buffer as ArrayBuffer;
}
