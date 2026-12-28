// The two things the composition must beat, for both scene tests: absorption and the two surfaces only, and today's
// three.js parameters on the front face.
import { type RGB } from '../../src/lib/color';
import { genericShared } from '../../src/lib/genericOptics';
import { adValue } from '../../src/lib/lightmodel/v2/ad';
import { previewOptics } from '../../src/lib/previewOptics';
import { INFILL, NN, O, type Part, WALL } from './peelReference';

/** Entry and exit of a ray through a box. */
export function slabs(p: Part, cam: number[], d: number[]) {
  let t0 = -Infinity;
  let t1 = Infinity;
  let a0 = 0;
  let a1 = 0;
  for (let a = 0; a < 3; a++) {
    const x = (p.lo[a] - cam[a]) / d[a];
    const y = (p.lo[a] + p.size[a] - cam[a]) / d[a];
    if (Math.min(x, y) > t0) [t0, a0] = [Math.min(x, y), a];
    if (Math.max(x, y) < t1) [t1, a1] = [Math.max(x, y), a];
  }
  return t1 > t0 ? { t0, t1, a0, a1 } : null;
}

/** For comparison: absorption and the two surfaces only; and today's three.js parameters (front face). */
export function baselines(
  s: { parts: Part[] },
  cam: number[],
  d: number[],
  B: number,
) {
  const hits = s.parts
    .map((p) => ({ p, h: slabs(p, cam, d) }))
    .filter((x) => x.h)
    .sort((a, b) => a.h!.t0 - b.h!.t0);
  const F0 = ((NN - 1) / (NN + 1)) ** 2;
  const plain = [0, 1, 2].map((c) =>
    hits.reduce((v, { p, h }) => {
      const o = O[p.m];
      const chord = h!.t1 - h!.t0;
      const walls = p.solid ? chord : Math.min(2 * WALL, chord);
      const mm = walls + (chord - walls) * INFILL;
      const faces = p.solid ? 2 : 4;
      return v * Math.exp(-o.mut[c] * (1 - o.alb[c]) * mm) * (1 - F0) ** faces;
    }, B),
  ) as RGB;
  let today: RGB = [B, B, B];
  if (hits.length) {
    const m = hits[0].p.m;
    const o = {
      mut: Array.from(O[m].mut) as RGB,
      alb: Array.from(O[m].alb) as RGB,
    };
    const T = previewOptics(
      { slots: [1], ratios: [1] },
      { filaments: [o] },
      WALL,
    ).transmittance;
    const tm = (T[0] + T[1] + T[2]) / 3;
    const body = [0, 1, 2].map(
      (c) =>
        adValue({
          geometry: {
            mode: 'face',
            theta: 90,
            psi: 0,
            depth: WALL,
            layer: 0.2,
            backing: { kind: 'mirror', r: genericShared().ri },
          },
          stack: { mat: Int32Array.of(0), zend: Float64Array.of(0.2) },
          materials: {
            mut: Float64Array.of(o.mut[c]),
            alb: Float64Array.of(o.alb[c]),
            g: Float64Array.of(0),
          },
          ri: genericShared().ri,
          photons: 1,
          seed: 1,
        }).value,
    );
    today = [0, 1, 2].map((c) => tm * T[c] * B + (1 - tm) * body[c]) as RGB;
  }
  return { plain, today };
}
