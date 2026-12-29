// Filament sets: the list of filaments the user prints with (any count), their roles derived from color
// (white = lightest high-albedo, black = darkest opaque), default optics from hex + TD for sets without a
// calibration, and the recipe tables built from them. Every set is estimated the same way (generic optics from
// hex + TD); the tables of the two factory sets are pre-baked (shippedTables.ts).
import { CHECKER_DARK_R } from './checker';
import {
  ESTIMATE_SEED,
  genericShared,
  PREBAKED_PHOTONS,
} from './genericOptics';
import { defaultWorkerCount } from './workers';
import { deltaE00, hexToLab, hexToLin, type RGB } from './color';
import {
  bakeTable,
  defaultPhotons,
  CALIBRATED_PHOTONS,
  type BakeRunOptions,
  type RecipeSpec,
  type RecipeTable,
  type BakeOptions,
} from './lightmodel/bake';
import {
  invertChannel,
  planRecipes,
  type Model,
  type RecipePlan,
} from './lightmodel/model';
import { invertFilamentEngine } from './lightmodel/engineInvert';
import { BAKE_TARGET_DE00 } from './lightmodel/photonBudget';
import { filamentOpaque } from './lightmodel/v2/opacity';
import { spoolOptics } from './lightmodel/v2/spoolTint';
import { transparentOptics } from './lightmodel/v2/transparent';
import { BUILTIN_PUBLISHED } from './publishedFilaments';
import { displayWhiteLevel, WHITE_LEVEL } from './whiteLevel';
import { type Roles, type Table, type TableRecipe } from './optimizer';

export interface FilamentTransparency {
  kind: 'clear' | 'tinted';
  attenuationMm?: number;
}
export const TD_SOURCES = ['openprinttag', 'filamentcolors'] as const;
export type TdSource = (typeof TD_SOURCES)[number];
/** A stored value as a TD source; anything this version does not know is dropped. */
export const parseTdSource = (x: unknown): TdSource | undefined =>
  TD_SOURCES.find((s) => s === x);

export interface SetFilament {
  /** 1-based physical slot (= position in the set) */
  slot: number;
  /**
   * Explicit library id stamped by earlier versions at the first calibration; fits are matched by the filament key
   * (brand, line, colour, material: userState/identity.ts) now, and an id is only read to find an older fit.
   */
  id?: string;
  brand?: string;
  name: string;
  /** short label for recipe text (optional; derived from the name when absent) */
  abbr?: string;
  hex: string;
  /** transmission distance in mm (Bambu/HueForge TD); sets the default translucency */
  td?: number;
  /**
   * Where `td` came from when it was taken from a database entry (absent: typed by the user or built in). Only
   * shown next to the TD: it takes no part in a filament's identity, in matching calibrations or in deciding
   * whether anything must be recomputed.
   */
  tdSource?: TdSource;
  /**
   * `td` is the top of filamentcolors.xyz's 0-100 scale: the real value is at least this, not measured. Display only,
   * like `tdSource`.
   */
  tdAtLeast?: boolean;
  /** material type ('PLA', 'PETG', ...); stored for the filament picker and later the export preset. No effect on predictions. */
  material?: string;
  /**
   * See-through kind and attenuation length (mm) set in the custom filament editor. Stored input only (like
   * palette transparency): the optics still come from hex + TD or the calibration.
   */
  transparency?: FilamentTransparency;
  /**
   * For calibration only: printed on the card (as a reference strip and in the card's own mixes) but never part of
   * a model's recipe. Absent: the filament is used in mixes.
   */
  calibrationOnly?: boolean;
  /** optional fitted optics (per channel r,g,b); overrides the hex/TD default for this filament */
  optics?: { mut: RGB; alb: RGB };
}
export interface FilamentSet {
  id: string;
  name: string;
  filaments: SetFilament[];
  builtin?: boolean;
}

/** The unbranded CMYKW set a new user starts with. */
export const DEFAULT_SET_ID = 'cmykw-generic';
/**
 * The set the app shipped with before (BUILTIN_SET). Its calibration keeps the storage slot it had then, and stored
 * data names it by this id.
 */
export const LEGACY_SET_ID = 'cmykw';
/** Reference TD (mm): assumed when a filament has no published TD; also the UI placeholder. */
export const DEFAULT_TD = 2.5;
/** Pre-calibration extinction prior (research/precalibration-prior.md): mu_t = MU_A (TD/DEFAULT_TD)^-MU_TD_POW (MU_TMAX_OFF - t_max)^-MU_TMAX_POW. */
export const MU_A = 3.06;
export const MU_TD_POW = 0.4;
export const MU_TMAX_POW = 0.375;
export const MU_TMAX_OFF = 1.02;
export const MU_MAX = 250;
/** TD assumed for the dark-filament floor when the TD is missing. */
export const DARK_FLOOR_TD = 2.15;
/** Numerator of the old grey extinction rule 14/TD: the dark floor and the clear-filament cap of `muPrior`. */
export const MU_OLD_RULE_NUM = 14;
/** Centre (mm) of the transition of `muPrior` from the hex/TD prior to the old rule 14/TD (clear / very translucent, unvalidated). */
export const CLEAR_TD_OVERRIDE = 10;
/**
 * Half-width of that transition as a factor on TD: the weight of the old rule rises linearly in ln TD from 0 at
 * CLEAR_TD_OVERRIDE / CLEAR_TD_BAND (8 mm, just above the largest TD of the Prusa fitting set, 7.6 mm) to 1 at
 * CLEAR_TD_OVERRIDE * CLEAR_TD_BAND (12.5 mm). An assumption, no data selects it
 * (project/research/s4a-td-continuity-prereg-2026-12-16.md).
 */
