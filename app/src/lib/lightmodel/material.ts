// 1A M0: the immutable, hashed material snapshot (stage 1 plan section 4). It stores mu_t and albedo per filament
// plus provenance; mu_a = mu_t (1 - albedo) and mu_s = mu_t albedo are derived, never stored. Conversions to and
// from the v1 `Model` and the engine's `ModelV2` are exact copies of the doubles, and refuse (throw) what the
// snapshot cannot carry, instead of dropping it silently.
import type { RGB } from '../color';
import type { Model } from './model';
import type { ModelV2 } from './v2/types';

export type V3 = readonly [number, number, number];

export interface MaterialProvenance {
  kind: 'estimate' | 'user-fit' | 'historical';
  estimatorSpec?: number;
  fitId?: string;
  inputs: { hex: string; td: number | null; tdAssumed: boolean };
}
export interface MaterialEntry {
  logicalId: string;
  muT: V3;
  albedo: V3;
  provenance: MaterialProvenance;
}
/** Process geometry the optics were calibrated for (layer height, wall depth), versioned. */
export interface ProcessCore {
  version: 'process-v1';
  layerMm: number;
  depthMm: number;
}
export const SNAPSHOT_SCHEMA = 'material-v1';
export const CONVENTIONS = {
  /** Fresnel internal diffuse reflectance of the surface with index `ri`; `rback` closes the hollow interior */
  interface: 'fresnel-ri-rback-v1',
  /** face angle to the horizontal in degrees, 90 = vertical wall */
  angular: 'deg-from-horizontal-v1',
  /** linear RGB reflectance, white-normalised */
  observable: 'linear-rgb-reflectance-v1',
  backing: 'hollow-rback-v1',
  units: { muT: '1/mm' },
} as const;

export interface MaterialSnapshot {
  readonly schema: typeof SNAPSHOT_SCHEMA;
  /** sha256 of the canonical body (everything but provenance, so equal optics share an id: plan D6) */
  readonly id: string;
  readonly materials: readonly MaterialEntry[];
  readonly shared: { readonly ri: number; readonly rback: number };
  readonly process: ProcessCore;
  readonly conventions: typeof CONVENTIONS;
  /** v1 model metadata carried for exact round trips; not optics, not part of the id */
  readonly meta?: {
    readonly measuredBase?: readonly V3[];
    readonly dark?: readonly number[];
    readonly white?: readonly number[];
  };
}

/** mu_a = mu_t (1 - albedo), derived. */
export function muA(e: MaterialEntry): V3 {
  return [0, 1, 2].map((c) => e.muT[c] * (1 - e.albedo[c])) as unknown as V3;
}
/** mu_s = mu_t albedo, derived. */
export function muS(e: MaterialEntry): V3 {
  return [0, 1, 2].map((c) => e.muT[c] * e.albedo[c]) as unknown as V3;
}

function deepFreeze<T>(o: T): T {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const v of Object.values(o as object)) deepFreeze(v);
  }
  return o;
}

