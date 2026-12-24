/**
 * Shared geometry description and runners for the verification suite. One `Case` is translated to both
 * kernels so they can be compared on identical physics.
 */
import { Rng, reflectSlope } from '../mc';
import { runKernel } from '../v2/kernel';
import { oracleStaircase } from './oracle';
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

/**
 * There is no excluded "thin sloped wall" regime any more (`thinSlopedMinDepth`, removed Dec 13). It existed because
 * v1 and the engine disagreed on a thin sloped wall with a mirror behind, and the disagreement was the mirror: v1 folds
 * the flight at the back plane of the layer where it ends, which is not reciprocal when the flight crosses the
 * underside of the next layer. Without a mirror the two kernels agree at every depth, also below the riser run w where
 * the layers are disconnected slivers (checked at theta 30, 60, 75, escape and filament-core backings, D / w = 0.6,
 * 1.02, 1.1, mu_t 10 and 40: every p above 0.01). A mirror behind a sloped face is compared with the independent oracle
 * (oracle.ts, geometric sawtooth mirror) instead of v1: `mirrorSloped`, `oracleRun`. That holds for a mirror at D < w
 * too, where part of each back tread is open to the air: both the engine and the oracle send a ray that meets it from
 * the air into the mirror (absorbed with 1 - r, else reflected in the air), not into the plastic.
 */
/** A sloped face with a mirror behind: the engine's geometric mirror is checked against the oracle, not against v1's fold. */
export const mirrorSloped = (c: Case) =>
  c.mode === 'face' && c.theta < 90 && c.backing.kind === 'mirror';

/** Oracle (geometric sawtooth mirror, adjoint walk) of a sloped mirror case. */
export function oracleRun(c: Case, photons: number, seed: number): number {
  if (!mirrorSloped(c) || c.backing.kind !== 'mirror')
    throw new Error('the oracle covers a sloped face with a mirror behind');
  return oracleStaircase({
    theta: c.theta,
    layer: c.layer,
    depth: c.depth,
    ri: c.ri,
    rback: c.backing.r,
    backing: 'sawtooth',
    direction: 'adjoint',
    mut: c.fil.map((k) => c.mut[k]),
    alb: c.fil.map((k) => c.alb[k]),
    zend: c.zend,
    photons,
    seed,
  }).value;
}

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
    Math.exp(u(Math.log(1), Math.log(120))),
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
  const depth = Math.exp(u(Math.log(0.1), Math.log(3)));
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