export const CLEAR_TD_BAND = 1.25;
/** Floor of the albedo-inversion target (white-normalised linear), so a near-black hex stays invertible. */
export const TARGET_FLOOR = 0.02;
/** Albedo a filament without optics starts from before its inversion. */
export const ALBEDO_INIT = 0.9;
/** Defaults of `modelFromSet` when the caller gives none: photons and bisection iterations of the albedo inversion. */
export const ESTIMATE_INVERT_PHOTONS = 3000;
export const ESTIMATE_INVERT_ITERS = 14;
export { WHITE_LEVEL };
/** The mixed-slot/recipe limits we support: Bambu Studio mixes up to this many components per slot. */
export const MAX_COMPONENTS = 3;
export const DARK_L_MAX = 25;
/**
 * Half-width (L*) of the transition of the dark floor around DARK_L_MAX: the weight of the floor falls linearly in L*
 * from 1 at DARK_L_MAX - DARK_L_BAND to 0 at DARK_L_MAX + DARK_L_BAND. An assumption (about two just-noticeable
 * differences; the boundary is a rounded value and a published hex is a screen rendering), no data selects it:
 * project/research/s4b-dark-l-continuity-prereg-2026-12-16.md.
 */
export const DARK_L_BAND = 5;
const WHITE_L_MIN = 70;
const WHITE_C_MAX = 25;

export interface FilamentRole {
  L: number;
  chroma: number;
  isLightest: boolean;
  isDarkest: boolean;
  /** the opaque dark filament (opaqueDarkIndex): calibration references and the v2 patch variant only */
  dark: boolean;
  /** white role (lightest, high L*, low chroma) */
  white: boolean;
}

/**
 * Index of the opaque dark filament (the darkest neutral one, L* < 25, and opaque by the opacity key of
 * lightmodel/v2/opacity.ts), or -1 when the set has none. A direct property check, not a user-set role. A reference
 * has to be neutral in every channel, so the chroma bound of the white role applies to it too: a saturated dark blue
 * is not a black.
 */
export function opaqueDarkIndex(fs: readonly SetFilament[]): number {
  if (fs.length < 2) return -1;
  const Ls = fs.map((f) => {
    const [L, a, b] = hexToLab(f.hex);
    return Math.hypot(a, b) <= WHITE_C_MAX ? L : Infinity;
  });
  const i = Ls.indexOf(Math.min(...Ls));
  return Ls[i] < DARK_L_MAX && filamentOpaque(fs[i]) ? i : -1;
}

/** True when the set has an opaque dark filament (a usable dark reference). */
export const hasOpaqueDark = (fs: readonly SetFilament[]): boolean =>
  opaqueDarkIndex(fs) >= 0;

/** 1-based slot of the set's opaque dark filament, or undefined. */
export function opaqueDarkSlot(set: FilamentSet): number | undefined {
  const i = opaqueDarkIndex(set.filaments);
  return i >= 0 ? set.filaments[i].slot : undefined;
}

/** Colour roles computed from the filament colours. */
export function filamentRoles(fs: readonly SetFilament[]): FilamentRole[] {
  const labs = fs.map((f) => hexToLab(f.hex));
  const Ls = labs.map((l) => l[0]);
  const maxL = Math.max(...Ls),
    minL = Math.min(...Ls);
  const lightest = Ls.indexOf(maxL),
    darkest = Ls.indexOf(minL);
  // white role: the lightest NON-see-through filament (a clear or tinted one is never a white reference)
  let whiteIdx = -1;
  fs.forEach((f, i) => {
    if (f.transparency || (whiteIdx >= 0 && Ls[i] <= Ls[whiteIdx])) return;
    whiteIdx = i;
  });
  const darkIdx = opaqueDarkIndex(fs);
  return fs.map((_, i) => {
    const chroma = Math.hypot(labs[i][1], labs[i][2]);
    const isLightest = fs.length > 1 && i === lightest;
    const isDarkest = fs.length > 1 && i === darkest;
    return {
      L: Ls[i],
      chroma,
      isLightest,
      isDarkest,
      dark: i === darkIdx,
      white: i === whiteIdx && Ls[i] >= WHITE_L_MIN && chroma <= WHITE_C_MAX,
    };
  });
}

/** Filaments a model recipe may use: all but the ones kept for calibration only. */
export const mixFilaments = (set: FilamentSet): SetFilament[] =>
  set.filaments.filter((f) => !f.calibrationOnly);

/**
 * Slots of the colourless clear filaments that no opaque colour is given by itself; none when nothing else is
 * left to mix (a set of clear filaments only).
 */
export function clearOnlyByHand(set: FilamentSet): number[] {
  const usable = mixFilaments(set);
  const clear = usable.filter((f) => f.transparency?.kind === 'clear');
  return clear.length < usable.length ? clear.map((f) => f.slot) : [];
}

/**
 * 1-based slot that stands in for an unmapped colour in an export: the white role when it may be used in mixes, else
 * the usable filament nearest to the colour (`hex`, the part's own colour) by dE00, see-through ones only when there
 * is no other. Without a colour: the first of them.
 */
