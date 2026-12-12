import tableJson from '../assets/recipes.json';
import {
  deltaE00,
  hexToLab,
  labToLin,
  linToHex,
  linToLab,
  type Lab,
  type RGB,
} from './color';
import type { ColorAssignment, Recipe } from './types';

export interface TableRecipe {
  c: number[];
  r: number[];
  lin: number[][];
  /** flat top, linear RGB (v2 bake only) */
  top_lin?: number[];
}
/** Which slots play the "black" (dark, opaque) and "white" roles; drives the black-in-colored-mixes rule. */
export interface Roles {
  /** opaque dark slots (1-based); only used to flag black+colour mixes (mixesBlackWithColour) and for the calibration references */
  dark: number[];
  /** lightest high-albedo slot, if any (1-based) */
  white?: number;
}
/** Roles of the built-in CMYKW table: slot 4 is black, slot 5 white. */
export const DEFAULT_ROLES: Roles = { dark: [4], white: 5 };
export interface TableFilament {
  slot: number;
  name: string;
  hex: string;
  /** short label used in recipe text; defaults to the CMYKW letters for legacy tables */
  abbr?: string;
}
export interface Table {
  version: string;
  filaments: TableFilament[];
  /** absent = DEFAULT_ROLES (the shipped CMYKW table) */
  roles?: Roles;
  /** true when the table was baked from default optics (hex/TD), not from a calibration */
  uncalibrated?: boolean;
  angles_deg: number[];
  recipes: TableRecipe[];
}
export const defaultTable = tableJson as unknown as Table;
/** Live bindings: they change when setTable() swaps in a calibrated table. */
export let table: Table = defaultTable;
export let TABLE_VERSION = table.version.trim();
export let FILAMENTS = table.filaments;
export const OUT_OF_REACH = 6;
let roles: Roles = DEFAULT_ROLES;
export const getRoles = (): Roles => roles;

/**
 * Thinnest sub-layer a mixed color may use, in mm (Maia, Dec 10). A component is used not at all or with
 * a sub-layer of at least this height, i.e. a per-layer fraction of 0 or >= MIN_SUBLAYER_MM / layer height
 * (12% at 0.2 mm, 20% at 0.12 mm). The same rule for every filament.
 *
 * Derivation: print V measured the deposit of a very thin film (G1 deposit 0.0036 mm, 95% upper bound
 * 0.0131 mm). 0.024 mm is the lowest film thickness at which that deposit uncertainty changes the predicted
 * color by at most 2 dE00, the photo resolution (repeat photos agree to 1.3 to 1.9 dE00,
 * data/measurements/README.md). The limiting case is M+K on flat tops. A cross-check with the 10%
 * precision limit of quantitation gives about 0.020 mm.
 */
export const MIN_SUBLAYER_MM = 0.024;
/** Process defaults of the bundled P3C template: 0.20 mm layers, sub-layer mixing on. */
export const DEFAULT_LAYER_HEIGHT_MM = 0.2;
const FRACTION_EPS = 1e-9;

/** Smallest allowed nonzero per-layer fraction at a layer height. */
export const minFractionAt = (layerHeightMm: number): number =>
  MIN_SUBLAYER_MM / layerHeightMm;

/**
 * Fractions Bambu Studio actually prints with sub-layer mode off: one common denominator q <= 10 with
 * integer parts p/q (the q with the smallest worst error, the smaller q on ties); a component rounded to
 * 0 parts is not printed (fraction 0), which makes the recipe infeasible.
 */
export function snapRatios(ratios: readonly number[]): number[] {
  let best: number[] = ratios.slice();
  let bestErr = Infinity;
  for (let q = 1; q <= 10; q++) {
    const p = ratios.map((r) => Math.round(r * q));
    const err = Math.max(...ratios.map((r, i) => Math.abs(p[i] / q - r)));
    if (err < bestErr - 1e-12) {
      bestErr = err;
      best = p.map((x) => x / q);
    }
  }
  return best;
}

