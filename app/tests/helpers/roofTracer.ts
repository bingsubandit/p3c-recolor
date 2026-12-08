/**
 * Independent reference for the staircase (face mode, theta < 90) kernel at albedo 0: a plain ray tracer of the
 * physical geometry, not sharing code with kernel.ts or cell2d.ts. With alb = 0 a photon never scatters, so the
 * value is geometry, exponential attenuation (every collision absorbs) and Fresnel branching: at every solid-to-void
 * face the ray reflects specularly about the face normal with probability ri (a riser or gap face flips ux, a layer
 * boundary flips uz) and otherwise leaves; void-to-solid entry is free. Both branches are followed exactly.
 *
 * Geometry (global x, z): layer j (z in [jP, (j+1)P)) holds the wall at depth d = x - j w in [0, D), a gap
 * [D, D + G), a far wall [D + G, D + G + D2), then an absorbing terminal; G < 0 means no cavity (terminal at D).
 * Camera rays start at the macro plane through (0, P) with the kernel's cone sampling and weight bn / c0.
 */
import { COSC, Rng } from '../../src/lib/lightmodel/mc';

export interface TracerInput {
  theta: number;
  psi: number;
  D: number;
  G: number;
  D2: number;
  mut: number;
  ri: number;
  n: number;
  seed: number;
  P?: number;
}

export function traceRoof(a: TracerInput): number {
  const P = a.P ?? 0.2;
  const w = P / Math.tan((a.theta * Math.PI) / 180);
  const L = Math.hypot(P, w);
  const nx = -P / L;
  const nz = w / L;
  const tx = w / L;
  const tz = P / L;
  const G = a.G < 0 ? 0 : a.G;
  const D2 = a.G < 0 ? 0 : a.D2;
  const edges = [0, a.D, a.D + G, a.D + G + D2];
  const SIN2 = 1 - COSC * COSC;
  const cps = Math.cos((a.psi * Math.PI) / 180);
  const sps = Math.sin((a.psi * Math.PI) / 180);
  const med = (x: number, z: number) => {
    const d = x - Math.floor(z / P) * w;
    if (d < 0) return 0;
    if (d < a.D) return 1;
    if (a.G < 0) return 2;
    if (d < a.D + G) return 0;
    if (d < a.D + G + D2) return 1;
    return 2;
  };
  const rng = new Rng(a.seed);
  let tot = 0;
  let norm = 0;
  const NUD = 1e-9;
  for (let it = 0; it < a.n; it++) {
    const s2 = SIN2 * rng.random();
    const c0 = Math.sqrt(1 - s2);
    const r0 = Math.sqrt(s2);
    const ph = 2 * Math.PI * rng.random();
    const at = r0 * Math.cos(ph);
    const bn = c0 * cps - at * sps;
    const bt = c0 * sps + at * cps;
    if (bn <= 1e-6) continue;
    const wgt = bn / c0;
    norm += wgt;
    const s0 = rng.random() * L;
    const stack: number[][] = [
      [
        tx * s0 + nx * 1e-4,
        P + tz * s0 + nz * 1e-4,
        -bn * nx + bt * tx,
        -bn * nz + bt * tz,
        wgt,
      ],
    ];
    while (stack.length) {
      let [x, z, ux, uz, wt] = stack.pop() as number[];
      for (let step = 0; step < 3000 && wt > 1e-7 * wgt; step++) {
        const j = Math.floor(z / P);
        let t = Infinity;
        let zFace = false;
        if (uz > 0) {
          t = ((j + 1) * P - z) / uz;
          zFace = true;
        } else if (uz < 0) {
          t = (j * P - z) / uz;
          zFace = true;
        }
        if (t < 0) t = 0;
        if (ux !== 0)
          for (const b of edges) {
            const tt = (j * w + b - x) / ux;
            if (tt > 1e-12 && tt < t) {
              t = tt;
              zFace = false;
            }
          }
        const xm = x + ux * t * 0.5;
        const zm = z + uz * t * 0.5;
        const before = med(xm, zm);
        if (before === 0) {
          const h = x * nx + (z - P) * nz;
          const dn = ux * nx + uz * nz;
          if (dn > 0 && (h >= 0 || -h / dn < t)) {
            tot += wt;
            break;
          }
        } else if (before === 1) wt *= Math.exp(-a.mut * t);
        x += ux * t;
        z += uz * t;
        const after = med(x + ux * NUD, z + uz * NUD);
        if (before === 1 && after === 0) {
          if (a.ri > 0) {
            if (a.ri < 1)
              stack.push([x + ux * NUD, z + uz * NUD, ux, uz, wt * (1 - a.ri)]);
            wt *= a.ri;
            if (zFace) uz = -uz;
            else ux = -ux;
          }
          x += ux * NUD;
          z += uz * NUD;
          continue;
        }
        if (after === 2) break;
        x += ux * NUD;
        z += uz * NUD;
      }
    }
  }
  return tot / norm;
}
