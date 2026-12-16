// Albedo inversion of a filament on the engine (stage 2, S1). The estimate route used to invert on the v1 kernel and
// bake on the engine's neighbour; the inversion and the 90-degree bake now share one kernel (a solo wall must
// reproduce its target on the kernel that bakes it; project/decisions.md, "Engine re-bake").
//
// Per filament, three channels: a bisection of the albedo of the solo wall (monotone in the albedo; common random
// numbers: every probe reseeds with seed + channel, the seed the bake gives that channel). With a fixed photon count
// the bisection runs once. Planned (default): a first bisection at the pilot photons finds the albedos, a pilot of the
// solo wall measures its Monte Carlo sd, `photonsFor` turns it into the photons that bring it to the target (the rule
// of the bake, photonBudget.ts), and a second bisection at those photons, bracketed around the first answer, gives the
// albedo. The photons depend on the filament only, never on the device.
import type { RGB } from '../color';
import { engineChannel, engineModel, engineObs, engineRgb } from './engine';
import { ENGINE_PILOT } from './bakeCore';
import type { Model } from './model';
import { ALBEDO_BRACKET_HI } from './model';
import { BAKE_TARGET_DE00, mcSdDE00, photonsFor } from './photonBudget';

export interface EngineInvertOptions {
  /** fixed photons of every probe; absent = planned from the pilot to `mcTarget` */
  photons?: number;
  mcTarget?: number;
  maxPhotons?: number;
  /** bisection iterations of the first (or only) pass */
  iters?: number;
  /** MC seed (probe of channel c uses seed + c) */
  seed: number;
}

/** bisection of a monotone `f(albedo)` towards `target` on [0, ALBEDO_BRACKET_HI], geometric in 1 - albedo above 0 */
function bisect(
  f: (a: number) => number,
  target: number,
  iters: number,
  guess?: number,
): number {
  let lo = 0;
  let hi = ALBEDO_BRACKET_HI;
  let n = iters;
  if (guess !== undefined && guess > 0 && guess < 0.99999) {
    const u = 1 - guess;
    const a = Math.max(0, 1 - 3 * u);
    const b = Math.min(ALBEDO_BRACKET_HI, 1 - u / 3);
    if (f(a) < target && f(b) >= target) {
      lo = a;
      hi = b;
      n = Math.min(iters, 9);
    }
  }
  for (let it = 0; it < n; it++) {
    const mid = lo > 0 ? 1 - Math.sqrt((1 - lo) * (1 - hi)) : (lo + hi) / 2;
    if (f(mid) < target) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/**
 * The albedo of filament `fi` (its three channels) whose solo wall reflects `target` on the engine. Returns the albedo
 * and the photons of the final pass.
 */
export function invertFilamentEngine(
  model: Model,
  fi: number,
  target: RGB,
  opt: EngineInvertOptions,
): { alb: RGB; photons: number } {
  const m2 = engineModel(model);
  const obs = engineObs(m2, [fi], [1]);
  const iters = opt.iters ?? 14;
  const probe =
    (ch: number, photons: number) =>
    (a: number) => {
      m2.filaments[fi].alb[ch] = a;
      return engineChannel(m2, obs, ch, photons, opt.seed).value;
    };
  const pass = (photons: number, guess?: RGB): RGB => {
    const out: RGB = [0, 0, 0];
    for (let c = 0; c < 3; c++) {
      out[c] = bisect(probe(c, photons), target[c], iters, guess?.[c]);
      m2.filaments[fi].alb[c] = out[c];
    }
    return out;
  };
  if (opt.photons !== undefined)
    return { alb: pass(opt.photons), photons: opt.photons };
  const first = pass(ENGINE_PILOT);
  const p = engineRgb(m2, obs, ENGINE_PILOT, opt.seed);
  const n = photonsFor(
    mcSdDE00(p.value, p.variance),
    ENGINE_PILOT,
    opt.mcTarget ?? BAKE_TARGET_DE00,
    { min: ENGINE_PILOT, max: opt.maxPhotons ?? 200000 },
  );
  if (n <= ENGINE_PILOT) return { alb: first, photons: ENGINE_PILOT };
  return { alb: pass(n, first), photons: n };
}