let layerHeightMm = DEFAULT_LAYER_HEIGHT_MM;
let sublayerMixing = true;
export const getLayerHeightMm = (): number => layerHeightMm;
/** True when the print process mixes with sub-layers (Studio's enable_mixed_color_sublayer). */
export const getSublayerMixing = (): boolean => sublayerMixing;
/**
 * Set the print process the recipes are chosen for (layer height in mm, sub-layer mixing on or off).
 * Changes which recipes are feasible, so it bumps the table epoch and notifies the same subscribers as
 * setTable (notify = false from render code, which reads the epoch right after).
 */
export function setPrintProcess(
  layerMm: number,
  sublayer = true,
  notify = true,
): void {
  const h =
    Number.isFinite(layerMm) && layerMm > 0 ? layerMm : DEFAULT_LAYER_HEIGHT_MM;
  if (h === layerHeightMm && sublayer === sublayerMixing) return;
  layerHeightMm = h;
  sublayerMixing = sublayer;
  tableEpoch++;
  if (notify) for (const l of tableListeners) l();
}

/**
 * True when every component of the recipe prints with a sub-layer of at least MIN_SUBLAYER_MM in the
 * current process: the stored ratios with sub-layer mixing on, the p/q snapped ratios (which Studio
 * prints) with it off.
 */
export function recipeFeasible(
  recipe: Recipe,
  layerMm: number = layerHeightMm,
  sublayer: boolean = sublayerMixing,
): boolean {
  const min = minFractionAt(layerMm) - FRACTION_EPS;
  const f = sublayer ? recipe.ratios : snapRatios(recipe.ratios);
  return f.every((x) => x >= min);
}

interface Entry {
  recipe: Recipe;
  key: string;
  lin: RGB[];
  /** `lin` with the exact flat top in place of the lowest (10 deg) angle; absent for v1 tables (no top_lin) */
  linTop?: RGB[];
  lab90: Lab;
  black: number;
  colored: boolean;
}

const feasibleCache = new WeakMap<Entry, [number, boolean, boolean]>();
/** Entry passes the minimum sub-layer rule in the current process (cached per layer height and mode). */
function feasible(e: Entry): boolean {
  const c = feasibleCache.get(e);
  if (c && c[0] === layerHeightMm && c[1] === sublayerMixing) return c[2];
  const ok = recipeFeasible(e.recipe);
  feasibleCache.set(e, [layerHeightMm, sublayerMixing, ok]);
  return ok;
}

/** Stable identity of a recipe: physical slots and ratios. */
export const recipeKey = (r: Recipe): string =>
  r.slots.join('+') + '@' + r.ratios.map((x) => x.toFixed(4)).join('/');

/**
 * Hook for by-eye corrections (see corrections.ts): returns the Lab delta (observed - predicted at 90 deg)
 * for a recipe key, or undefined when the recipe is not corrected. Applied at every angle.
 */
let deltaHook: (key: string) => Lab | undefined = () => undefined;
export function setLabDeltaHook(
  fn: ((key: string) => Lab | undefined) | null,
): void {
  deltaHook = fn ?? (() => undefined);
}
const addDelta = (lab: Lab, d: Lab | undefined): Lab =>
  d ? [lab[0] + d[0], lab[1] + d[1], lab[2] + d[2]] : lab;

// angles descending in table (90..10); keep ascending arrays for interpolation
let angles: number[] = [];
let entries: Entry[] = [];
let byKey = new Map<string, Entry>();

function buildEntries(t: Table): void {
  roles = t.roles ?? DEFAULT_ROLES;
  angles = [...t.angles_deg].reverse();
  entries = t.recipes.map((r) => {
    const lin = [...r.lin].reverse() as RGB[];
    let black = 0;
    r.c.forEach((c, i) => {
      if (roles.dark.includes(c)) black += r.r[i];
    });
    const top = r.top_lin;
    const linTop =
      Array.isArray(top) && top.length === 3 && top.every(Number.isFinite)
        ? [top as RGB, ...lin.slice(1)]
        : undefined;
    return {
      recipe: { slots: r.c.slice(), ratios: r.r.slice() },
      key: recipeKey({ slots: r.c, ratios: r.r }),
      lin,
      linTop,
      lab90: linToLab(lin[lin.length - 1]),
      black,
      colored: r.c.some(
        (c: number) => !roles.dark.includes(c) && c !== roles.white,
      ),
    };
  });
  byKey = new Map(entries.map((e) => [e.key, e]));
}

