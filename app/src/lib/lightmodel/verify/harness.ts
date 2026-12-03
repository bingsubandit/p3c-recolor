/**
 * Shared geometry description and runners for the verification suite. One `Case` is translated to both
 * kernels so they can be compared on identical physics.
 */
import { Rng, reflectSlope } from '../mc';
import { runKernel } from '../v2/kernel';
import type { Backing, KernelInput, ObsGeometry } from '../v2/types';

export type CaseBacking =
  | { kind: 'mirror'; r: number }
  | { kind: 'escape' }
  | { kind: 'lambert'; r: number }
  /** A solid filament behind the wall, 6 mm thick, then nothing (v1 `core`). */
  | { kind: 'core'; material: number };

export interface Case {
  name: string;
  /** Face angle to horizontal; 90 wall, 45 roof. Mode 'top' means flat top-down (v2 only). */
  mode: 'face' | 'top';
  theta: number;
  layer: number;
  depth: number;
  /** Sub-layer material per layer, bottom to top, and the upper z of each sub-layer. */
  fil: number[];
  zend: number[];
  mut: number[];
  alb: number[];
  g?: number[];
  ri: number;
  backing: CaseBacking;
  psi?: number;
  /** Woodcock majorant override for v2 (v1 has none). */
  mumax?: number;
}

export const CORE_THICKNESS = 6;

const v2Backing = (b: CaseBacking): Backing =>
  b.kind === 'core'
    ? {
        kind: 'solid',
        material: b.material,
        thickness: CORE_THICKNESS,
        then: { kind: 'escape' },
      }
    : b;

export const supportedByV1 = (c: Case) =>
  c.mode === 'face' &&
  c.theta > 0 &&
  c.backing.kind !== 'lambert' &&
  !c.g?.some((x) => x !== 0);

export function v1Run(c: Case, photons: number, seed: number): number {
  const b = c.backing;
  return reflectSlope(
    c.fil,
    c.zend,
    c.layer,
    c.depth,
    b.kind === 'core' ? b.material : -1,
    Float64Array.from(c.mut),
    Float64Array.from(c.alb),
    b.kind === 'mirror' ? b.r : 0,
    photons,
    new Rng(seed),
    c.ri,
    c.theta,
  );
}

export function v2Input(c: Case, photons: number, seed: number): KernelInput {
  const geometry: ObsGeometry = {
    mode: c.mode,
    theta: c.mode === 'top' ? 0 : c.theta,
    psi: c.psi ?? 0,
    depth: c.depth,
    layer: c.layer,
    backing: v2Backing(c.backing),
  };
  return {
    geometry,
    stack: { mat: Int32Array.from(c.fil), zend: Float64Array.from(c.zend) },
    materials: {
      mut: Float64Array.from(c.mut),
      alb: Float64Array.from(c.alb),
      g: Float64Array.from(c.g ?? c.mut.map(() => 0)),
    },
    ri: c.ri,
    photons,
    seed,
    ...(c.mumax === undefined ? {} : { mumax: c.mumax }),
  };
}

export const v2Run = (c: Case, photons: number, seed: number): number =>
  runKernel(v2Input(c, photons, seed)).value;

/** Homogeneous single-material slab (top-down unless `mode` says otherwise). */
export function slabCase(o: {
  name?: string;
  mode?: 'face' | 'top';
  theta?: number;
  depth: number;
  mut: number;
  alb: number;
  ri: number;
  backing: CaseBacking;
  psi?: number;
  g?: number;
  layer?: number;
  mumax?: number;
}): Case {
  const layer = o.layer ?? 0.2;
  const mode = o.mode ?? 'top';
  return {
    name:
      o.name ??
      `${mode} theta${o.theta ?? (mode === 'top' ? 0 : 90)} D${o.depth} mut${o.mut} a${o.alb} Ri${o.ri} ${o.backing.kind}`,
    mode,
    theta: o.theta ?? (mode === 'top' ? 0 : 90),
    layer,
    depth: o.depth,
    fil: [0],
    zend: [layer],
    mut: [o.mut],
    alb: [o.alb],
    g: o.g === undefined ? undefined : [o.g],
    ri: o.ri,
    backing: o.backing,
    psi: o.psi,
    mumax: o.mumax,
  };
}

/** Riser run w = layer / tan(theta) of a sloped face; 0 for a wall. */
export const riserRun = (theta: number, layer: number) =>
  theta >= 90 ? 0 : layer / Math.tan((theta * Math.PI) / 180);

/**
 * Smallest wall depth outside the "thin sloped wall" regime, where v1 and v2 disagree and which is right is
 * undefined (a staircase of thin slivers whose per-layer back planes overlap or leave gaps). Below the riser
 * run w the solid is disconnected slivers (any backing). With a mirror behind, the disagreement extends to
 * depths of the order of one layer height P plus w (measured, theta 60 and 75: v2 0.3047 vs v1 0.2690 at
 * D 0.16 mm; gap within noise from D about 0.2 to 0.3 mm; see knownIssues.test.ts). Walls (theta 90) are
 * unaffected.
 */
export const thinSlopedMinDepth = (
  theta: number,
  layer: number,
  mirror: boolean,
) => {
  const w = riserRun(theta, layer);
  if (w === 0) return 0;
  return mirror ? 2 * (w + layer) : 1.1 * w;
};

/** Random geometries from a fixed seed list. */
export function randomCase(seed: number): Case {
  const r = new Rng(seed);
  const u = (a: number, b: number) => a + (b - a) * r.random();
  const pick = <T,>(xs: T[]) => xs[Math.floor(r.random() * xs.length)];
  const nm = 1 + Math.floor(r.random() * 3);
  const layer = u(0.1, 0.3);
  const nsub = 1 + Math.floor(r.random() * 3);
  const zend = Array.from({ length: nsub }, (_, i) => (layer * (i + 1)) / nsub);
  const mut = Array.from({ length: nm }, () =>
    Math.exp(u(Math.log(8), Math.log(120))),
  );
  const alb = Array.from(
    { length: nm },
    () => 1 - Math.exp(u(Math.log(0.002), Math.log(0.6))),
  );
  const fil = zend.map(() => Math.floor(r.random() * nm));
  const bk = pick(['mirror', 'mirror1', 'escape', 'core']);
  const backing: CaseBacking =
    bk === 'mirror'
      ? { kind: 'mirror', r: u(0.3, 1) }
      : bk === 'mirror1'
        ? { kind: 'mirror', r: 1 }
        : bk === 'escape'
          ? { kind: 'escape' }
          : { kind: 'core', material: Math.floor(r.random() * nm) };
  const theta = pick([90, 90, 75, 60, 45, 35, 25]);
  // Excluded: thin sloped walls (see `thinSlopedMinDepth`). The draw is clipped to the first depth outside them.
  const bkind = backing.kind;
  const minDepth = thinSlopedMinDepth(theta, layer, bkind === 'mirror');
  const depth = Math.max(Math.exp(u(Math.log(0.1), Math.log(3))), minDepth);
  return {
    name: `random seed ${seed}: theta ${'x'}`,
    mode: 'face',
    theta,
    layer,
    depth,
    fil,
    zend,
    mut,
    alb,
    ri: pick([0, 0, 0.3, 0.6, u(0, 0.8)]),
    backing,
  };
}
