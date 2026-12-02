import { linToLab, srgbToLinear, linearToSrgb } from '../color';
import type { LoadedModel } from '../types';
import {
  encodePaint,
  expandPaint,
  isSplit,
  type PaintNode,
  type Vec3,
} from '../threemf/paint';
import { ColorHistogram, reducePalette, type Palette } from './palette';
import type {
  ConvertOptions,
  ConvertResult,
  SourceMesh,
  TexData,
  TexturedRaw,
} from './types';

const SRGB_LIN = new Float64Array(256).map((_, i) => srgbToLinear(i / 255));
const SAMPLE_BUDGET = 500_000;

function wrap(x: number, mode: number): number {
  if (mode === 1001) return x < 0 ? 0 : x > 1 ? 1 : x;
  if (mode === 1002) {
    const t = x - 2 * Math.floor(x / 2);
    return t > 1 ? 2 - t : t;
  }
  return x - Math.floor(x);
}

function texel(t: TexData, u: number, v: number): number {
  const uu = t.matrix[0] * u + t.matrix[3] * v + t.matrix[6];
  const vv = t.matrix[1] * u + t.matrix[4] * v + t.matrix[7];
  const x = wrap(uu, t.wrapS);
  let y = wrap(vv, t.wrapT);
  if (t.flipY) y = 1 - y;
  const px = Math.min(t.w - 1, Math.floor(x * t.w));
  const py = Math.min(t.h - 1, Math.floor(y * t.h));
  return t.rgb[py * t.w + px];
}

/** Per-triangle color evaluation in the source mesh. */
class Sampler {
  private m: SourceMesh;
  constructor(m: SourceMesh) {
    this.m = m;
  }

  /** packed sRGB color at barycentric (1-u-v, u, v) of triangle t. */
  key(t: number, u: number, v: number): number {
    const m = this.m;
    const w0 = 1 - u - v;
    const mat = m.materials[m.triMat[t]];
    const i0 = m.tris[t * 3],
      i1 = m.tris[t * 3 + 1],
      i2 = m.tris[t * 3 + 2];
    let packed = mat.flat;
    if (mat.tex) {
      const uvs = mat.uvChannel === 1 && m.uv1 ? m.uv1 : m.uv;
      if (uvs)
        packed = texel(
          mat.tex,
          w0 * uvs[i0 * 2] + u * uvs[i1 * 2] + v * uvs[i2 * 2],
          w0 * uvs[i0 * 2 + 1] + u * uvs[i1 * 2 + 1] + v * uvs[i2 * 2 + 1],
        );
    }
    const c = m.color;
    if (c) {
      const r = w0 * c[i0 * 3] + u * c[i1 * 3] + v * c[i2 * 3];
      const g = w0 * c[i0 * 3 + 1] + u * c[i1 * 3 + 1] + v * c[i2 * 3 + 1];
      const b = w0 * c[i0 * 3 + 2] + u * c[i1 * 3 + 2] + v * c[i2 * 3 + 2];
      const R = Math.round(
        linearToSrgb(SRGB_LIN[(packed >> 16) & 255] * r) * 255,
      );
      const G = Math.round(
        linearToSrgb(SRGB_LIN[(packed >> 8) & 255] * g) * 255,
      );
      const B = Math.round(linearToSrgb(SRGB_LIN[packed & 255] * b) * 255);
      packed = (R << 16) | (G << 8) | B;
    }
    return packed;
  }

  /** Is the color constant over the whole triangle (no texture, no vertex colors)? */
  isFlat(t: number): boolean {
    return !this.m.color && !this.m.materials[this.m.triMat[t]].tex;
  }

