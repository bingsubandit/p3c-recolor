// The small picture of an object in the list: its model colours seen from the viewer's first direction, drawn without
// the GPU (in the orientation worker, lib/orient/run.ts).
export interface ThumbInput {
  positions: Float32Array;
  states: ArrayLike<number>;
  fallback: number;
  /** colour of extruder i + 1, '#rrggbb' */
  palette: readonly string[];
  /** side of the square picture, px */
  size: number;
}

type V = [number, number, number];
const unit = ([x, y, z]: V): V => {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
};
const cross = (a: V, b: V): V => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** samples per pixel and axis, for smooth edges */
const SS = 2;
const AMBIENT = 0.6;

/** RGBA pixels, `size` x `size`, the model filling the square, transparent around it. */
export function drawThumbnail({
  positions,
  states,
  fallback,
  palette,
  size,
}: ThumbInput): Uint8ClampedArray {
  // towards the viewer (Viewer.tsx's first view), then right and up of the picture
  const to = unit([1, -1.6, 1.1]);
  const right = unit(cross([0, 0, 1], to));
  const up = cross(to, right);
  const n = positions.length / 3;
  const xs = new Float32Array(n),
    ys = new Float32Array(n),
    zs = new Float32Array(n);
  let x0 = Infinity,
    x1 = -Infinity,
    y0 = Infinity,
    y1 = -Infinity;
  for (let i = 0; i < n; i++) {
    const p: V = [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]];
    xs[i] = dot(p, right);
    ys[i] = -dot(p, up);
    zs[i] = dot(p, to);
    x0 = Math.min(x0, xs[i]);
    x1 = Math.max(x1, xs[i]);
    y0 = Math.min(y0, ys[i]);
    y1 = Math.max(y1, ys[i]);
  }
  const side = size * SS;
  const scale = (side - 2) / (Math.max(x1 - x0, y1 - y0) || 1);
  const ox = (side - (x1 - x0) * scale) / 2,
    oy = (side - (y1 - y0) * scale) / 2;
  const depth = new Float32Array(side * side).fill(-Infinity);
  const colour = new Int32Array(side * side).fill(-1);
  const rgb = palette.map((h) => parseInt(h.slice(1), 16));
  const light = unit([0.3, -0.5, 0.8]);
  for (let t = 0; t * 3 < n; t++) {
    const a = t * 3,
      b = a + 1,
      c = a + 2;
    const ax = (xs[a] - x0) * scale + ox,
      ay = (ys[a] - y0) * scale + oy,
      bx = (xs[b] - x0) * scale + ox,
      by = (ys[b] - y0) * scale + oy,
      cx = (xs[c] - x0) * scale + ox,
      cy = (ys[c] - y0) * scale + oy;
    const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (!area) continue;
    const loX = Math.max(0, Math.ceil(Math.min(ax, bx, cx) - 0.5)),
      hiX = Math.min(side - 1, Math.floor(Math.max(ax, bx, cx) - 0.5)),
      loY = Math.max(0, Math.ceil(Math.min(ay, by, cy) - 0.5)),
      hiY = Math.min(side - 1, Math.floor(Math.max(ay, by, cy) - 0.5));
    let shade = -1;
    for (let y = loY; y <= hiY; y++)
      for (let x = loX; x <= hiX; x++) {
        const px = x + 0.5,
          py = y + 0.5;
        const u = ((bx - px) * (cy - py) - (by - py) * (cx - px)) / area;
        const v = ((cx - px) * (ay - py) - (cy - py) * (ax - px)) / area;
        if (u < 0 || v < 0 || u + v > 1) continue;
        const z = u * zs[a] + v * zs[b] + (1 - u - v) * zs[c];
        const at = y * side + x;
        if (z <= depth[at]) continue;
        depth[at] = z;
        if (shade < 0) {
          const p = (i: number, k: number) => positions[i * 3 + k];
          const e = (i: number): V => [
            p(i, 0) - p(a, 0),
            p(i, 1) - p(a, 1),
            p(i, 2) - p(a, 2),
          ];
          shade =
            AMBIENT +
            (1 - AMBIENT) * Math.abs(dot(unit(cross(e(b), e(c))), light));
        }
        const base = rgb[(states[t] || fallback) - 1] ?? 0x808080;
        colour[at] =
          (Math.round(((base >> 16) & 255) * shade) << 16) |
          (Math.round(((base >> 8) & 255) * shade) << 8) |
          Math.round((base & 255) * shade);
      }
  }
  const out = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      let r = 0,
        g = 0,
        b = 0,
        k = 0;
      for (let j = 0; j < SS; j++)
        for (let i = 0; i < SS; i++) {
          const c = colour[(y * SS + j) * side + x * SS + i];
          if (c < 0) continue;
          r += (c >> 16) & 255;
          g += (c >> 8) & 255;
          b += c & 255;
          k++;
        }
      if (!k) continue;
      out.set([r / k, g / k, b / k, (255 * k) / (SS * SS)], (y * size + x) * 4);
    }
  return out;
}