let tableEpoch = 0;
const tableListeners = new Set<() => void>();
/** Increments every time the table is swapped (use with useSyncExternalStore). */
export const getTableEpoch = (): number => tableEpoch;
export function subscribeTable(fn: () => void): () => void {
  tableListeners.add(fn);
  return () => tableListeners.delete(fn);
}

/** Throws unless `t` looks like a recipe table with the same recipe set shape as the default. */
export function validateTable(t: unknown): asserts t is Table {
  const x = t as Partial<Table> | null;
  if (
    !x ||
    typeof x.version !== 'string' ||
    !Array.isArray(x.angles_deg) ||
    x.angles_deg.length < 2 ||
    !Array.isArray(x.recipes) ||
    x.recipes.length === 0
  )
    throw new Error('Not a recipe table');
  const n = x.angles_deg.length;
  for (const r of x.recipes) {
    if (
      !Array.isArray(r.c) ||
      !Array.isArray(r.r) ||
      r.c.length !== r.r.length ||
      !Array.isArray(r.lin) ||
      r.lin.length !== n ||
      r.lin.some((l) => !Array.isArray(l) || l.length !== 3)
    )
      throw new Error('Malformed recipe in table');
  }
}

/** Swap the recipe table used for predictions and optimization (rebuilds entries). */
export function setTable(t: Table): void {
  validateTable(t);
  table = t;
  TABLE_VERSION = t.version.trim();
  FILAMENTS = t.filaments ?? defaultTable.filaments;
  buildEntries(t);
  tableEpoch++;
  for (const l of tableListeners) l();
}
export const resetTable = (): void => setTable(defaultTable);
export const isDefaultTable = (): boolean => table === defaultTable;

buildEntries(defaultTable);

function interp(lin: RGB[], angleDeg: number): RGB {
  const a = Math.min(90, Math.max(10, angleDeg));
  let i = 0;
  while (i < angles.length - 2 && a > angles[i + 1]) i++;
  const t = (a - angles[i]) / (angles[i + 1] - angles[i]);
  const p = lin[i],
    q = lin[i + 1];
  return [
    p[0] + (q[0] - p[0]) * t,
    p[1] + (q[1] - p[1]) * t,
    p[2] + (q[2] - p[2]) * t,
  ];
}

export const recipeFromKey = (key: string): Recipe | undefined =>
  byKey.get(key)?.recipe;
export const hasRecipe = (r: Recipe): boolean => byKey.has(recipeKey(r));

const sameRecipe = (a: Recipe, b: Recipe) =>
  a.slots.length === b.slots.length &&
  a.slots.every(
    (s, i) => s === b.slots[i] && Math.abs(a.ratios[i] - b.ratios[i]) < 1e-6,
  );

function find(recipe: Recipe): Entry | undefined {
  const e = byKey.get(recipeKey(recipe));
  return e && sameRecipe(e.recipe, recipe)
    ? e
    : entries.find((x) => sameRecipe(x.recipe, recipe));
}

/** Uncorrected table prediction (linear sRGB) at a surface angle. */
export function basePredictedLin(recipe: Recipe, angleDeg: number): RGB {
  const e = find(recipe);
  if (!e) throw new Error('recipe not in table: ' + JSON.stringify(recipe));
  return angleLin(e.linTop ?? e.lin, angleDeg, roofWeight);
}

/** Effective Lab of an entry at 90 deg (observed correction applied). */
const effLab90 = (e: Entry): Lab => addDelta(e.lab90, deltaHook(e.key));

/** Effective (corrected) Lab at 90 deg for a recipe. */
export function recipeLab(recipe: Recipe): Lab {
  return linToLab(predictedLin(recipe, 90));
}

/** All table recipes allowed under the black rules, with their effective Lab. */
export function candidateRecipes(
  params: Partial<OptimizerParams> = {},
): { recipe: Recipe; lab: Lab }[] {
  void params;
  return entries
    .filter((e) => feasible(e))
    .map((e) => ({ recipe: e.recipe, lab: effLab90(e) }));
}