export function fallbackSlot(
  set: FilamentSet | undefined,
  hex?: string,
): number {
  if (!set) return 1;
  const usable = mixFilaments(set);
  const w = setRoles(set).white;
  if (w !== undefined && usable.some((f) => f.slot === w)) return w;
  const opaque = usable.filter((x) => filamentOpaque(x));
  const from = opaque.length ? opaque : usable;
  if (hex === undefined) return from[0]?.slot ?? 1;
  const target = hexToLab(hex);
  const d = from.map((f) => deltaE00(hexToLab(f.hex), target));
  return from[d.indexOf(Math.min(...d))]?.slot ?? 1;
}

/** 1-based slot roles for the optimizer table. */
export function setRoles(set: FilamentSet): Roles {
  const r = filamentRoles(set.filaments);
  const dark = set.filaments.filter((_, i) => r[i].dark).map((f) => f.slot);
  const wi = r.findIndex((x) => x.white);
  return { dark, ...(wi >= 0 ? { white: set.filaments[wi].slot } : {}) };
}

/** Words a product name starts with that say nothing about the colour ("PLA Basic Jade White"). */
const GENERIC_WORDS = new Set([
  'pla',
  'petg',
  'abs',
  'asa',
  'tpu',
  'pc',
  'basic',
  'matte',
  'silk',
  'plus',
  'pro',
  'lite',
  'filament',
  'standard',
  'metal',
  'sparkle',
  'galaxy',
  'marble',
  'translucent',
]);
const COLOUR_WORDS = new Set([
  'black',
  'white',
  'red',
  'green',
  'blue',
  'yellow',
  'orange',
  'purple',
  'pink',
  'brown',
  'grey',
  'gray',
  'cyan',
  'magenta',
  'clear',
  'natural',
  'gold',
  'silver',
]);

/**
 * The word that names the filament in recipe text: the first word of the name, letters and digits only; when
 * the name starts with a generic word (PLA, Basic, Matte ...) the colour word of the rest ("PLA Basic Jade
 * White" is White), else its first word.
 */
const firstWord = (f: SetFilament) => {
  const words = f.name
    .replace(/[^A-Za-z0-9 ]/g, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!words.length) return '';
  if (!GENERIC_WORDS.has(words[0].toLowerCase())) return words[0];
  const rest = words.filter((w) => !GENERIC_WORDS.has(w.toLowerCase()));
  if (!rest.length) return words[0];
  return (
    [...rest].reverse().find((w) => COLOUR_WORDS.has(w.toLowerCase())) ??
    rest[0]
  );
};

/**
 * Short unique labels, readable at a glance: the explicit abbreviation if the filament has one, else the
 * initial of its name (K for black, the usual CMYK letter). When initials collide (two blues, a clear
 * next to a cyan) the colliding filaments get the shortest name prefix that tells them apart (Bl, Br; Cl),
 * and only identical names fall back to a number.
 */
export function abbreviations(fs: readonly SetFilament[]): string[] {
  const base = fs.map((f, i) => {
    const a = f.abbr?.trim();
    if (a) return a;
    if (/\bblack\b/i.test(f.name)) return 'K';
    return (firstWord(f)[0] ?? String(i + 1)).toUpperCase();
  });
  const auto = fs.map((f) => !f.abbr?.trim() && firstWord(f).length > 1);
  const out = [...base];
  const clash = (i: number) =>
    base.some((b, j) => j !== i && b.toLowerCase() === base[i].toLowerCase());
  const group = fs.map((_, i) => i).filter((i) => auto[i] && clash(i));
  if (group.length) {
    const fixed = new Set(
      base.filter((_, i) => !group.includes(i)).map((b) => b.toLowerCase()),
    );
    const longest = Math.max(...group.map((i) => firstWord(fs[i]).length));
    for (let len = 2; len <= longest; len++) {
      const labels = group.map((i) => {
        const w = firstWord(fs[i]);
        return w[0].toUpperCase() + w.slice(1, len).toLowerCase();
      });
      const low = labels.map((l) => l.toLowerCase());
      if (new Set(low).size === low.length && !low.some((l) => fixed.has(l))) {
        group.forEach((i, k) => (out[i] = labels[k]));
        break;
      }
    }
  }
  const used = new Set<string>();
  return out.map((a) => {
    let u = a,
      k = 2;
    while (used.has(u)) u = a + k++;
    used.add(u);
    return u;
  });
}

/** Re-number slots 1..n. */
export function normalizeSet(set: FilamentSet): FilamentSet {
  return {
    ...set,
    filaments: set.filaments.map((f, i) => ({ ...f, slot: i + 1 })),
  };
}

/**
 * The filaments the app shipped with before every user got the unbranded set: kept for the browsers that used them
 * (defaultSets.ts) and for the benchmarks, sims and tests that are about these spools.
 */
export const BUILTIN_SET: FilamentSet = {
  id: LEGACY_SET_ID,
  name: 'CMYKW (Cyan, Magenta, Yellow, Black, White)',
  builtin: true,
  filaments: [
    ['Cyan', 'C', 'Snapmaker'],
    ['Magenta', 'M', 'Snapmaker'],
    ['Yellow', 'Y', 'Snapmaker'],
    ['Black', 'K', 'Overture'],
    ['White', 'W', 'Bambu'],
  ].map(([name, abbr, brand], i) => ({
    slot: i + 1,
    brand,
    name,
    abbr,
    hex: BUILTIN_PUBLISHED[i].hex!,
    ...(BUILTIN_PUBLISHED[i].td !== undefined
      ? { td: BUILTIN_PUBLISHED[i].td }
      : {}),
  })),
};

/** The unbranded CMYKW set: typical process colours, no brand, no TD. */
export const GENERIC_SET: FilamentSet = mk(DEFAULT_SET_ID, 'CMYKW', [
  ['Cyan', '#0086D6'],
  ['Magenta', '#EC008C'],
  ['Yellow', '#F4EE2A'],
  ['Black', '#000000'],
  ['White', '#FFFFFF'],
]);

