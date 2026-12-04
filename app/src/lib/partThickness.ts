// Local thickness of a solid PART, from its mesh, for the see-through preview ('auto' thickness).
// APPROXIMATION, documented in docs/transparency-model.md: from surface sample points of the part, a ray is cast
// into the part along the inward normal and the distance to the first surface it meets is taken; the result is
// the area-weighted median of those distances over the samples (a thin slab seen from its broad face reads as thin). It is the typical wall-to-wall distance, not the length of the
// light path the viewer sees (which depends on the view direction), and it is a single number per group.
// When no ray meets a surface (open or inconsistent mesh) the smallest side of the bounding box of the group is
// used instead and the method says 'bbox'.

export interface PartThickness {
  mm: number;
  method: 'raycast' | 'bbox';
  /** number of rays that hit (0 for bbox) */
  hits: number;
}

export interface ThicknessOptions {
  /** surface samples over the whole group (default 200) */
  samples?: number;
  /** upper bound on ray-triangle tests (default 3e7), the sample count shrinks to fit */
  budget?: number;
}

const EPS = 1e-6;

/** Distance along (dx,dy,dz) from (ox,oy,oz) to triangle `t`, or -1 (Moller-Trumbore, two sided). */
function hit(
  p: Float32Array,
  t: number,
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
): number {
  const o = t * 9;
  const e1x = p[o + 3] - p[o],
    e1y = p[o + 4] - p[o + 1],
    e1z = p[o + 5] - p[o + 2];
  const e2x = p[o + 6] - p[o],
    e2y = p[o + 7] - p[o + 1],
    e2z = p[o + 8] - p[o + 2];
  const px = dy * e2z - dz * e2y,
    py = dz * e2x - dx * e2z,
    pz = dx * e2y - dy * e2x;
  const det = e1x * px + e1y * py + e1z * pz;
  if (Math.abs(det) < 1e-12) return -1;
  const inv = 1 / det;
  const tx = ox - p[o],
    ty = oy - p[o + 1],
    tz = oz - p[o + 2];
  const u = (tx * px + ty * py + tz * pz) * inv;
  if (u < 0 || u > 1) return -1;
  const qx = ty * e1z - tz * e1y,
    qy = tz * e1x - tx * e1z,
    qz = tx * e1y - ty * e1x;
  const v = (dx * qx + dy * qy + dz * qz) * inv;
  if (v < 0 || u + v > 1) return -1;
  const d = (e2x * qx + e2y * qy + e2z * qz) * inv;
  return d > EPS ? d : -1;
}

/**
 * Thickness of the parts that carry the source extruders `extruders` (a group's members).
 * `positions` / `states` / `partIds` are the arrays of LoadedModel (3 vertices per triangle; without `partIds`
 * the whole model counts as one part). Returns null when no triangle belongs to the extruders.
 */
export function localThickness(
  positions: Float32Array,
  states: Uint16Array,
  partIds: Uint32Array | undefined,
  extruders: readonly number[],
  opts: ThicknessOptions = {},
): PartThickness | null {
  const ext = new Set(extruders);
  const n = states.length;
  const mine: number[] = [];
  for (let i = 0; i < n; i++) if (ext.has(states[i])) mine.push(i);
  if (!mine.length) return null;

  // triangles of the parts that carry the extruders (the rays are tested against the whole part)
  const parts = new Map<number, number[]>();
  const partOf = (i: number) => (partIds ? partIds[i] : 0);
  for (const i of mine) if (!parts.has(partOf(i))) parts.set(partOf(i), []);
  if (partIds) {
    for (let i = 0; i < n; i++) parts.get(partIds[i])?.push(i);
  } else parts.get(0)!.push(...mine);

  let maxTris = 1;
  for (const l of parts.values()) maxTris = Math.max(maxTris, l.length);
  const want = opts.samples ?? 200;
  const samples = Math.max(
    8,
    Math.min(want, Math.floor((opts.budget ?? 3e7) / maxTris)),
  );
  const stride = Math.max(1, Math.floor(mine.length / samples));

  const dists: [number, number][] = []; // [distance, triangle area]
  for (let k = 0; k < mine.length; k += stride) {
    const i = mine[k];
    const o = i * 9;
    const e1x = positions[o + 3] - positions[o],
      e1y = positions[o + 4] - positions[o + 1],
      e1z = positions[o + 5] - positions[o + 2];
    const e2x = positions[o + 6] - positions[o],
      e2y = positions[o + 7] - positions[o + 1],
      e2z = positions[o + 8] - positions[o + 2];
    let nx = e1y * e2z - e1z * e2y,
      ny = e1z * e2x - e1x * e2z,
      nz = e1x * e2y - e1y * e2x;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-12) continue;
    nx /= len;
    ny /= len;
    nz /= len;
    // from the centroid; the sample's own triangle is skipped below
    const cx = (positions[o] + positions[o + 3] + positions[o + 6]) / 3,
      cy = (positions[o + 1] + positions[o + 4] + positions[o + 7]) / 3,
      cz = (positions[o + 2] + positions[o + 5] + positions[o + 8]) / 3;
    const dx = -nx,
      dy = -ny,
      dz = -nz;
    let best = Infinity;
    for (const t of parts.get(partOf(i))!) {
      if (t === i) continue;
      const d = hit(positions, t, cx, cy, cz, dx, dy, dz);
      if (d > 0 && d < best) best = d;
    }
    if (Number.isFinite(best)) dists.push([best, len / 2]);
  }

  if (dists.length) {
    dists.sort((a, b) => a[0] - b[0]);
    let total = 0;
    for (const d of dists) total += d[1];
    let acc = 0;
    let mm = dists[dists.length - 1][0];
    for (const [d, w] of dists) {
      acc += w;
      if (acc >= total / 2) {
        mm = d;
        break;
      }
    }
    return { mm, method: 'raycast', hits: dists.length };
  }
  // fallback: smallest side of the bounding box of the group's triangles
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const i of mine)
    for (let v = 0; v < 3; v++)
      for (let c = 0; c < 3; c++) {
        const x = positions[i * 9 + v * 3 + c];
        if (x < lo[c]) lo[c] = x;
        if (x > hi[c]) hi[c] = x;
      }
  const side = Math.min(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
  return { mm: side, method: 'bbox', hits: 0 };
}