/** Predicted linear-light sRGB of a recipe at a surface angle (deg from horizontal, clamped to [10,90]). */
export function predictedLin(recipe: Recipe, angleDeg: number): RGB {
  const e = find(recipe);
  if (!e) throw new Error('recipe not in table: ' + JSON.stringify(recipe));
  return withDelta(e, angleLin(e.linTop ?? e.lin, angleDeg, roofWeight));
}

const withDelta = (e: Entry, lin: RGB): RGB => {
  const d = deltaHook(e.key);
  return d ? labToLin(addDelta(linToLab(lin), d)) : lin;
};

/**
 * Like predictedLin, but with an explicit roof weight instead of the active one (used to fit and to
 * compare roof models without touching global state).
 */
export function predictedLinWith(
  recipe: Recipe,
  angleDeg: number,
  weight: number,
): RGB {
  const e = find(recipe);
  if (!e) throw new Error('recipe not in table: ' + JSON.stringify(recipe));
  return withDelta(e, angleLin(e.linTop ?? e.lin, angleDeg, weight));
}

/**
 * How much of the roof (true-angle) prediction applies at an angle: 1 at 45 deg and below, falling
 * linearly to 0 at 90 deg. Multiplied by roofWeight.
 */
export function roofShare(angleDeg: number): number {
  if (angleDeg <= 45) return 1;
  if (angleDeg >= 90) return 0;
  return (90 - angleDeg) / 45;
}

/**
 * (v2 tables) The flat top replaces the lowest baked angle, so a face at or below the top threshold (10 deg)
 * gets `top_lin` exactly and 10..30 deg blends from `top_lin` toward the wall as the legacy scheme does.
 * v1 tables have no `top_lin` and are unchanged.
 *
 * Table lookup with the roof model: the legacy prediction (effectiveAngle: walls above 30 deg, a
 * blend toward the flat top below) is moved toward the table interpolated at the true angle by
 * weight * roofShare. weight 0 is exactly the legacy behaviour.
 */
function angleLin(lin: RGB[], angleDeg: number, weight: number): RGB {
  const legacy = interp(lin, effectiveAngle(angleDeg));
  const k = weight * roofShare(angleDeg);
  if (k <= 0) return legacy;
  const raw = interp(lin, angleDeg);
  return [
    legacy[0] + (raw[0] - legacy[0]) * k,
    legacy[1] + (raw[1] - legacy[1]) * k,
    legacy[2] + (raw[2] - legacy[2]) * k,
  ];
}

// ---- roof weight ------------------------------------------------------------------------------------
// 0 = every face steeper than 30 deg prints like a wall (observed Dec 2026); 1 = the table's own
// angle dependence applies to roofs (45 deg and below fully). Fitted from the calibration cones.
let roofWeight = 0;
export const getRoofWeight = (): number => roofWeight;
/** Set the global roof weight (clamped to [0,1]); notifies the same subscribers as setTable. */
export function setRoofWeight(w: number): void {
  const v = Number.isFinite(w) ? Math.min(1, Math.max(0, w)) : 0;
  if (v === roofWeight) return;
  roofWeight = v;
  tableEpoch++;
  for (const l of tableListeners) l();
}

// Calibration check (Dec 2026): 45° roofs looked the same color as vertical walls, although the
// simulation predicted a visible shift. Until roofs are measured properly, treat every face
// steeper than 30° as a wall and only blend toward the flat-top prediction below that.
export function effectiveAngle(angleDeg: number): number {
  if (angleDeg >= 30) return 90;
  if (angleDeg <= 10) return 10;
  return 10 + ((angleDeg - 10) / 20) * 80;
}

export function previewHex(recipe: Recipe): string {
  return linToHex(predictedLin(recipe, 90));
}

// Black is an ordinary filament here: the black-in-colours rule (maxBlack, blackInColors) was removed
// Dec 12 (Maia); see project/research/black-bandaids-2026-12.md.
export interface OptimizerParams {
  simplicityPenalty: number;
}
export const DEFAULT_PARAMS: OptimizerParams = {
  simplicityPenalty: 1.0,
};

