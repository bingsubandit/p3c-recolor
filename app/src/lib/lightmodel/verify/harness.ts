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
