// Stage 3C job 1: the cells' predictor for the rehearsal and, later, the scorer (DRAFT, nothing frozen). The prediction of one
// observation (a coupon over W, over K, or backlit) by one cell of the 2 x 2 at given parameters, through the shipped model:
// `modelFromSet` with `transparentInit` A or B, `predictPart` with or without the refracting surface (Fresnel faces and the air
// gap), and for the backlit observation the diffuser terminal with the arrival and return window factors, exactly as
// `sims/s3c_hypotheses.sim.ts` `design()` computes T(r_d) (that function's body, kept in step; it stays in the sim because the
// sim is run by the Actions workflow as committed).
//
// Parametrisation of the absorption scale s (prereg 4.2): the clear filament: mu_a = s / DEFAULT_ATTENUATION_MM with the
// scattering floor CLEAR_MUS, given to `predictPart` as `optics` (the same composition `estimateClear` inverts), so the init
// of a cell does not matter for clear; the tinted filament: init A divides the attenuation length by s, init B multiplies TD
// (DEFAULT_TD) by s.
import type { RGB } from '../color';
import { DEFAULT_TD, modelFromSet, type SetFilament } from '../filaments';
import { engineModel } from '../lightmodel/engine';
import {
  adExitDistribution,
  adReturnExitDistribution,
} from '../lightmodel/v2/ad';
import { buildKernelInput } from '../lightmodel/v2/predict';
import {
  CLEAR_MUS,
  DEFAULT_ATTENUATION_MM,
  partObservation,
  predictPart,
} from '../lightmodel/v2/transparent';
import {
  arrivalWindowFactor,
  backlitT,
  effectiveDiffuser,
  returnWindowFactor,
} from '../lightmodel/v2/viewFactor';
import type { FilamentOpticsV2, ModelV2 } from '../lightmodel/v2/types';
import {
  cellHasSurface,
  cellInit,
  type CellParams,
  type DObs,
  type Predictor,
} from './s3cDecision';
import type { CellId } from './s3cCancel';

export interface CellRig {
  photons: number;
  seeds: number[];
  /** the window and mask of the rig, mm */
  aperture: { window: number; gap: number };
  /** diffuser reflectance per channel (measured in frame 4) */
  rd: RGB;
  clearHex: string;
  tealHex: string;
}
const R_PROBE = 0.5;

export function createCellPredictor(rig: CellRig): Predictor {
  const models = new Map<string, ModelV2>();
  const filament = (
    m: DObs['material'],
    init: 'A' | 'B',
    s: number,
  ): SetFilament => {
    if (m === 'clear')
      return {
        slot: 1,
        name: 'clear',
        hex: rig.clearHex,
        material: 'PETG',
        transparency: { kind: 'clear' },
      };
    return {
      slot: 1,
      name: 'teal',
      hex: rig.tealHex,
      material: 'PETG',
      ...(init === 'B' ? { td: DEFAULT_TD * s } : {}),
      transparency: {
        kind: 'tinted',
        attenuationMm:
          init === 'A' ? DEFAULT_ATTENUATION_MM / s : DEFAULT_ATTENUATION_MM,
      },
    };
  };
  const modelOf = (
    m: DObs['material'],
    init: 'A' | 'B',
    s: number,
  ): ModelV2 => {
    // the clear filament's optics are overridden, so its init is irrelevant: one model
    const i = m === 'clear' ? 'A' : init;
    const key = JSON.stringify([m, i, m === 'teal' ? s : 0]);
    if (!models.has(key))
      models.set(
        key,
        engineModel(
          modelFromSet(
            { id: 'h', name: 'h', filaments: [filament(m, i, s)] },
            { transparentInit: i },
          ),
        ),
      );
    return models.get(key)!;
  };
  const clearOptics = (s: number): FilamentOpticsV2 => {
    const mut = s / DEFAULT_ATTENUATION_MM + CLEAR_MUS;
    const alb = CLEAR_MUS / mut;
    return { mut: [mut, mut, mut], alb: [alb, alb, alb], g: 0 };
  };
  const cache = new Map<string, RGB>();
  return (cell: CellId, p: CellParams, o: DObs): RGB => {
    const key = JSON.stringify([cell, p, o.material, o.thicknessMm, o.bg]);
    const hit = cache.get(key);
    if (hit) return hit;
    const model = modelOf(o.material, cellInit(cell), p.s);
    const t = {
      kind: o.material === 'clear' ? ('clear' as const) : ('tinted' as const),
    };
    const surface =
      cellHasSurface(cell) && p.n !== null ? { n: p.n } : undefined;
    const optics = o.material === 'clear' ? clearOptics(p.s) : undefined;
    let out: RGB;
    if (o.bg !== 'T') {
      const v: RGB = [0, 0, 0];
      for (const seed of rig.seeds) {
        const r = predictPart(model, t, {
          photons: rig.photons,
          seed,
          slot: 1,
          thicknessMm: o.thicknessMm,
          background: o.bg === 'W' ? 'white' : 'black',
          ...(optics ? { optics } : {}),
          ...(surface ? { surface } : {}),
        });
        for (let c = 0; c < 3; c++) v[c] += r.value[c] / rig.seeds.length;
      }
      out = v;
    } else {
      out = backlit(model, t, o.thicknessMm, surface, optics, rig);
    }
    cache.set(key, out);
    return out;
  };
}

/** T per channel of a backlit part behind the reflecting diffuser (design(): T = Phi T_s / (1 - r_d F Phi_R R_s)). */
function backlit(
  model: ModelV2,
  t: { kind: 'clear' | 'tinted' },
  mm: number,
  surface: { n: number } | undefined,
  optics: FilamentOpticsV2 | undefined,
  rig: CellRig,
): RGB {
  const ap = effectiveDiffuser(R_PROBE, rig.aperture);
  const ts: RGB = [0, 0, 0];
  const rs: RGB = [0, 0, 0];
  for (const seed of rig.seeds.slice(0, 1)) {
    const pair = predictPart(model, t, {
      photons: rig.photons,
      seed,
      slot: 1,
      thicknessMm: mm,
      background: 'backlit',
      diffuser: { r: ap.r, specular: ap.specular },
      ...(optics ? { optics } : {}),
      ...(surface ? { surface } : {}),
    }).diffuser!;
    for (let c = 0; c < 3; c++) {
      ts[c] = pair.ts[c];
      rs[c] = pair.rs[c];
    }
  }
  const ob = partObservation(
    model,
    1,
    mm,
    'backlit',
    undefined,
    optics,
    surface,
    { r: 0 },
  );
  const out: RGB = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    const built = buildKernelInput(ob.model, ob.recipe, ob.geom, c, 1, 1).input;
    const input = surface ? { ...built, surface } : built;
    const reach = arrivalWindowFactor(adExitDistribution(input), rig.aperture);
    const reachReturn = returnWindowFactor(
      adReturnExitDistribution({
        ...input,
        geometry: {
          ...input.geometry,
          backing: { kind: 'diffuser', r: 0, specular: ap.specular },
        },
      }),
      rig.aperture,
    );
    const e = effectiveDiffuser(rig.rd[c], rig.aperture);
    const T = backlitT(ts[c], rs[c], rig.rd[c], e.f, reach, reachReturn);
    // a channel with no arrival at all has an empty exit distribution (0 / 0 in the window factor): its T is 0
    out[c] = Number.isFinite(T) ? T : 0;
  }
  return out;
}