/**
 * True when the recipe mixes a dark filament with a colour (not dark, not white): the least accurate
 * mixes (measured median about 8 dE00 against about 3 for the others).
 */
export function mixesBlackWithColour(recipe: Recipe): boolean {
  const e = find(recipe);
  return !!e && e.black > 0 && e.colored;
}

export interface Scored {
  recipe: Recipe;
  cost: number;
  de: number;
  previewHex: string;
}
export interface OptimizeResult {
  best: Scored;
  alternatives: Scored[];
  outOfReach: boolean;
}

/** `alternatives` has up to 12 distinct entries ranked by cost; alternatives[0] is `best`. */
export function optimizeColor(
  targetHex: string,
  params: Partial<OptimizerParams> = {},
): OptimizeResult {
  const { simplicityPenalty } = { ...DEFAULT_PARAMS, ...params };
  const target = hexToLab(targetHex);
  const scored = entries.filter(feasible).map((e) => {
    const de = deltaE00(target, effLab90(e));
    const cost = de + simplicityPenalty * (e.recipe.slots.length - 1);
    return { e, de, cost };
  });
  scored.sort((a, b) => a.cost - b.cost);
  const picked: typeof scored = [];
  for (const s of scored) {
    if (picked.length >= 12) break;
    if (picked.every((p) => deltaE00(effLab90(p.e), effLab90(s.e)) >= 0.75))
      picked.push(s);
  }
  const out: Scored[] = picked.map((s) => ({
    recipe: s.e.recipe,
    cost: s.cost,
    de: s.de,
    previewHex: linToHex(predictedLin(s.e.recipe, 90)),
  }));
  return {
    best: out[0],
    alternatives: out,
    outOfReach: out[0].de > OUT_OF_REACH,
  };
}

export function assignmentFor(
  sourceExtruder: number,
  recipe: Recipe,
): ColorAssignment {
  return { sourceExtruder, recipe, previewHex: previewHex(recipe) };
}

export function optimizeAll(
  targets: { sourceExtruder: number; hex: string }[],
  params: Partial<OptimizerParams> = {},
): (ColorAssignment & { de: number; outOfReach: boolean })[] {
  return targets.map((t) => {
    const r = optimizeColor(t.hex, params);
    return {
      ...assignmentFor(t.sourceExtruder, r.best.recipe),
      de: r.best.de,
      outOfReach: r.outOfReach,
    };
  });
}

const LEGACY_ABBR = ['', 'C', 'M', 'Y', 'K', 'W'];
/** Short label of a physical slot in the active table (C/M/Y/K/W for the built-in set). */
export function slotLabel(slot: number): string {
  const f = table.filaments?.find((x) => x.slot === slot);
  if (f?.abbr) return f.abbr;
  if (!table.roles && LEGACY_ABBR[slot]) return LEGACY_ABBR[slot];
  return f?.name ? f.name.slice(0, 2) : String(slot);
}

const LEGACY_NAMES = ['', 'Cyan', 'Magenta', 'Yellow', 'Black', 'White'];
/** Full name of a physical slot in the active table (Cyan ... White for the built-in set). */
export function slotName(slot: number): string {
  if (!table.roles && LEGACY_NAMES[slot]) return LEGACY_NAMES[slot];
  return (
    table.filaments?.find((x) => x.slot === slot)?.name ?? `Filament ${slot}`
  );
}

export function recipeText(recipe: Recipe): string {
  return recipe.slots
    .map((s, i) => `${slotLabel(s)} ${Math.round(recipe.ratios[i] * 100)}%`)
    .join(' · ');
}

/**
 * The mix written for the palette panel: filament names, not the short codes of `recipeText` (a code such as
 * "P" says nothing to someone who has not set the abbreviations): "Cyan 15% · White 85%".
 */
export function recipeNamesText(recipe: Recipe): string {
  return recipe.slots
    .map((s, i) => `${slotName(s)} ${Math.round(recipe.ratios[i] * 100)}%`)
    .join(' · ');
}

export function deltaToHex(targetHex: string, recipe: Recipe): number {
  return deltaE00(hexToLab(targetHex), linToLab(predictedLin(recipe, 90)));
}