/** Presets: only the filament lists (no optics claims); colors are typical process-color hexes. */
export const PRESETS: FilamentSet[] = [
  GENERIC_SET,
  mk('cmy', 'CMY', [
    ['Cyan', '#0086D6'],
    ['Magenta', '#EC008C'],
    ['Yellow', '#F4EE2A'],
  ]),
  mk('cmyw', 'CMY + White', [
    ['Cyan', '#0086D6'],
    ['Magenta', '#EC008C'],
    ['Yellow', '#F4EE2A'],
    ['White', '#FFFFFF'],
  ]),
  mk('rgbw', 'RGB + White', [
    ['Red', '#D32F2F'],
    ['Green', '#2E9E4F'],
    ['Blue', '#1F4FBF'],
    ['White', '#FFFFFF'],
  ]),
  mk('cmykw-extra', 'CMYKW + Orange, Green', [
    ['Cyan', '#0086D6'],
    ['Magenta', '#EC008C'],
    ['Yellow', '#F4EE2A'],
    ['Black', '#000000'],
    ['White', '#FFFFFF'],
    ['Orange', '#F2811D'],
    ['Green', '#2E9E4F'],
  ]),
];
function mk(id: string, name: string, fs: [string, string][]): FilamentSet {
  return {
    id,
    name,
    filaments: fs.map(([n, hex], i) => ({ slot: i + 1, name: n, hex })),
  };
}

export const isHex = (s: string): boolean => /^#[0-9a-fA-F]{6}$/.test(s);

/** Human-readable problems of a set (empty = valid); `physicalSlots` is the printer's limit. */
export function validateSet(
  set: FilamentSet,
  physicalSlots?: number,
): string[] {
  const out: string[] = [];
  const n = set.filaments.length;
  if (n < 1) out.push('Add at least one filament.');
  if (physicalSlots !== undefined && n > physicalSlots)
    out.push(
      `${n} filaments do not fit the printer's ${physicalSlots} slots; remove some or choose another printer profile.`,
    );
  if (n && !mixFilaments(set).length)
    out.push('At least one filament has to be used in mixes.');
  set.filaments.forEach((f, i) => {
    if (!isHex(f.hex)) out.push(`Filament ${i + 1}: invalid colour.`);
    if (!f.name.trim()) out.push(`Filament ${i + 1}: name is empty.`);
    if (f.td !== undefined && !(f.td > 0))
      out.push(`Filament ${i + 1}: TD must be positive.`);
    if (
      f.transparency?.attenuationMm !== undefined &&
      !(f.transparency.attenuationMm > 0)
    )
      out.push(`Filament ${i + 1}: attenuation must be positive.`);
  });
  return out;
}

// ---- optics ---------------------------------------------------------------------------------------

const GENERIC = genericShared();

/**
 * Grey extinction (1/mm) prior from published data: hex and TD (mm). t_max is the brightest linear sRGB
 * channel of the hex (a near-full-scale channel means a strong scatterer even when the TD is high).
 */
export function muPrior(
  hex: string,
  td: number | undefined,
  opts: MuPriorOptions = {},
): number {
  return muPriorAt(Math.max(...hexToLin(hex)), hexToLab(hex)[0], td, opts);
}

/** Opt-in switches of the prior for benchmark comparators; the default is the production prior. */
export interface MuPriorOptions {
  /** false skips the dark floor (the estimate without it); default true */
  darkFloor?: boolean;
}

/** `muPrior` from the brightest linear channel `tmax` and the lightness `lstar` of the hex (exposed for the tests). */
export function muPriorAt(
  tmax: number,
  lstar: number,
  td: number | undefined,
  opts: MuPriorOptions = {},
): number {
  const tdOk = td !== undefined && td > 0;
  const mu0 =
    MU_A *
    Math.pow((tdOk ? td : DEFAULT_TD) / DEFAULT_TD, -MU_TD_POW) *
    Math.pow(MU_TMAX_OFF - tmax, -MU_TMAX_POW);
  let mu = mu0;
  // TD meters saturate for near-black filaments: keep the old 14/TD as a floor, fading out geometrically in L*
  // over [DARK_L_MAX - BAND, DARK_L_MAX + BAND] (continuous and monotone in L*; bit-identical outside)
  if (opts.darkFloor !== false && lstar < DARK_L_MAX + DARK_L_BAND) {
    const floored = Math.max(
      mu0,
      MU_OLD_RULE_NUM / (tdOk ? td : DARK_FLOOR_TD),
    );
    if (lstar <= DARK_L_MAX - DARK_L_BAND) mu = floored;
    else {
      const w = (lstar - (DARK_L_MAX - DARK_L_BAND)) / (2 * DARK_L_BAND);
      mu = Math.exp((1 - w) * Math.log(floored) + w * Math.log(mu0));
    }
  }
  // clear / very translucent filaments (unvalidated): go over to the old, more transparent rule, geometrically in
  // ln TD over [OVERRIDE / BAND, OVERRIDE * BAND] (continuous and monotone in TD; bit-identical outside)
  if (tdOk && td > CLEAR_TD_OVERRIDE / CLEAR_TD_BAND) {
    const old = Math.min(mu, MU_OLD_RULE_NUM / td);
    if (td >= CLEAR_TD_OVERRIDE * CLEAR_TD_BAND) mu = old;
    else {
      const w =
        Math.log(td / (CLEAR_TD_OVERRIDE / CLEAR_TD_BAND)) /
        (2 * Math.log(CLEAR_TD_BAND));
      mu = Math.exp((1 - w) * Math.log(mu) + w * Math.log(old));
    }
  }
  return Math.min(MU_MAX, mu);
}