  /** texels covered by the full triangle in uv space (0 if untextured). */
  texelArea(t: number): number {
    const m = this.m;
    const mat = m.materials[m.triMat[t]];
    if (!mat.tex) return 0;
    const uvs = mat.uvChannel === 1 && m.uv1 ? m.uv1 : m.uv;
    if (!uvs) return 0;
    const i0 = m.tris[t * 3],
      i1 = m.tris[t * 3 + 1],
      i2 = m.tris[t * 3 + 2];
    const ax = uvs[i1 * 2] - uvs[i0 * 2],
      ay = uvs[i1 * 2 + 1] - uvs[i0 * 2 + 1];
    const bx = uvs[i2 * 2] - uvs[i0 * 2],
      by = uvs[i2 * 2 + 1] - uvs[i0 * 2 + 1];
    const k = mat.tex.matrix;
    const det = Math.abs(k[0] * k[4] - k[1] * k[3]);
    return 0.5 * Math.abs(ax * by - ay * bx) * det * mat.tex.w * mat.tex.h;
  }
}

/** R2 low-discrepancy point inside the unit triangle (u,v >= 0, u+v <= 1). */
function r2(k: number): [number, number] {
  let x = (0.5 + 0.7548776662466927 * k) % 1;
  let y = (0.5 + 0.5698402909980532 * k) % 1;
  if (x + y > 1) {
    x = 1 - x;
    y = 1 - y;
  }
  return [x, y];
}

class TooManyLeaves extends Error {}

export interface ConvertInput {
  mesh: SourceMesh;
  opts: ConvertOptions;
}

/** Orient to Z-up, scale so the longest side is sizeMm, center on the bed, min z = 0. Returns mm vertices. */
export function placeVertices(
  mesh: SourceMesh,
  opts: ConvertOptions,
): Float32Array {
  const n = mesh.pos.length / 3;
  const p = new Float64Array(n * 3);
  const yUp = opts.upAxis === 'y';
  const used = new Uint8Array(n);
  for (let i = 0; i < mesh.tris.length; i++) used[mesh.tris[i]] = 1;
  let mn = [Infinity, Infinity, Infinity],
    mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i++) {
    const x = mesh.pos[i * 3],
      y = mesh.pos[i * 3 + 1],
      z = mesh.pos[i * 3 + 2];
    const X = x,
      Y = yUp ? -z : y,
      Z = yUp ? y : z;
    p[i * 3] = X;
    p[i * 3 + 1] = Y;
    p[i * 3 + 2] = Z;
    if (!used[i]) continue;
    if (X < mn[0]) mn[0] = X;
    if (X > mx[0]) mx[0] = X;
    if (Y < mn[1]) mn[1] = Y;
    if (Y > mx[1]) mx[1] = Y;
    if (Z < mn[2]) mn[2] = Z;
    if (Z > mx[2]) mx[2] = Z;
  }
  const ext = Math.max(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]) || 1;
  const s = opts.sizeMm / ext;
  const cx = (mn[0] + mx[0]) / 2,
    cy = (mn[1] + mx[1]) / 2;
  const out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    out[i * 3] = (p[i * 3] - cx) * s + opts.bedCenter[0];
    out[i * 3 + 1] = (p[i * 3 + 1] - cy) * s + opts.bedCenter[1];
    out[i * 3 + 2] = (p[i * 3 + 2] - mn[2]) * s;
  }
  return out;
}