/** JSON with sorted keys; -0 prints as 0 and non-finite numbers are refused earlier. */
export function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`;
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v);
}

/** Synchronous sha256 (hex) of a string, so the id can be computed in workers and tests alike. */
export function sha256Hex(text: string): string {
  const K = new Uint32Array(64);
  for (let i = 0, n = 2; i < 64; n++) {
    let prime = true;
    for (let d = 2; d * d <= n; d++) if (n % d === 0) prime = false;
    if (prime) K[i++] = Math.floor((n ** (1 / 3) % 1) * 2 ** 32);
  }
  const H = new Uint32Array(8);
  for (let i = 0, n = 2; i < 8; n++) {
    let prime = true;
    for (let d = 2; d * d <= n; d++) if (n % d === 0) prime = false;
    if (prime) H[i++] = Math.floor((n ** 0.5 % 1) * 2 ** 32);
  }
  const bytes = new TextEncoder().encode(text);
  const padded = new Uint8Array((((bytes.length + 8) >> 6) + 1) << 6);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const dv = new DataView(padded.buffer);
  dv.setUint32(padded.length - 8, Math.floor((bytes.length * 8) / 2 ** 32));
  dv.setUint32(padded.length - 4, (bytes.length * 8) >>> 0);
  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const t1 = (h + S1 + ((e & f) ^ (~e & g)) + K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const t2 = (S0 + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + t1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) >>> 0;
    }
    [a, b, c, d, e, f, g, h].forEach((x, i) => (H[i] = (H[i] + x) >>> 0));
  }
  return Array.from(H, (x) => x.toString(16).padStart(8, '0')).join('');
}

function finite(x: number, what: string): number {
  if (!Number.isFinite(x))
    throw new Error(`material snapshot: ${what} is not finite`);
  return x;
}
const v3 = (a: ArrayLike<number>, what: string): V3 =>
  [finite(a[0], what), finite(a[1], what), finite(a[2], what)] as const;

/** Build a frozen snapshot with its id from the parts. */
export function makeSnapshot(parts: {
  materials: readonly MaterialEntry[];
  shared: { ri: number; rback: number };
  process: { layerMm: number; depthMm: number };
  meta?: MaterialSnapshot['meta'];
}): MaterialSnapshot {
  const materials = parts.materials.map((m) => ({
    logicalId: m.logicalId,
    muT: v3(m.muT, 'muT'),
    albedo: v3(m.albedo, 'albedo'),
    provenance: JSON.parse(JSON.stringify(m.provenance)),
  }));
  const shared = {
    ri: finite(parts.shared.ri, 'ri'),
    rback: finite(parts.shared.rback, 'rback'),
  };
  const process: ProcessCore = {
    version: 'process-v1',
    layerMm: finite(parts.process.layerMm, 'layerMm'),
    depthMm: finite(parts.process.depthMm, 'depthMm'),
  };
  const body = {
    schema: SNAPSHOT_SCHEMA,
    materials: materials.map(({ logicalId, muT, albedo }) => ({
      logicalId,
      muT,
      albedo,
    })),
    shared,
    process,
    conventions: CONVENTIONS,
  };
  return deepFreeze({
    schema: SNAPSHOT_SCHEMA,
    id: sha256Hex(canonicalJson(body)),
    materials,
    shared,
    process,
    conventions: CONVENTIONS,
    ...(parts.meta ? { meta: JSON.parse(JSON.stringify(parts.meta)) } : {}),
  } as MaterialSnapshot);
}

/** v1 Model -> snapshot. Provenance applies to every filament (a callback gives it per filament). */
export function snapshotFromModel(
  m: Model,
  prov: MaterialProvenance | ((i: number) => MaterialProvenance),
  ids?: readonly string[],
): MaterialSnapshot {
  return makeSnapshot({
    materials: m.filaments.map((f, i) => ({
      logicalId: ids?.[i] ?? `f${i}`,
      muT: v3(f.mut, 'muT'),
      albedo: v3(f.alb, 'albedo'),
      provenance: typeof prov === 'function' ? prov(i) : prov,
    })),
    shared: { ri: m.ri, rback: m.rback },
    process: { layerMm: m.layer, depthMm: m.depth },
    meta: {
      ...(m.measuredBase
        ? { measuredBase: m.measuredBase.map((b) => v3(b, 'measuredBase')) }
        : {}),
      ...(m.dark ? { dark: [...m.dark] } : {}),
      ...(m.white ? { white: [...m.white] } : {}),
    },
  });
}

/** Snapshot -> v1 Model (a fresh, mutable copy of the same doubles). */
export function modelFromSnapshot(s: MaterialSnapshot): Model {
  return {
    filaments: s.materials.map((e) => ({
      mut: [...e.muT] as RGB,
      alb: [...e.albedo] as RGB,
    })),
    rback: s.shared.rback,
    ri: s.shared.ri,
    layer: s.process.layerMm,
    depth: s.process.depthMm,
    ...(s.meta?.measuredBase
      ? { measuredBase: s.meta.measuredBase.map((b) => [...b] as RGB) }
      : {}),
    ...(s.meta?.dark ? { dark: [...s.meta.dark] } : {}),
    ...(s.meta?.white ? { white: [...s.meta.white] } : {}),
  };
}

/**
 * ModelV2 -> snapshot. Only the plain-wall engine configuration fits (mirror interior, no black patch, no deposit,
 * g = 0, no interface reflectances); anything else throws, never a silent drop.
 */
export function snapshotFromModelV2(
  m: ModelV2,
  prov: MaterialProvenance | ((i: number) => MaterialProvenance),
  ids?: readonly string[],
): MaterialSnapshot {
  const bad: string[] = [];
  if (m.interior.kind !== 'mirror') bad.push(`interior ${m.interior.kind}`);
  if (m.blackModel !== 'physical')
    bad.push(`blackModel ${m.blackModel} (black patch)`);
  const b = m.black;
  if (b && (b.dK !== 0 || b.dC !== 0 || b.hW !== 0 || b.hC !== 0))
    bad.push('black parameters');
  const dep = m.deposit;
  if (
    dep !== undefined &&
    (Array.isArray(dep) ? dep.some((x) => x !== 0) : dep !== 0)
  )
    bad.push('deposit');
  for (const k of ['rLayer', 'rLoop', 'loopWidth'] as const)
    if (m[k]) bad.push(k);
  if (m.filaments.some((f) => f.g)) bad.push('g');
  if (bad.length)
    throw new Error(
      `material snapshot cannot carry this ModelV2: ${bad.join(', ')}`,
    );
  const rback = (m.interior as { rback: number }).rback;
  return makeSnapshot({
    materials: m.filaments.map((f, i) => ({
      logicalId: ids?.[i] ?? `f${i}`,
      muT: v3(f.mut, 'muT'),
      albedo: v3(f.alb, 'albedo'),
      provenance: typeof prov === 'function' ? prov(i) : prov,
    })),
    shared: { ri: m.ri, rback },
    process: { layerMm: m.layer, depthMm: m.depth },
    meta: {
      ...(m.measuredBase
        ? { measuredBase: m.measuredBase.map((x) => v3(x, 'measuredBase')) }
        : {}),
      ...(m.dark ? { dark: [...m.dark] } : {}),
      ...(m.white ? { white: [...m.white] } : {}),
    },
  });
}