/** The start of a see-through filament in the app's estimates (project/decisions.md, G1). */
export const APP_TRANSPARENT_INIT = 'C';
/**
 * What the stored-estimate and table-cache keys name for a set with a see-through filament: the start of its optics and
 * the geometry of its mixes (hollow, over white and over the dark tone). A new value estimates those sets again.
 */
export const SEE_THROUGH_ESTIMATE = 'C hollow';
/** Whether a set's estimate depends on see-through: it has such a filament. */
export const hasSeeThroughEstimate = (
  filaments: readonly Pick<SetFilament, 'transparency'>[],
): boolean => filaments.some((f) => f.transparency);

export interface ModelFromSetOptions {
  /**
   * kernel of the albedo inversion (default 'engine': the kernel that bakes the 90-degree column, planned photons per
   * filament to `mcTarget`). 'v1' is the former inversion (v1 kernel, `photons` per simulation), kept for measurement.
   */
  kernel?: 'engine' | 'v1';
  /** noise target of the engine inversion, dE00 (default BAKE_TARGET_DE00) */
  mcTarget?: number;
  /** photons per simulation of the v1 inversion (default 3000), or a fixed photon count of the engine inversion */
  photons?: number;
  /** bisection iterations of the albedo inversion */
  iters?: number;
  /** MC seed of the bake (default 7): inversion and bake then see the same noise */
  seed?: number;
  /** shared (non-filament) terms to use instead of the shipped ones: reflection, depth, layer, ... */
  shared?: Pick<Model, 'rback' | 'ri' | 'layer' | 'depth'>;
  /** measured base colors (white-normalised linear) of filaments that carry `optics`; default from hex */
  bases?: (RGB | undefined)[];
  /** prior options (benchmark comparators only; default: the production prior) */
  prior?: MuPriorOptions;
  /**
   * Start of a filament that has `transparency` and no `optics`. 'C' (what the app's estimates pass,
   * `APP_TRANSPARENT_INIT`): `spoolOptics` (colour against the blank, grey level from the TD). 'A' and 'B' (default) are
   * the two starts of the registered see-through test: 'A' is `transparentOptics` (Beer-Lambert tint from the hex,
   * nothing for clear, TD unused), 'B' is `muPrior` grey extinction and the albedo inversion of a solid wall, which
   * cannot hold a tint at a high TD. Every other filament is unaffected.
   */
  transparentInit?: 'A' | 'B' | 'C';
}

/** The colour a filament's albedo is inverted to: its hex on the model's scale. */
const targetBase = (hex: string): RGB =>
  hexToLin(hex).map((v) => Math.max(TARGET_FLOOR, v * WHITE_LEVEL)) as RGB;

/**
 * A model's `measuredBase` for these filaments, without building the model: the stored base of a filament with optics,
 * else its target.
 */
export const measuredBases = (
  filaments: readonly Pick<SetFilament, 'hex' | 'optics'>[],
  bases?: readonly (RGB | undefined)[],
): RGB[] =>
  filaments.map((f, i) =>
    f.optics && bases?.[i] ? bases[i]! : targetBase(f.hex),
  );

/**
 * Light model for a set: a generator that yields (done, total) after every inverted channel so callers
 * can keep the UI responsive. Filaments with `optics` keep them; others get grey mu_t = muPrior(hex, TD) and a
 * per-channel albedo inverted so a solo wall matches the hex (white-normalised). Roles are set from the
 * colors. Predictions from this model are uncalibrated.
 */
function* modelSteps(
  set: FilamentSet,
  opts: ModelFromSetOptions,
): Generator<[number, number], Model> {
  const kernel = opts.kernel ?? 'engine';
  const photons = opts.photons ?? ESTIMATE_INVERT_PHOTONS;
  const iters = opts.iters ?? ESTIMATE_INVERT_ITERS;
  const seed = opts.seed ?? ESTIMATE_SEED;
  const n = set.filaments.length;
  const roles = filamentRoles(set.filaments);
  // filaments started from a see-through prior (options A and C): see ModelFromSetOptions.transparentInit
  const prior = set.filaments.map((f) => {
    const t = f.optics ? undefined : f.transparency;
    if (!t) return undefined;
    if (opts.transparentInit === 'C')
      return spoolOptics({
        hex: f.hex,
        td: f.td,
        attenuationMm: t.attenuationMm,
      });
    return opts.transparentInit === 'A'
      ? transparentOptics(
          { kind: t.kind, attenuationMm: t.attenuationMm },
          f.hex,
        )
      : undefined;
  });
  const model: Model = {
    filaments: set.filaments.map((f, i) => ({
      mut: prior[i]
        ? [...prior[i]!.mut]
        : f.optics
          ? [...f.optics.mut]
          : (Array(3).fill(muPrior(f.hex, f.td, opts.prior)) as RGB),
      alb: prior[i]
        ? [...prior[i]!.alb]
        : f.optics
          ? [...f.optics.alb]
          : ([ALBEDO_INIT, ALBEDO_INIT, ALBEDO_INIT] as RGB),
    })),
    rback: opts.shared?.rback ?? GENERIC.rback,
    ri: opts.shared?.ri ?? GENERIC.ri,
    layer: opts.shared?.layer ?? GENERIC.layer,
    depth: opts.shared?.depth ?? GENERIC.depth,
    dark: roles.flatMap((r, i) => (r.dark ? [i] : [])),
    white: roles.flatMap((r, i) => (r.white ? [i] : [])),
  };
  const base = measuredBases(set.filaments, opts.bases);
  const todo =
    set.filaments.filter((f, i) => !f.optics && !prior[i]).length * 3;
  let done = 0;
  for (let i = 0; i < n; i++) {
    const f = set.filaments[i];
    if (f.optics || prior[i]) continue;
    const target = targetBase(f.hex);
    if (kernel === 'engine') {
      const r = invertFilamentEngine(model, i, target, {
        seed,
        iters,
        mcTarget: opts.mcTarget,
        photons: opts.photons,
      });
      model.filaments[i].alb = r.alb;
      for (let c = 0; c < 3; c++) yield [++done, todo];
      continue;
    }
    for (let c = 0; c < 3; c++) {
      model.filaments[i].alb[c] = invertChannel(
        model,
        i,
        c,
        target[c],
        photons,
        seed + c,
        iters,
      );
      yield [++done, todo];
    }
  }
  model.measuredBase = base;
  return model;
}

