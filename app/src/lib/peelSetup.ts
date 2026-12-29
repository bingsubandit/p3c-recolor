// The peeled 3D view (U.23) draws the see-through parts; where it cannot, or is too slow, the view without it does.
import { GENERIC_LINE_WIDTH_MM, genericShared } from './genericOptics';
import type { SetFilament } from './filaments';
import type { PeelPrint } from './peelCompose';
import type { ProcessSettings } from './printers';

const PARAM =
  typeof location === 'undefined'
    ? null
    : new URLSearchParams(location.search).get('peel');

/** `?peel=0` draws as before, for comparing. */
export const PEEL_ON = PARAM !== '0';
/** `?peel`: the readout with its times and switches, and no way back on its own, so that any device can be timed. */
export const PEEL_DEBUG = PARAM !== null && PARAM !== '0';

/**
 * A picture that takes longer holds up the next input past 0.1 s, the limit under which a response still feels
 * immediate (Card, Robertson and Mackinlay 1991; Nielsen, "Response times").
 */
export const PEEL_SLOW_MS = 100;

/**
 * A renderer that rasterises on the processor, by the name it gives (SwiftShader, Mesa's llvmpipe and softpipe,
 * Windows' Basic Render Driver). One picture there was measured at 0.35 to 1.3 s, so peeling is not tried.
 */
export const softwareGl = (renderer: string): boolean =>
  /swiftshader|llvmpipe|softpipe|basic render/i.test(renderer);

/** The latest three pictures' times: slow when their median is, so that one hiccup does not decide. */
export function peelSlow(times: readonly number[]): boolean {
  return (
    times.length >= 3 &&
    times.slice(-3).filter((ms) => ms > PEEL_SLOW_MS).length >= 2
  );
}

/** Whether something here holds a see-through filament; without, the view without peeling draws and costs nothing. */
export function peelWanted(
  filaments: readonly Pick<SetFilament, 'slot' | 'transparency'>[],
  recipes: readonly { recipe: { slots: readonly number[] } }[],
  solid: readonly number[],
): boolean {
  const see = new Set(
    filaments.flatMap((f) => (f.transparency ? [f.slot] : [])),
  );
  return (
    solid.length > 0 ||
    recipes.some((a) => a.recipe.slots.some((s) => see.has(s)))
  );
}

/** What the peeled view needs besides the light model. */
export interface PeelSetup {
  /** the active set: which filaments are see-through */
  filaments: readonly SetFilament[];
  print: PeelPrint;
}

/** Sparse infill of the default process ("0.20mm CMYK"), for a printer whose template states none. */
const DEFAULT_INFILL = 0.05;

/** Walls and infill as the export prints them: the active printer's process. */
export function peelPrint(
  s: Pick<ProcessSettings, 'wallLoops' | 'settings'>,
): PeelPrint {
  const v: unknown = s.settings.sparse_infill_density;
  const pct = parseFloat(String(Array.isArray(v) ? v[0] : (v ?? '')));
  return {
    // the light model's convention: loops of the generic line width (3 x 0.4 = its 1.2 mm wall)
    wall: s.wallLoops
      ? s.wallLoops * GENERIC_LINE_WIDTH_MM
      : genericShared().depth,
    infill: Number.isFinite(pct) ? pct / 100 : DEFAULT_INFILL,
  };
}
