// ModelV2 helpers: conversion from the v1 model, cloning and JSON I/O (WS4).
import type { RGB } from '../../color';
import type { Model } from '../model';
import { modelFromJson } from '../model';
import modelJson from '../../../assets/model_cone.json';
import type { ModelJson } from '../model';
import type { BlackModel, BlackParams, InteriorModel, ModelV2 } from './types';

/** Black model used when none is set: the patch (existing behaviour). */
export const DEFAULT_BLACK_MODEL: BlackModel = 'patch';

/**
 * Wrap a v1 model: mirror interior, blackModel 'patch', g 0. The optics are copied unchanged, so this is the
 * same physics as v1 apart from the (reciprocal) estimator. Do not mix it with a model fitted under the v2
 * kernel (library families, plan 2.6).
 */
export function v1ToV2(m: Model): ModelV2 {
  return {
    family: 'v2',
    filaments: m.filaments.map((f) => ({
      mut: [...f.mut] as RGB,
      alb: [...f.alb] as RGB,
      g: 0,
    })),
    ri: m.ri,
    interior: { kind: 'mirror', rback: m.rback },
    layer: m.layer,
    depth: m.depth,
    blackModel: DEFAULT_BLACK_MODEL,
    ...(m.measuredBase
      ? { measuredBase: m.measuredBase.map((b) => [...b] as RGB) }
      : {}),
    ...(m.dark ? { dark: [...m.dark] } : {}),
    ...(m.white ? { white: [...m.white] } : {}),
  };
}

/**
 * Default deposit (mm per head visit, global per printer process) of the P3C: the mean of the print V G1 seed
 * fits (0.00412, project/calibration/post-V1/README.md). Used when a stored calibration has no deposit.
 */
export const DEFAULT_DEPOSIT = 0.0041;

export function cloneModelV2(m: ModelV2): ModelV2 {
  return {
    ...m,
    ...(Array.isArray(m.deposit) ? { deposit: [...m.deposit] } : {}),
    filaments: m.filaments.map((f) => ({
      mut: [...f.mut] as RGB,
      alb: [...f.alb] as RGB,
      ...(f.g !== undefined ? { g: f.g } : {}),
    })),
    interior: { ...m.interior },
    ...(m.black ? { black: { ...m.black } } : {}),
    ...(m.measuredBase
      ? { measuredBase: m.measuredBase.map((b) => [...b] as RGB) }
      : {}),
    ...(m.dark ? { dark: [...m.dark] } : {}),
    ...(m.white ? { white: [...m.white] } : {}),
  };
}

/** Serialised form, shaped like ModelJson (v1) plus the v2 terms. */
export interface ModelV2Json {
  family: 'v2';
  mut: number[][];
  albedo: number[][];
  g?: number[];
  ri: number;
  interior: InteriorModel;
  layer: number;
  depth: number;
  blackModel: BlackModel;
  black?: BlackParams;
  measuredBase?: number[][];
  dark?: number[];
  white?: number[];
  deposit?: number | number[];
  photons?: number;
}

export function modelV2ToJson(m: ModelV2): ModelV2Json {
  return {
    family: 'v2',
    mut: m.filaments.map((f) => [...f.mut]),
    albedo: m.filaments.map((f) => [...f.alb]),
    ...(m.filaments.some((f) => f.g !== undefined)
      ? { g: m.filaments.map((f) => f.g ?? 0) }
      : {}),
    ri: m.ri,
    interior: { ...m.interior },
    layer: m.layer,
    depth: m.depth,
    blackModel: m.blackModel,
    ...(m.black ? { black: { ...m.black } } : {}),
    ...(m.measuredBase
      ? { measuredBase: m.measuredBase.map((b) => [...b]) }
      : {}),
    ...(m.dark ? { dark: [...m.dark] } : {}),
    ...(m.white ? { white: [...m.white] } : {}),
    ...(m.deposit !== undefined
      ? {
          deposit: Array.isArray(m.deposit) ? [...m.deposit] : m.deposit,
        }
      : {}),
    ...(m.photons !== undefined ? { photons: m.photons } : {}),
  };
}

const isNum = (x: unknown): x is number =>
  typeof x === 'number' && Number.isFinite(x);
const isRgb = (x: unknown): x is number[] =>
  Array.isArray(x) && x.length === 3 && x.every(isNum);

/** Parse and validate a serialised ModelV2; throws on a malformed document. */
export function modelV2FromJson(j: ModelV2Json): ModelV2 {
  if (j?.family !== 'v2') throw new Error('not a v2 model');
  if (
    !Array.isArray(j.mut) ||
    !Array.isArray(j.albedo) ||
    j.mut.length !== j.albedo.length ||
    !j.mut.every(isRgb) ||
    !j.albedo.every(isRgb)
  )
    throw new Error('v2 model: bad mut / albedo');
  if (j.g !== undefined && (j.g.length !== j.mut.length || !j.g.every(isNum)))
    throw new Error('v2 model: bad g');
  if (![j.ri, j.layer, j.depth].every(isNum))
    throw new Error('v2 model: bad ri / layer / depth');
  if (j.blackModel !== 'patch' && j.blackModel !== 'physical')
    throw new Error('v2 model: bad blackModel');
  const it = j.interior;
  if (!((it?.kind === 'mirror' && isNum(it.rback)) || it?.kind === 'cavity'))
    throw new Error('v2 model: bad interior');
  if (j.blackModel === 'physical' && !j.black)
    throw new Error('v2 model: physical black model needs black terms');
  return {
    family: 'v2',
    filaments: j.mut.map((mu, i) => ({
      mut: [mu[0], mu[1], mu[2]] as RGB,
      alb: [j.albedo[i][0], j.albedo[i][1], j.albedo[i][2]] as RGB,
      ...(j.g ? { g: j.g[i] } : {}),
    })),
    ri: j.ri,
    interior: { ...it },
    layer: j.layer,
    depth: j.depth,
    blackModel: j.blackModel,
    ...(j.black ? { black: { ...j.black } } : {}),
    ...(j.measuredBase
      ? { measuredBase: j.measuredBase.map((b) => [b[0], b[1], b[2]] as RGB) }
      : {}),
    ...(j.dark ? { dark: [...j.dark] } : {}),
    ...(j.white ? { white: [...j.white] } : {}),
    ...(j.deposit !== undefined
      ? {
          deposit: Array.isArray(j.deposit) ? [...j.deposit] : j.deposit,
        }
      : {}),
    ...(j.photons !== undefined ? { photons: j.photons } : {}),
  };
}

/** rback of the shipped model, used only for the legacy view of a cavity-interior v2 model. */
const LEGACY_RBACK = modelFromJson(modelJson as ModelJson).rback;

/**
 * A v1-shaped view of a v2 model, for code that has not moved to ModelV2 yet (WS10). It is NOT equivalent:
 * the optics were fitted under the v2 kernel, and a cavity interior has no v1 counterpart (the shipped
 * rback stands in). Never feed it back into a fit or a library entry.
 */
export function v2ToV1View(m: ModelV2): Model {
  return {
    filaments: m.filaments.map((f) => ({
      mut: [...f.mut] as RGB,
      alb: [...f.alb] as RGB,
    })),
    rback: m.interior.kind === 'mirror' ? m.interior.rback : LEGACY_RBACK,
    ri: m.ri,
    layer: m.layer,
    depth: m.depth,
    ...(m.measuredBase
      ? { measuredBase: m.measuredBase.map((b) => [...b] as RGB) }
      : {}),
    ...(m.dark ? { dark: [...m.dark] } : {}),
    ...(m.white ? { white: [...m.white] } : {}),
  };
}