/** Synchronous model for a set (tests, calibration fallback). */
export function modelFromSet(
  set: FilamentSet,
  opts: ModelFromSetOptions = {},
): Model {
  const it = modelSteps(set, opts);
  for (;;) {
    const r = it.next();
    if (r.done) return r.value;
  }
}

/** Same, yielding to the event loop after every channel and reporting progress. */
export async function modelFromSetAsync(
  set: FilamentSet,
  opts: ModelFromSetOptions & {
    onProgress?: (done: number, total: number) => void;
    signal?: AbortSignal;
  } = {},
): Promise<Model> {
  const it = modelSteps(set, opts);
  for (;;) {
    if (opts.signal?.aborted) throw new DOMException('aborted', 'AbortError');
    const r = it.next();
    if (r.done) return r.value;
    opts.onProgress?.(r.value[0], r.value[1]);
    await new Promise((res) => setTimeout(res, 0));
  }
}

/** Table metadata (filaments, roles) for a set. */
export function tableMeta(
  set: FilamentSet,
): Pick<Table, 'filaments' | 'roles'> {
  const ab = abbreviations(set.filaments);
  return {
    filaments: set.filaments.map((f, i) => ({
      slot: f.slot,
      name: f.name,
      hex: f.hex,
      abbr: ab[i],
    })),
    roles: setRoles(set),
  };
}

// ---- tables ---------------------------------------------------------------------------------------

/** Bake cost: cpu-seconds per recipe per 1000 photons (4 angles x 3 channels; measured in node/V8). */
export const CPU_S_PER_RECIPE_KPHOTON = 0.0507;
export const estimateBakeSeconds = (
  recipes: number,
  photons: number,
  workers: number,
): number =>
  (recipes * (photons / 1000) * CPU_S_PER_RECIPE_KPHOTON) /
  Math.max(1, workers);

/** Photons that give about `targetSeconds` of wall time for `recipes` recipes, clamped to [2000, 6000]. */
export function photonsForTime(
  recipes: number,
  workers: number,
  targetSeconds = 90,
): number {
  const k =
    (targetSeconds * Math.max(1, workers)) /
    (Math.max(1, recipes) * CPU_S_PER_RECIPE_KPHOTON);
  return Math.round(Math.min(6000, Math.max(2000, k * 1000)) / 100) * 100;
}
export { defaultPhotons, CALIBRATED_PHOTONS };

export function recipePlanFor(
  set: FilamentSet,
  maxComponents = MAX_COMPONENTS,
): RecipePlan {
  return planRecipes(set.filaments.length, maxComponents);
}

/**
 * Instant stand-in table: linear mixing of the hex colors (no light transport), same recipe grid.
 * Good enough to preview and pick colors right away; "Rebuild color table" replaces it.
 * The values are on the predictions' scale (white = `level`), like a baked table; the benchmark's comparator
 * arms pass 1 and keep the plain linear mix.
 */
export function quickTable(
  set: FilamentSet,
  maxComponents = MAX_COMPONENTS,
  level = displayWhiteLevel(),
): Table {
  const plan = recipePlanFor(set, maxComponents);
  const lins = set.filaments.map((f) => hexToLin(f.hex));
  const recipes: TableRecipe[] = plan.specs.map((s) => {
    const lin: number[] = [0, 0, 0];
    s.comps.forEach((c, i) => {
      for (let k = 0; k < 3; k++) lin[k] += s.ratios[i] * lins[c][k] * level;
    });
    return {
      c: s.comps.map((x) => x + 1),
      r: s.ratios.map((x) => Math.round(x * 1e4) / 1e4),
      lin: [lin, lin, lin, lin],
    };
  });
  return {
    version: `quick estimate (linear mix of hex colours, ${recipes.length} recipes)`,
    ...tableMeta(set),
    uncalibrated: true,
    angles_deg: [90, 60, 30, 10],
    recipes,
  };
}

/** Fixed photons of the v1 slope columns (60, 30, 10 degrees) of an estimate table: the budget of the shipped table. */
export const ESTIMATE_SLOPE_PHOTONS = PREBAKED_PHOTONS;

