// The composition rule on a scene of peelShapes.ts: what the viewer's peel would hand it for one camera ray.
import type { RGB } from '../../src/lib/color';
import { composeLit, type LightCrossing } from '../../src/lib/peelLight';
import {
  along,
  dot,
  type PeelView,
  refractIn,
  rimPath,
  solidPath,
  type V3,
} from '../../src/lib/peelTrace';
import { fresnelAir } from '../../src/lib/internalReflectance';
import { INFILL, NN, WALL } from './peelReference';
import { rowOf } from './peelRules';
import { floorAt, type World } from './peelShapes';

/** pixel size of the simulated view, mm: 40 mm on 800 pixels */
const PIXEL = 0.05;
const LAYERS = 8;
/** pixels looked up by the trace, for its cost */
export const reads = { n: 0 };
export function predict(w: World, cam: V3, d: V3, edges: boolean) {
  const sky = (n: V3): RGB => {
    const v = (1 + n[2]) / 2 + ((1 - n[2]) / 2) * mean;
    return [v, v, v];
  };
  const mean = w.check ? (w.floor + (w.dark ?? 0.02)) / 2 : w.floor;
  const a: V3 =
    Math.abs(d[2]) > 0.99
      ? [1, 0, 0]
      : [-d[1] / Math.hypot(d[0], d[1]), d[0] / Math.hypot(d[0], d[1]), 0];
  const b: V3 = [
    d[1] * a[2] - d[2] * a[1],
    d[2] * a[0] - d[0] * a[2],
    d[0] * a[1] - d[1] * a[0],
  ];
  const pixel = (p: V3): V3 => {
    const r = along(p, cam, -1);
    const u = Math.round(dot(r, a) / PIXEL) * PIXEL;
    const v = Math.round(dot(r, b) / PIXEL) * PIXEL;
    return along(along(cam, a, u), b, v);
  };
  /** the crossings of a pixel in front of what is opaque, as many as are peeled */
  const peel = (q: V3) => {
    const end = opaque(q).dist;
    return w.bodies
      .flatMap((o, part) => {
        const s = o.paint ? null : o.shape.span(q, d);
        return s
          ? [
              { part, dist: s.t0, front: true, n: s.n0 },
              { part, dist: s.t1, front: false, n: s.n1 },
            ]
          : [];
      })
      .filter((l) => l.dist <= end + 1e-4)
      .sort(
        (u, v) =>
          u.dist - v.dist || u.part * 2 + +u.front - v.part * 2 - +v.front,
      )
      .slice(0, LAYERS);
  };
  const view: PeelView = {
    dir: () => d,
    depth: (p) => dot(along(p, cam, -1), d),
    layers: (p) => {
      reads.n++;
      return peel(pixel(p));
    },
    opaque: (p) => opaque(pixel(p)),
  };
  const opaque = (q: V3) => {
    let dist = d[2] < 0 ? -q[2] / d[2] : Infinity;
    const g = along(q, d, dist === Infinity ? 0 : dist);
    let rgb: RGB =
      dist === Infinity
        ? [1, 1, 1]
        : ([0, 0, 0].map(() => floorAt(w, g[0], g[1])) as RGB);
    let printed = false;
    for (const o of w.bodies) {
      const s = o.paint && o.shape.span(q, d);
      if (s && s.t0 < dist) {
        dist = s.t0;
        rgb = o.paint!.map((v, c) => v * sky(s.n0)[c]) as RGB;
        printed = true;
      }
    }
    return { dist, rgb, printed };
  };
  const { dist: far, rgb: base } = opaque(cam);
  const painted = w.bodies.filter((q) => q.paint);
  const fused = painted.reduce((v, q) => v + (q.touch ?? 0), 0);
  const cores = painted.reduce((v, q) => v + (q.touch ? 0 : q.shape.volume), 0);
  const parts = w.bodies.map((q) => {
    const free = q.shape.area - (q.solid ? fused : 0);
    return {
      solid: !!q.solid,
      closed: !q.paint,
      row: rowOf(q.m ?? 'clear'),
      chord: (4 * (q.shape.volume - (q.solid ? cores : 0))) / free,
      ground: [0, 1, 2].map((c) =>
        q.solid
          ? painted.reduce(
              (v, k) =>
                v + ((1 - k.paint![c]) * (k.touch ?? k.shape.area)) / free,
              0,
            )
          : 0,
      ) as RGB,
    };
  });
  const seen = peel(cam);
  const list: LightCrossing[] = seen.map((l) => ({
    dist: l.dist,
    part: l.part,
    front: l.front,
    cos: Math.abs(dot(d, l.n)),
    light: sky(l.n),
  }));
  if (edges)
    seen.forEach((l, i) => {
      if (!l.front) return;
      const next = seen[i + 1];
      // a part that starts inside this one ends its light's way first
      if (
        w.bodies[l.part].solid &&
        next &&
        next.part !== l.part &&
        next.front &&
        next.part > l.part
      )
        return;
      const p = along(cam, d, l.dist);
      const t = refractIn(d, l.n, NN);
      const q = parts[l.part];
      const way = q.solid
        ? solidPath(view, l.part, p, t, q.chord, NN)
        : rimPath(view, l.part, p, l.n, t, WALL, q.chord, NN);
      if (!way) return;
      const lost = q.solid && !way.n && !way.opaque && way.bounces === 0;
      list[i].path = lost
        ? {
            mm: Math.min(q.chord, far - l.dist),
            f: fresnelAir(NN, list[i].cos),
            light: sky([0, 0, 0]),
            bent: false,
          }
        : {
            mm: way.mm,
            f: way.f,
            light: way.opaque ?? sky(way.n ?? [0, 0, 0]),
            bent: way.bounces > 0,
            opaque: way.opaque,
          };
    });
  const g = composeLit(list, parts, {
    wall: WALL,
    infill: INFILL,
    around: sky([0, 0, 0]),
    cut: edges ? seen.length === LAYERS : true,
  });
  return {
    rgb: g.color.map((v, c) => v + g.through[c] * base[c]) as RGB,
    list,
    far,
  };
}
