// Optics of a see-through filament from what is published about its spool: the colour and, for some, the TD. One rule,
// without a clear / tinted switch. UNCALIBRATED: not checked on a print. The registered test (3C.2) keeps its own start,
// `transparentOptics`.
//
// Colour. A catalogue colour is a picture of a sample, not a transmittance. As in a flat-field correction it is read
// against a blank, the reading of a sample that absorbs nothing: the colour the database publishes for colourless clear
// plastic. T_c = lin_c / blank_c (at most 1: nothing amplifies) over one attenuation length L, and Beer-Lambert gives
// a_c = -ln T_c / L. So a colourless clear spool absorbs nothing, a pale one absorbs the channels it lacks, and a dark
// one (smoke) absorbs all three.
//
// TD. It is a published extinction, 14/TD (MU_OLD_RULE_NUM, the project's reading of TD), luminance-weighted: it says
// how much the plastic takes from the straight light, not whether by absorbing or scattering. The colour says the
// absorption a; the rest is scattering: mu_s = max(CLEAR_MUS, 14/TD - Y(a)). The level of a picture depends on light and
// backing as much as on the plastic, its hue hardly does, so where absorption and scattering floor already exceed the
// TD it is the level that gives way: with a = h + g (g = the part common to the channels) g = min(g, max(0, 14/TD -
// CLEAR_MUS - Y(h))). The hue h is kept, also where it alone exceeds the TD. At TD 100, the top of the published scale
// ("at least 100"), 14/TD is the scattering floor itself: no grey absorption. Without a TD the picture's own level is all
// there is, and only the floor scatters. A stated attenuation length is the user's own reading of the colour and is
// taken as it is, without the TD.
import { hexToLin, type RGB } from '../../color';
import { CLEAR_MUS, DEFAULT_ATTENUATION_MM, MIN_TINT_T } from './transparent';
import type { FilamentOpticsV2 } from './types';

/** The catalogue's colour of colourless clear plastic (OpenPrintTag's usual value for it). */
export const BLANK_HEX = '#e4e7e5';
const blank = hexToLin(BLANK_HEX);
/** Numerator of extinction = 14 / TD (as `MU_OLD_RULE_NUM` of filaments.ts, which cannot be imported here). */
const TD_EXTINCTION = 14;
/** Rec. 709 luminance weights of the linear channels. */
const Y: RGB = [0.2126, 0.7152, 0.0722];
const luminance = (v: readonly number[]) =>
  v.reduce((sum, x, c) => sum + Y[c] * x, 0);

export function spoolOptics(f: {
  /** absent: the blank */
  hex?: string;
  td?: number;
  attenuationMm?: number;
}): FilamentOpticsV2 {
  const own = f.attenuationMm !== undefined && f.attenuationMm > 0;
  const length = own ? f.attenuationMm! : DEFAULT_ATTENUATION_MM;
  const lin = f.hex ? hexToLin(f.hex) : blank;
  const mua = lin.map(
    (v, c) =>
      -Math.log(Math.min(1, Math.max(MIN_TINT_T, v / blank[c]))) / length,
  );
  let mus = CLEAR_MUS;
  if (!own && f.td !== undefined && f.td > 0) {
    const common = Math.min(...mua);
    const hue = mua.map((a) => a - common);
    const extinction = TD_EXTINCTION / f.td;
    const grey = Math.min(
      common,
      Math.max(0, extinction - CLEAR_MUS - luminance(hue)),
    );
    for (let c = 0; c < 3; c++) mua[c] = hue[c] + grey;
    mus = Math.max(CLEAR_MUS, extinction - luminance(mua));
  }
  const mut = mua.map((a) => a + mus) as RGB;
  return { mut, alb: mut.map((m) => mus / m) as RGB, g: 0 };
}