/**
 * Cost of the estimate table, for the "about X on this device" hint. One recipe costs its three v1 slope
 * columns (a recipe of four angles costs CPU_S_PER_RECIPE_KPHOTON per 1000 photons, so three of them 3/4 of it, at
 * ESTIMATE_SLOPE_PHOTONS) plus its planned engine 90-degree column, whose cost per recipe is one number that depends on
 * the noise target and the entries, not on the device. That number is calibrated on the measured cold CMYKW bakes
 * (project/research/s1-estimate-mc-results-2026-12-16.md): wall seconds on 2 cores with 1 and 2 workers, on 4 cores
 * with 3 and 4. Wall time is work / workers, so each measurement gives a work estimate seconds x workers; the four
 * differ (the devices differ), and their geometric mean (the centre of the ratio scale) is the calibrated work of the
 * reference table. The engine cost per recipe is that work minus the slope work, divided by the recipes. Against
 * the four measurements the model is within 30 % (tests), which is what an "about" hint needs.
 */
export const ESTIMATE_COLD_BAKES: readonly {
  cores: number;
  workers: number;
  seconds: number;
}[] = [
  { cores: 2, workers: 1, seconds: 335 },
  { cores: 2, workers: 2, seconds: 180 },
  { cores: 4, workers: 3, seconds: 175 },
  { cores: 4, workers: 4, seconds: 123 },
];
/** Recipes of the measured table: 5 filaments, up to 3 components (planRecipes(5)). */
export const ESTIMATE_COLD_BAKE_RECIPES = 1905;
/** cpu-seconds of the three v1 slope columns of one recipe at ESTIMATE_SLOPE_PHOTONS */
export const ESTIMATE_SLOPE_CPU_S =
  0.75 * (ESTIMATE_SLOPE_PHOTONS / 1000) * CPU_S_PER_RECIPE_KPHOTON;
const coldWork = Math.exp(
  ESTIMATE_COLD_BAKES.reduce((a, m) => a + Math.log(m.seconds * m.workers), 0) /
    ESTIMATE_COLD_BAKES.length,
);
/** cpu-seconds of the planned engine 90-degree column of one recipe (calibrated on the cold bakes, see above) */
export const ESTIMATE_ENGINE_CPU_S = Math.max(
  0,
  coldWork / ESTIMATE_COLD_BAKE_RECIPES - ESTIMATE_SLOPE_CPU_S,
);
/** Wall seconds of the estimate table of `recipes` recipes on `workers` workers. */
export const estimateTableSeconds = (
  recipes: number,
  workers: number,
): number =>
  (recipes * (ESTIMATE_SLOPE_CPU_S + ESTIMATE_ENGINE_CPU_S)) /
  Math.max(1, workers);

export interface BuildTableOptions extends Pick<
  BakeRunOptions,
  'workers' | 'onProgress' | 'signal'
> {
  /** a fixed work budget: photons of every simulation of the estimate (test hook). Absent: the engine work is planned to `mcTarget`, the v1 slopes use ESTIMATE_SLOPE_PHOTONS (recipes of calibrated filaments only: photonsForTime) */
  photons?: number;
  /** test hook: bake the calibrated-only recipes of a partly estimated set at the v1 90-degree column (the fixture of the old scheme) */
  legacyCalibrated90?: boolean;
  /** photons of the v1 slope columns of the estimated recipes (default ESTIMATE_SLOPE_PHOTONS; ablations of the benchmark) */
  slopePhotons?: number;
  /** bake only these recipes (default: the set's whole plan); the benchmark bakes the recipes of a piece */
  specs?: RecipeSpec[];
  maxComponents?: number;
  /** progress of the optics preparation (done, total channels) */
  onOptics?: (done: number, total: number) => void;
  /** Monte Carlo seed of the optics inversion and the bake (default ESTIMATE_SEED) */
  seed?: number;
  /** noise target (dE00 sd per entry) of the engine inversion and of the 90-degree column (default BAKE_TARGET_DE00) */
  mcTarget?: number;
  /** model override (e.g. a fitted calibration model); default: modelFromSet */
  model?: Model;
  /** shared terms / measured bases for the default model (see ModelFromSetOptions) */
  modelOptions?: Pick<ModelFromSetOptions, 'shared' | 'bases' | 'prior'>;
  /** label the table as baked from default optics even with a model (no calibrated filament in it) */
  uncalibrated?: boolean;
  /**
   * 0-based slots to re-bake: only recipes that contain one of them are baked and merged into `base`
   * (the table in effect), the other recipes keep their entries.
   */
  onlySlots?: number[];
  base?: Table;
}
export interface BuiltTable {
  table: Table;
  model: Model;
  plan: RecipePlan;
}

/**
 * How a set's see-through filaments are baked (BakeOptions.seeThrough): the same for a table built from the set's
 * optics and for one baked right after a fit. No see-through filament: no `comps`, and the bake is the opaque one.
 */
export const seeThroughBake = (
  set: Pick<FilamentSet, 'filaments'>,
): NonNullable<BakeOptions['seeThrough']> => ({
  comps: set.filaments.flatMap((f, i) => (f.transparency ? [i] : [])),
  darkR: CHECKER_DARK_R,
});