/** Convert a textured/vertex-colored mesh to a painted LoadedModel (original triangles + Bambu paint trees). */
export function convertToPainted(
  mesh: SourceMesh,
  opts: ConvertOptions,
): { model: LoadedModel; stats: ConvertResult['stats']; palette: Palette } {
  const t0 = performance.now();
  const verts = placeVertices(mesh, opts);
  const nTri = mesh.tris.length / 3;
  const sampler = new Sampler(mesh);

  // triangle areas (mm^2)
  const area = new Float64Array(nTri);
  let atot = 0;
  for (let t = 0; t < nTri; t++) {
    const a = mesh.tris[t * 3] * 3,
      b = mesh.tris[t * 3 + 1] * 3,
      c = mesh.tris[t * 3 + 2] * 3;
    const ux = verts[b] - verts[a],
      uy = verts[b + 1] - verts[a + 1],
      uz = verts[b + 2] - verts[a + 2];
    const vx = verts[c] - verts[a],
      vy = verts[c + 1] - verts[a + 1],
      vz = verts[c + 2] - verts[a + 2];
    area[t] =
      0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
    atot += area[t];
  }
  if (!(atot > 0)) throw new Error('Model has zero surface area');

  // 1. sample surface colors, weighted by area
  const hist = new ColorHistogram();
  const texArea = new Float64Array(nTri);
  for (let t = 0; t < nTri; t++) {
    texArea[t] = sampler.texelArea(t);
    const A = area[t];
    if (!(A > 0)) continue;
    if (sampler.isFlat(t)) {
      hist.add(sampler.key(t, 1 / 3, 1 / 3), A);
      continue;
    }
    const base = texArea[t] > 0 ? 3 : 2;
    const n = Math.max(
      base,
      Math.min(4096, Math.round((SAMPLE_BUDGET * A) / atot)),
      Math.min(64, Math.ceil(texArea[t] / 4)),
    );
    const w = A / n;
    for (let k = 1; k <= n; k++) {
      const [u, v] = r2(k);
      hist.add(sampler.key(t, u, v), w);
    }
  }
  const t1 = performance.now();

  // 2. palette
  const samples = hist.finish();
  const palette = reducePalette(samples, opts.paletteSize);
  const nPal = palette.hex.length;
  const t2 = performance.now();

  // 3. classification cache: packed sRGB -> palette index
  const cache = new Uint8Array(1 << 24).fill(255);
  const classify = (packed: number): number => {
    let c = cache[packed];
    if (c !== 255) return c;
    const lab = linToLab([
      SRGB_LIN[(packed >> 16) & 255],
      SRGB_LIN[(packed >> 8) & 255],
      SRGB_LIN[packed & 255],
    ]);
    let bd = Infinity;
    c = 0;
    for (let i = 0; i < nPal; i++) {
      const q = palette.lab[i];
      const d =
        (lab[0] - q[0]) ** 2 + (lab[1] - q[1]) ** 2 + (lab[2] - q[2]) ** 2;
      if (d < bd) {
        bd = d;
        c = i;
      }
    }
    cache[packed] = c;
    return c;
  };

  // 4. paint trees
  const buildAll = (
    maxDepth: number,
    limit: number,
  ): { trees: PaintNode[]; leaves: number } => {
    let leaves = 0;
    const counts = new Int32Array(nPal);
    const buildTree = (t: number): PaintNode => {
      if (sampler.isFlat(t) || !(area[t] > 0))
        return leaf(classify(sampler.key(t, 1 / 3, 1 / 3)));
      const tex = texArea[t];
      const rec = (
        au: number,
        av: number,
        bu: number,
        bv: number,
        cu: number,
        cv: number,
        depth: number,
        frac: number,
      ): PaintNode => {
        const m =
          tex > 0
            ? Math.max(3, Math.min(6, Math.ceil(Math.sqrt(tex * frac))))
            : 3;
        counts.fill(0);
        let nd = 0,
          first = -1;
        const abu = bu - au,
          abv = bv - av,
          acu = cu - au,
          acv = cv - av;
        const probe = (s: number, q: number) => {
          const c = classify(
            sampler.key(t, au + s * abu + q * acu, av + s * abv + q * acv),
          );
          if (counts[c]++ === 0) nd++;
          if (first < 0) first = c;
        };
        for (let i = 0; i < m; i++)
          for (let j = 0; j < m - i; j++) {
            probe((i + 1 / 3) / m, (j + 1 / 3) / m);
            if (i + j < m - 1) probe((i + 2 / 3) / m, (j + 2 / 3) / m);
          }
        if (nd === 1) return leaf(first);
        if (depth >= maxDepth || (tex > 0 && tex * frac < 2)) {
          let bi = 0;
          for (let i = 1; i < nPal; i++) if (counts[i] > counts[bi]) bi = i;
          return leaf(bi);
        }
        // Bambu 3-way split (sides=3, special=0): children in paint.ts order
        const m01u = (au + bu) / 2,
          m01v = (av + bv) / 2;
        const m12u = (bu + cu) / 2,
          m12v = (bv + cv) / 2;
        const m02u = (au + cu) / 2,
          m02v = (av + cv) / 2;
        const f = frac / 4,
          d = depth + 1;
        const kids = [
          rec(au, av, m01u, m01v, m02u, m02v, d, f),
          rec(m01u, m01v, bu, bv, m12u, m12v, d, f),
          rec(m12u, m12v, cu, cv, m02u, m02v, d, f),
          rec(m01u, m01v, m12u, m12v, m02u, m02v, d, f),
        ];
        const k0 = kids[0];
        if (
          !isSplit(k0) &&
          kids.every((k) => !isSplit(k) && k.state === k0.state)
        )
          return k0;
        return { sides: 3, special: 0, children: kids };
      };
      return rec(0, 0, 1, 0, 0, 1, 0, 1);
    };
    const leaf = (idx: number): PaintNode => {
      if (++leaves > limit) throw new TooManyLeaves();
      return { state: idx + 1 };
    };
    const trees: PaintNode[] = new Array(nTri);
    for (let t = 0; t < nTri; t++) trees[t] = buildTree(t);
    // recount after merging
    leaves = 0;
    const walk = (n: PaintNode) => {
      if (isSplit(n)) n.children.forEach(walk);
      else leaves++;
    };
    trees.forEach(walk);
    return { trees, leaves };
  };

  let depth = opts.maxDepth;
  let built: { trees: PaintNode[]; leaves: number } | null = null;
  for (; depth >= 0; depth--) {
    try {
      built = buildAll(depth, depth === 0 ? Infinity : opts.maxLeaves);
      break;
    } catch (e) {
      if (!(e instanceof TooManyLeaves)) throw e;
    }
  }
  const { trees, leaves } = built!;
  const t3 = performance.now();

  // 5. outputs
  const positions = new Float32Array(leaves * 9);
  const states = new Uint16Array(leaves);
  const areaBy = new Float64Array(nPal);
  const paint: string[] = new Array(nTri);
  let n = 0;
  const vtx = (i: number): Vec3 => [
    verts[i * 3],
    verts[i * 3 + 1],
    verts[i * 3 + 2],
  ];
  for (let t = 0; t < nTri; t++) {
    paint[t] = encodePaint(trees[t]);
    expandPaint(
      trees[t],
      [
        vtx(mesh.tris[t * 3]),
        vtx(mesh.tris[t * 3 + 1]),
        vtx(mesh.tris[t * 3 + 2]),
      ],
      (tv, s) => {
        const o = n * 9;
        for (let k = 0; k < 3; k++) {
          positions[o + k * 3] = tv[k][0];
          positions[o + k * 3 + 1] = tv[k][1];
          positions[o + k * 3 + 2] = tv[k][2];
        }
        states[n++] = s;
        const ux = tv[1][0] - tv[0][0],
          uy = tv[1][1] - tv[0][1],
          uz = tv[1][2] - tv[0][2];
        const vx = tv[2][0] - tv[0][0],
          vy = tv[2][1] - tv[0][1],
          vz = tv[2][2] - tv[0][2];
        areaBy[s - 1] +=
          0.5 *
          Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
      },
    );
  }
  const used = new Set<number>();
  for (let i = 0; i < n; i++) used.add(states[i]);
  let dom = 1;
  for (let i = 1; i < nPal; i++) if (areaBy[i] > areaBy[dom - 1]) dom = i + 1;
  const raw: TexturedRaw = {
    kind: 'textured',
    verts,
    tris: mesh.tris,
    paint,
    nSource: nPal,
    dominantState: dom,
  };
  const model: LoadedModel = {
    positions,
    states,
    sourcePalette: palette.hex,
    usedExtruders: [...used].sort((a, b) => a - b),
    raw,
  };
  const tot = areaBy.reduce((a, b) => a + b, 0) || 1;
  return {
    model,
    palette,
    stats: {
      sourceTris: nTri,
      leaves,
      depthUsed: depth,
      areaFrac: [...areaBy].map((a) => a / tot),
      ms: { sample: t1 - t0, cluster: t2 - t1, paint: t3 - t2 },
    },
  };
}