/** Bake the recipe table for a set from its (default or given) optics in the browser's worker pool. */
export async function buildSetTable(
  set: FilamentSet,
  opts: BuildTableOptions = {},
): Promise<BuiltTable> {
  const plan = recipePlanFor(set, opts.maxComponents);
  const workers = opts.workers ?? defaultWorkerCount();
  // An estimated filament is one without its own optics (hex + TD). Wherever the optics are not given
  // as a model, every estimated filament is inverted on the engine and every recipe that contains one has its 90-degree
  // column baked on the engine, both planned to BAKE_TARGET_DE00 per entry, and its v1 slope columns at fixed photons:
  // nothing of an estimated entry depends on the number of workers, and `composeModel` (the current model of a set
  // before any fit) inverts with the same kernel, target and seed, so the model and the table agree. Recipes of
  // calibrated filaments only keep the former v1 route and rule (photonsForTime): a fully calibrated set is unchanged.
  const estimated = set.filaments.map((f) => !f.optics);
  const hasEstimated = !opts.model && estimated.some(Boolean);
  // an explicit `photons` is a fixed work budget (the `?calphotons` end-to-end hook, tests): inversion, 90-degree
  // column and estimated slopes all use it. Without it the engine work is planned to the noise target.
  const fixed = hasEstimated ? opts.photons : undefined;
  const slopePhotons = opts.slopePhotons ?? fixed ?? ESTIMATE_SLOPE_PHOTONS;
  // a set of calibrated filaments only bakes at the fixed CALIBRATED_PHOTONS (no device dependence); a set with an
  // uncalibrated filament keeps the former time rule for its calibrated-only recipes
  const calPhotons =
    opts.photons ??
    (estimated.some(Boolean)
      ? photonsForTime(plan.count, workers)
      : CALIBRATED_PHOTONS);
  const photons = hasEstimated ? slopePhotons : calPhotons;
  const mcTarget = opts.mcTarget ?? BAKE_TARGET_DE00;
  const seed = opts.seed ?? ESTIMATE_SEED;
  const engine90 = fixed !== undefined ? { photons: fixed } : { mcTarget };
  // the calibrated group's 90-degree column is on the engine too (Monte Carlo noise on the calibrated route): the v1 kernel
  // at CALIBRATED_PHOTONS left that column with a median sd of about 3.6 dE00, and the optimizer chooses on it. Same
  // planning as the fit path (`bakeTable` with `engine90`); its slope columns stay on v1 at `calPhotons`. This holds for
  // a partly estimated set too; `legacyCalibrated90` is the test opt-out.
  const calEngine90 = opts.legacyCalibrated90
    ? undefined
    : opts.photons !== undefined
      ? { photons: opts.photons }
      : { mcTarget };
  const model =
    opts.model ??
    (await modelFromSetAsync(set, {
      transparentInit: APP_TRANSPARENT_INIT,
      ...opts.modelOptions,
      ...engine90,
      seed,
      onProgress: opts.onOptics,
      signal: opts.signal,
    }));
  const only = opts.onlySlots?.length && opts.base ? opts.onlySlots : null;
  const wanted = (opts.specs ?? plan.specs).filter(
    (sp) => !only || sp.comps.some((c) => only.includes(c)),
  );
  const onEngine = (sp: RecipeSpec) =>
    hasEstimated && sp.comps.some((c) => estimated[c]);
  const groups = [
    { idx: [] as number[], engine: true },
    { idx: [] as number[], engine: false },
  ];
  wanted.forEach((sp, i) => groups[onEngine(sp) ? 0 : 1].idx.push(i));
  const out: TableRecipe[] = new Array(wanted.length);
  let rt: RecipeTable | null = only ? (opts.base ?? null) : null;
  let before = 0;
  let merged: RecipeTable | undefined = opts.base;
  for (const g of groups) {
    if (!g.idx.length) continue;
    const offset = before;
    rt = await bakeTable(model, {
      specs: g.idx.map((i) => wanted[i]),
      ...(only ? { onlySlot: only[0], base: merged } : {}),
      photons: g.engine ? slopePhotons : calPhotons,
      ...(g.engine
        ? { engine90 }
        : calEngine90
          ? { engine90: calEngine90 }
          : {}),
      seed,
      workers,
      seeThrough: seeThroughBake(set),
      onProgress: (d) => opts.onProgress?.(offset + d, wanted.length),
      signal: opts.signal,
    });
    before += g.idx.length;
    if (only) merged = rt;
    else
      rt.recipes.forEach((r, k) => {
        out[g.idx[k]] = r;
      });
  }
  if (!rt) throw new Error('buildSetTable: no recipe to bake');
  const stamp = new Date().toISOString().slice(0, 10);
  const calibrated =
    !opts.uncalibrated && (!!opts.model || set.filaments.some((f) => f.optics));
  const engineCount = groups[0].idx.length;
  const route = hasEstimated
    ? `engine 90 deg to ${mcTarget} dE00, slopes ${slopePhotons} photons${engineCount < wanted.length ? `, calibrated-only recipes ${calPhotons} photons` : ''}`
    : `${calPhotons} photons${calEngine90 ? `, 90 deg on the engine ${opts.photons !== undefined ? `at ${opts.photons} photons` : `to ${mcTarget} dE00`}` : ''}`;
  const table: Table = {
    version: `${stamp} ${calibrated ? 'custom optics' : 'uncalibrated optics from hex/TD'} (${route}, ${plan.count} recipes${only ? `, slot${only.length > 1 ? 's' : ''} ${only.map((x) => x + 1).join(', ')} re-baked` : ''})`,
    ...tableMeta(set),
    ...(calibrated ? {} : { uncalibrated: true }),
    prediction: {
      source: calibrated
        ? 'calibration'
        : 'generic estimate (hex + TD, generic shared optics)',
      solver:
        'Monte Carlo wall-slice light model: albedo inversion per channel, recipe bake',
      seed,
      photons,
      ...(opts.photons === undefined && (hasEstimated || calEngine90)
        ? { mcTargetDE00: mcTarget }
        : {}),
      recipes: plan.count,
    },
    angles_deg: rt.angles_deg,
    recipes: only ? rt.recipes : out,
  };
  return { table, model, plan };
}
