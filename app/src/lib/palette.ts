// Palette logic: surface-area shares, manual merges, the one-step solve (closest printable recipes with at most
// N mixed ones), locks. Pure functions over a small PaletteState so the UI stays thin.
import { deltaE00, hexToLab, hexToLin, labToHex, type Lab } from './color';
import {
  candidateRecipes,
  recipeKey,
  recipeLab,
  type OptimizerParams,
  DEFAULT_PARAMS,
  seeCandidates,
  usesHandOnly,
} from './optimizer';
import { MAX_STUDIO_MIXED } from './printerLimits';
import type { Recipe } from './types';

import {
  buildProblem,
  mappingDe,
  oneStepSolve,
  setMappingMode,
  solveSize,
  type Client,
  type MappingMode,
  activeGamut,
} from './onestep/solve';
import { seeRow, type SheetOf } from './onestep/seeMatch';

/** Areas being summed per colour; `shares` normalises them. */
export interface AreaSum {
  byId: Record<number, number>;
  total: number;
}

/** Add a mesh's triangle areas to `sum`, under the colour `idOf` gives its extruder. State 0 counts as `fallback`. */
/** Area of every triangle (positions: 9 numbers each). */
export function triangleAreas(positions: Float32Array): Float64Array {
  const out = new Float64Array(positions.length / 9);
  for (let i = 0; i < out.length; i++) {
    const o = i * 9;
    const ux = positions[o + 3] - positions[o],
      uy = positions[o + 4] - positions[o + 1],
      uz = positions[o + 5] - positions[o + 2];
    const vx = positions[o + 6] - positions[o],
      vy = positions[o + 7] - positions[o + 1],
      vz = positions[o + 8] - positions[o + 2];
    out[i] =
      0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
  }
  return out;
}

// by geometry: a loaded model's positions are never written
const knownAreas = new WeakMap<Float32Array, Float64Array>();

/** Keep the areas of a geometry, computed off the main thread, for `addAreas`. */
export function rememberAreas(positions: Float32Array, areas: Float64Array) {
  knownAreas.set(positions, areas);
}

export function addAreas(
  sum: AreaSum,
  positions: Float32Array,
  states: ArrayLike<number>,
  fallback: number,
  idOf: (extruder: number) => number = (e) => e,
): void {
  const { byId } = sum;
  const areas = knownAreas.get(positions) ?? triangleAreas(positions);
  for (let i = 0; i < states.length; i++) {
    const a = areas[i];
    const e = idOf(states[i] || fallback);
    byId[e] = (byId[e] ?? 0) + a;
    sum.total += a;
  }
}

/** Summed areas as shares of the total (0..1). */
export function shares(sum: AreaSum): Record<number, number> {
  const out = { ...sum.byId };
  if (sum.total > 0) for (const k of Object.keys(out)) out[+k] /= sum.total;
  return out;
}

/** Surface-area share (0..1) per source extruder. State 0 counts as `fallback`. */
export function surfaceAreas(
  positions: Float32Array,
  states: ArrayLike<number>,
  fallback: number,
): Record<number, number> {
  const sum: AreaSum = { byId: {}, total: 0 };
  addAreas(sum, positions, states, fallback);
  return shares(sum);
}

/**
 * Optional see-through setting of a SOLID PART group (opaque when absent). The preview colour comes from
 * predictPart (seeThrough.ts) and the export prints the part in a see-through filament at 100% infill.
 */
export interface Transparency {
  /** of the filament the part prints in; stored for older readers, the filament's own kind counts */
  kind: 'clear' | 'tinted';
  /** older files only: a part has its filament's colour */
  tintHex?: string;
  /** older files only: attenuation length in mm, now the filament's */
  attenuationMm?: number;
  thicknessMm?: number | 'auto';
  background?: 'white' | 'black' | 'backlit' | 'scene';
  /** see-through filament slot (1-based) the user picked; absent = the closest in colour to the part */
  slot?: number;
  /** colour the user added to that filament: its slot (1-based) and share of every layer (0..1) */
  mix?: { slot: number; share: number };
  /**
   * Wanted transparency in percent (project/research/transparency-control-2026-12.md): the mix is then matched
   * to colour and percentage, and `slot` and `mix` are not read. Absent: saved before the percentage, `slot`
   * and `mix` hold. 0 is stored as no setting.
   */
  percent?: number;
}

export type SetTransparencyResult =
  | { ok: true; state: PaletteState }
  | { ok: false; reason: 'paint-group' | 'unknown-extruder' | 'invalid' };

export interface PaletteState {
  /** Source (target) color per extruder. */
  targets: Record<number, string>;
  /** Chosen recipe per extruder; members of one group always share a recipe. */
  recipes: Record<number, Recipe>;
  /** Extruders whose group recipe is locked (re-optimize skips the group). */
  locked: number[];
  /**
   * Extruders whose group has a hand-set (custom) mix. Such a group is also in `locked`, so no re-solve
   * replaces its recipe; "Reset to optimiser" (resetCustomMix) removes both.
   */
  custom?: number[];
  /** Manual merges. */
  links: [number, number][];
  /** Extruders marked as unmerged (kept for saved sessions). */
  separated: number[];
  /** Palette size: most distinct mixed recipes the solve may open (locked and hand-set ones are free); absent or null = no limit. */
  size?: number | null;
  /** Per-component cost of a mixed recipe, 0 (closest colour) to LAMBDA_MAX (simplest mixes); absent = 0. */
  lambda?: number;
  /** Transparency per extruder (members of a group share it); only for 'part' groups; absent = opaque. */
  transparency?: Record<number, Transparency>;
}

export interface Group {
  /** Smallest member extruder. */
  id: number;
  members: number[];
  /** Area-weighted mean target (in Lab). */
  target: string;
  area: number;
  locked: boolean;
  /** the recipe was set by hand in the mix editor */
  custom: boolean;
}

export function emptyState(
  extruders: number[],
  targets: Record<number, string>,
): PaletteState {
  const t: Record<number, string> = {};
  for (const e of extruders) t[e] = targets[e] ?? '#808080';
  return {
    targets: t,
    recipes: {},
    locked: [],
    links: [],
    separated: [],
  };
}

/** Colour of a group: the members' common colour, or their area-weighted mean in Lab. */
export function meanTarget(
  members: readonly number[],
  targets: Record<number, string>,
  areas: Record<number, number>,
): string {
  const first = targets[members[0]];
  if (members.length < 2 || members.every((e) => targets[e] === first))
    return first;
  const area = members.reduce((s, e) => s + (areas[e] ?? 0), 0);
  const w = (e: number) =>
    area > 0 ? (areas[e] ?? 0) / area : 1 / members.length;
  const m: Lab = [0, 0, 0];
  for (const e of members) {
    const l = hexToLab(targets[e]);
    for (let k = 0; k < 3; k++) m[k] += l[k] * w(e);
  }
  return labToHex(m);
}

/** Union-find grouping: auto merge by target distance + manual links. */
export function buildGroups(
  state: PaletteState,
  areas: Record<number, number>,
): Group[] {
  const exts = Object.keys(state.targets)
    .map(Number)
    .sort((a, b) => a - b);
  const parent = new Map(exts.map((e) => [e, e]));
  const find = (x: number): number => {
    while (parent.get(x) !== x) {
      parent.set(x, parent.get(parent.get(x)!)!);
      x = parent.get(x)!;
    }
    return x;
  };
  const union = (a: number, b: number) => {
    const ra = find(a),
      rb = find(b);
    if (ra !== rb) parent.set(Math.max(ra, rb), Math.min(ra, rb));
  };
  for (const [a, b] of state.links)
    if (parent.has(a) && parent.has(b)) union(a, b);
  const by = new Map<number, number[]>();
  for (const e of exts) {
    const r = find(e);
    by.set(r, [...(by.get(r) ?? []), e]);
  }
  const locked = new Set(state.locked);
  const custom = new Set(state.custom ?? []);
  return [...by.values()]
    .map((members) => {
      const area = members.reduce((s, e) => s + (areas[e] ?? 0), 0);
      const target = meanTarget(members, state.targets, areas);
      return {
        id: members[0],
        members,
        target,
        area,
        locked: members.some((e) => locked.has(e)),
        custom: members.some((e) => custom.has(e)),
      };
    })
    .sort((a, b) => a.id - b.id);
}

/** Area-weighted ΔE00 between members' own targets and a recipe's (corrected) color. */
export function groupDe(
  g: Group,
  state: PaletteState,
  areas: Record<number, number>,
  recipe: Recipe,
): number {
  const lab = recipeLab(recipe);
  let s = 0,
    w = 0;
  for (const e of g.members) {
    const a = areas[e] || 1e-9;
    s += a * deltaE00(hexToLab(state.targets[e]), lab);
    w += a;
  }
  return s / w;
}

export const isMixed = (r: Recipe): boolean => r.slots.length > 1;

export function distinctMixed(recipes: Iterable<Recipe>): Recipe[] {
  const m = new Map<string, Recipe>();
  for (const r of recipes) if (isMixed(r)) m.set(recipeKey(r), r);
  return [...m.values()];
}

export interface Solution {
  recipes: Record<number, Recipe>;
  /** Total area-weighted ΔE00 (sum over groups of share * member-weighted ΔE00). */
  cost: number;
  /** Same, with every group free to pick its own best recipe (no cap, no simplicity penalty). */
  uncappedCost: number;
  mixedCount: number;
}

export function totalCost(
  groups: Group[],
  state: PaletteState,
  areas: Record<number, number>,
  recipes: Record<number, Recipe>,
): number {
  let c = 0;
  for (const g of groups)
    c +=
      g.area * groupDe(g, state, areas, recipes[g.id] ?? recipes[g.members[0]]);
  return c;
}

/** Per-group min ΔE over every allowed recipe (the unconstrained optimum). */
function bestPossible(
  groups: Group[],
  state: PaletteState,
  areas: Record<number, number>,
  params: Partial<OptimizerParams>,
) {
  const cands = candidateRecipes(params);
  return groups.map((g) => {
    let best = Infinity;
    for (const c of cands)
      best = Math.min(best, memberDe(g, state, areas, c.lab));
    return best;
  });
}

function memberDe(
  g: Group,
  state: PaletteState,
  areas: Record<number, number>,
  lab: Lab,
): number {
  let s = 0,
    w = 0;
  for (const e of g.members) {
    const a = areas[e] || 1e-9;
    s += a * deltaE00(hexToLab(state.targets[e]), lab);
    w += a;
  }
  return s / w;
}

/**
 * What a see-through setting prints in: a slot (1-based) or a clear-plus-colour recipe, or undefined when the set
 * has no see-through filament for it. Such a group is not optimised and is left out of the cost. `colour` is the
 * group's target.
 */
export type SeeThroughSlotFn = (
  t: Transparency,
  colour: string,
) => number | Recipe | undefined;

export interface SolveOptions {
  /** Re-optimize every unlocked group, even ones that already have a consistent recipe. */
  force?: boolean;
  /** see-through groups take a single slot and skip the optimiser (see SeeThroughSlotFn) */
  seeThroughSlot?: SeeThroughSlotFn;
  /** matches the see-through groups that have a percentage */
  see?: SeeMatch;
}

/** What matching a transparent part needs beyond its colour. */
export interface SeeMatch {
  sheet: SheetOf;
  /** thickness and mean chord of a group's part, mm */
  of: (g: Group) => { mm: number; chord: number };
}

const seeClient = (
  state: PaletteState,
  g: Group,
  see: SeeMatch | undefined,
): Client | undefined => {
  const percent = state.transparency?.[g.id]?.percent;
  if (percent === undefined || !see) return undefined;
  const t = state.transparency![g.id];
  const { mm, chord } = see.of(g);
  return {
    lab: hexToLab(g.target),
    w: g.area || 1e-9,
    see: {
      percent,
      mm: typeof t.thicknessMm === 'number' ? t.thicknessMm : mm,
      chord,
      lin: hexToLin(g.target),
    },
  };
};

/** Distance of each of `recipes` to a transparent group, its wish moved into the range all mixes reach. */
function seeDistances(
  client: Client,
  recipes: readonly Recipe[],
  sheet: SheetOf,
): number[] {
  const { percent, mm, chord, lin } = client.see!;
  const all = seeRow(
    client.lab,
    lin,
    percent,
    seeCandidates().map((c) => sheet(c.recipe, mm, chord)),
  );
  return seeRow(
    client.lab,
    lin,
    percent,
    recipes.map((r) => sheet(r, mm, chord)),
    all,
  ).d;
}

/** Slot or recipe of a see-through group (every member shares the setting), or undefined for an opaque one. */
export function groupSeeThroughSlot(
  state: PaletteState,
  g: Group,
  slotOf?: SeeThroughSlotFn,
): number | Recipe | undefined {
  const t = state.transparency?.[g.id];
  return t && t.percent === undefined && slotOf
    ? slotOf(t, g.target)
    : undefined;
}

/**
 * Choose recipes for all groups. Locked groups keep their recipe. Unlocked groups with a consistent recipe keep
 * it unless `force`, a palette size or a per-component cost is set. The free groups are clients of the one-step
 * solve (lib/onestep/solve.ts): their targets go through the gamut map, then at most `size` mixed recipes are
 * opened to minimise the area-weighted ΔE00; the recipes of locked, hand-set and kept groups are open for
 * free.
 */
export function solve(
  state: PaletteState,
  areas: Record<number, number>,
  params: Partial<OptimizerParams> = DEFAULT_PARAMS,
  opts: SolveOptions = {},
): Solution {
  const p = { ...DEFAULT_PARAMS, ...params };
  // the solver's mode comes from the document alone: no mode means the default, whatever ran before
  setMappingMode(p.matchMode ?? 'baseline');
  const groups = buildGroups(state, areas);
  const size =
    state.size === null || state.size === undefined
      ? null
      : Math.max(0, Math.floor(state.size));
  const lambda = state.lambda ?? 0;
  const force = !!opts.force || size !== null || lambda > 0;
  const chosen = new Map<number, Recipe>(); // group id -> recipe
  const free: Group[] = [];
  for (const g of groups) {
    const see = groupSeeThroughSlot(state, g, opts.seeThroughSlot);
    if (see !== undefined) {
      chosen.set(
        g.id,
        typeof see === 'number' ? { slots: [see], ratios: [1] } : see,
      );
      continue;
    }
    const have = g.members.map((e) => state.recipes[e]);
    const own = g.locked
      ? have[g.members.findIndex((e) => state.locked.includes(e))]
      : have[0];
    const consistent = have.every(
      (r) => r && recipeKey(r) === recipeKey(have[0]),
    );
    const t = state.transparency?.[g.id];
    // a part with a percentage that cannot be matched here keeps what it has
    const unmatched = t?.percent !== undefined && !opts.see;
    // an opaque colour never keeps a colourless clear: left over when the spool in a slot changed
    const stale = !t && !!have[0] && usesHandOnly(have[0]);
    if (g.locked && own) chosen.set(g.id, own);
    else if ((!force || unmatched) && consistent && have[0] && !stale)
      chosen.set(g.id, have[0]);
    else free.push(g);
  }
  if (free.length) {
    const clients: Client[] = free.map(
      (g) =>
        seeClient(state, g, opts.see) ?? {
          lab: hexToLab(g.target),
          w: g.area || 1e-9,
        },
    );
    const r = oneStepSolve(clients, {
      N: size,
      lambda,
      pinned: [...chosen.values()],
      sheet: opts.see?.sheet,
    });
    free.forEach((g, i) => chosen.set(g.id, r.recipes[i]));
  }

  const recipes: Record<number, Recipe> = {};
  for (const g of groups)
    for (const e of g.members) recipes[e] = chosen.get(g.id)!;
  // one file holds at most that many mixed filaments, over all its plates: many colours (several objects) share more
  if (distinctMixed(chosen.values()).length > MAX_STUDIO_MIXED) {
    const taken = new Set(free.map((g) => g.id));
    const pinned = [...chosen]
      .filter(([id, r]) => !taken.has(id) && isMixed(r))
      .map(([, r]) => r);
    const room = Math.max(0, MAX_STUDIO_MIXED - distinctMixed(pinned).length);
    // kept mixes are solved again when they alone are too many
    if (size === null || room < size)
      return solve({ ...state, size: room }, areas, params, {
        ...opts,
        force: true,
      });
  }
  // assigned onto the summary, not spread: a spread would work out its lazy numbers
  return Object.assign(
    summarize({ ...state, recipes }, areas, p, opts.seeThroughSlot, opts.see),
    { recipes },
  );
}

/**
 * Area-weighted ΔE00 to the ORIGINAL target colours, the same number as `summarize(...).cost` (the total shown
 * in the settings), against the number of free mixed recipes opened: entry k is the error when the solve may
 * open k recipes (greedy and swaps), k = 0..number of free groups. Locked and hand-set groups keep their
 * recipe and add their fixed share; see-through groups are left out, as in `summarize`; those with a
 * percentage count with the distance they are matched by (seeMatch.ts).
 */
export function errorCurve(
  state: PaletteState,
  areas: Record<number, number>,
  seeThroughSlot?: SeeThroughSlotFn,
  mode?: MappingMode,
  see?: SeeMatch,
): number[] {
  const groups = buildGroups(state, areas);
  const pinned: Recipe[] = [];
  const free: Group[] = [];
  const clients: Client[] = [];
  let fixed = 0;
  for (const g of groups) {
    if (groupSeeThroughSlot(state, g, seeThroughSlot) !== undefined) continue;
    const client = seeClient(state, g, see);
    if (!client && state.transparency?.[g.id]?.percent !== undefined) continue;
    const r = state.recipes[g.members[0]];
    if (g.locked && r) {
      pinned.push(r);
      fixed +=
        g.area *
        (client
          ? seeDistances(client, [r], see!.sheet)[0]
          : groupDe(g, state, areas, r));
    } else {
      free.push(g);
      clients.push(client ?? { lab: hexToLab(g.target), w: g.area || 1e-9 });
    }
  }
  if (!free.length) return [fixed];
  const pr = buildProblem(clients, {
    N: 0,
    lambda: 0,
    pinned,
    mode,
    sheet: see?.sheet,
  });
  const out: number[] = [];
  for (let k = 0; k <= free.length; k++) {
    const a = solveSize(pr, k).assign;
    let c = fixed;
    free.forEach((g, i) => {
      c +=
        g.area *
        (clients[i].see
          ? pr.inp.d[a[i] * free.length + i]
          : groupDe(g, state, areas, pr.facilities[a[i]].recipe));
    });
    out.push(c);
  }
  return out;
}

/** ΔE00 from each group's target to the colour the gamut map moves it to (0 when it is printable). */
export function mappedGroups(
  groups: readonly Group[],
  mode?: MappingMode,
): Record<number, number> {
  const out: Record<number, number> = {};
  // one gamut for all of them: asking for it walks every recipe of the table
  const gamut = activeGamut();
  for (const g of groups) out[g.id] = mappingDe(g.target, mode, gamut);
  return out;
}

/**
 * ΔE00 from each group's target to the nearest mix the app may choose (allowed shares and filaments), on the
 * scale matching uses: how far the colour is from what this set can print.
 */
export function reachGroups(groups: readonly Group[]): Record<number, number> {
  const cands = candidateRecipes();
  const out: Record<number, number> = {};
  for (const g of groups) {
    const t = hexToLab(g.target);
    out[g.id] = cands.reduce((m, c) => Math.min(m, deltaE00(t, c.lab)), 1e9);
  }
  return out;
}

/** Cost / mix-count summary of the current recipes (used by the UI and by solve). */
export function summarize(
  state: PaletteState,
  areas: Record<number, number>,
  params: Partial<OptimizerParams> = DEFAULT_PARAMS,
  seeThroughSlot?: SeeThroughSlotFn,
  see?: SeeMatch,
): Omit<Solution, 'recipes'> {
  // see-through groups printed in a given spool are not matched to a painted colour: they are left out of the
  // costs; those with a percentage count with the distance they are matched by
  const all = buildGroups(state, areas);
  const groups = all.filter(
    (g) =>
      groupSeeThroughSlot(state, g, seeThroughSlot) === undefined &&
      state.transparency?.[g.id]?.percent === undefined,
  );
  let cost = totalCost(groups, state, areas, state.recipes);
  for (const g of all) {
    const client = seeClient(state, g, see);
    const r = state.recipes[g.members[0]];
    if (client && r) cost += g.area * seeDistances(client, [r], see!.sheet)[0];
  }
  let uncapped: number | undefined;
  return {
    cost,
    // tries every recipe for every colour: worked out only when asked (it is slow enough to stutter a drag)
    get uncappedCost() {
      uncapped ??= bestPossible(groups, state, areas, params).reduce(
        (s, b, i) => s + groups[i].area * b,
        0,
      );
      return uncapped;
    },
    mixedCount: distinctMixed(Object.values(state.recipes)).length,
  };
}

// ---- state transitions used by the UI -------------------------------------------------------------

const rootOf = (g: Group[], e: number) => g.find((x) => x.members.includes(e))!;

export function setRecipe(
  state: PaletteState,
  groups: Group[],
  ext: number,
  recipe: Recipe,
): PaletteState {
  const g = rootOf(groups, ext);
  const recipes = { ...state.recipes };
  for (const e of g.members) recipes[e] = recipe;
  // a recipe picked from the list replaces a hand-set mix (the lock stays)
  const custom = state.custom?.filter((e) => !g.members.includes(e));
  return { ...state, recipes, ...(custom ? { custom } : {}) };
}

/**
 * The user sets the mix of a row by hand (mix editor). The group takes the recipe and is marked custom and
 * locked, so Re-optimize, the switch-count cap and palette re-solves keep it.
 */
export function setCustomMix(
  state: PaletteState,
  groups: Group[],
  ext: number,
  recipe: Recipe,
): PaletteState {
  const g = rootOf(groups, ext);
  const recipes = { ...state.recipes };
  for (const e of g.members) recipes[e] = recipe;
  const drop = (l: number[] | undefined) =>
    (l ?? []).filter((e) => !g.members.includes(e));
  return {
    ...state,
    recipes,
    locked: [...drop(state.locked), g.id],
    custom: [...drop(state.custom), g.id],
  };
}

/**
 * Carry the kept mixes over to another list of filaments (identity keys in slot order). A kept mix refers to slots:
 * it stays, under the new slot numbers, when all its filaments are still there, and is released otherwise (the
 * next solve picks a new one).
 */
export function remapLocks(
  state: PaletteState,
  from: readonly string[],
  to: readonly string[],
): PaletteState {
  if (!state.locked.length || from.join('\n') === to.join('\n')) return state;
  const recipes = { ...state.recipes };
  const released = new Set<number>();
  for (const e of state.locked) {
    const r = recipes[e];
    if (!r) continue;
    const taken = new Set<number>();
    const parts = r.slots.map((slot, i) => {
      const key = from[slot - 1];
      // the same place first: two spools of one filament keep their own
      const at =
        to[slot - 1] === key && !taken.has(slot - 1)
          ? slot - 1
          : to.findIndex((k, j) => k === key && !taken.has(j));
      taken.add(at);
      return { slot: at + 1, ratio: r.ratios[i] };
    });
    if (parts.some((p) => p.slot === 0)) {
      released.add(e);
      delete recipes[e];
      continue;
    }
    parts.sort((a, b) => a.slot - b.slot);
    recipes[e] = {
      slots: parts.map((p) => p.slot),
      ratios: parts.map((p) => p.ratio),
    };
  }
  const keep = (e: number) => !released.has(e);
  return {
    ...state,
    recipes,
    locked: state.locked.filter(keep),
    ...(state.custom ? { custom: state.custom.filter(keep) } : {}),
  };
}

/** "Reset to optimiser": the group is no longer custom or locked and loses its recipe, so the next solve picks one. */
export function resetCustomMix(
  state: PaletteState,
  groups: Group[],
  ext: number,
): PaletteState {
  const g = rootOf(groups, ext);
  const recipes = { ...state.recipes };
  for (const e of g.members) delete recipes[e];
  const drop = (l: number[] | undefined) =>
    (l ?? []).filter((e) => !g.members.includes(e));
  return {
    ...state,
    recipes,
    locked: drop(state.locked),
    custom: drop(state.custom),
  };
}

/**
 * Set (or with `undefined` clear) the transparency of the group of `ext`. Allowed only when every member is a
 * 'part' extruder in `kinds` (LoadedModel.groupKinds); paint colours are surface-limited and get a typed
 * rejection (ok: false), never a silent drop.
 */
export function setTransparency(
  state: PaletteState,
  groups: Group[],
  kinds: Record<number, 'part' | 'paint'> | undefined,
  ext: number,
  t: Transparency | undefined,
): SetTransparencyResult {
  const g = groups.find((x) => x.members.includes(ext));
  if (!g) return { ok: false, reason: 'unknown-extruder' };
  if (t === undefined || t.percent === 0) {
    const rest = { ...state.transparency };
    for (const e of g.members) delete rest[e];
    const { transparency: _old, ...base } = state;
    return {
      ok: true,
      state: Object.keys(rest).length ? { ...base, transparency: rest } : base,
    };
  }
  if (!g.members.every((e) => kinds?.[e] === 'part'))
    return { ok: false, reason: 'paint-group' };
  if (
    (t.kind !== 'clear' && t.kind !== 'tinted') ||
    (t.percent !== undefined && !(t.percent > 0 && t.percent <= 100)) ||
    (t.attenuationMm !== undefined &&
      !(Number.isFinite(t.attenuationMm) && t.attenuationMm > 0)) ||
    (typeof t.thicknessMm === 'number' &&
      !(Number.isFinite(t.thicknessMm) && t.thicknessMm > 0)) ||
    (t.slot !== undefined && !(Number.isInteger(t.slot) && t.slot > 0)) ||
    (t.mix !== undefined &&
      !(
        Number.isInteger(t.mix.slot) &&
        t.mix.slot > 0 &&
        t.mix.share > 0 &&
        t.mix.share < 1
      ))
  )
    return { ok: false, reason: 'invalid' };
  const transparency = { ...state.transparency };
  for (const e of g.members) transparency[e] = t;
  return { ok: true, state: { ...state, transparency } };
}

export function setTarget(
  state: PaletteState,
  ext: number,
  hex: string,
): PaletteState {
  return { ...state, targets: { ...state.targets, [ext]: hex } };
}

/**
 * The user sets a row's colour (also called on every `input` of an open picker). Rule: an edited row is
 * pinned. Its members all take the picked colour, stay one row through manual links (so the row id never
 * changes), and no other row's own target is touched. The pin is lifted by Unmerge
 * (which separates) or by merging the row by hand. The recipes of the members are cleared for a re-solve.
 */
export function editTarget(
  state: PaletteState,
  members: readonly number[],
  hex: string,
): PaletteState {
  let out = state;
  for (const e of members) out = setTarget(out, e, hex);
  const have = new Set(out.links.map(([a, b]) => `${a}:${b}`));
  const links = [...out.links];
  for (let i = 1; i < members.length; i++) {
    const k = `${members[0]}:${members[i]}`;
    if (!have.has(k)) links.push([members[0], members[i]]);
  }
  const recipes = { ...out.recipes };
  // a hand-set mix stays when only the target colour changes
  const keep = new Set(out.custom ?? []);
  for (const e of members) if (!keep.has(e)) delete recipes[e];
  return {
    ...out,
    links,
    separated: [...new Set([...out.separated, ...members])],
    recipes,
  };
}

/**
 * "Back to model colour": the members take their own colours from the model again and are no longer pinned
 * (they may merge by distance again). Recipes are cleared for a re-solve, except a hand-set mix.
 */
export function restoreTargets(
  state: PaletteState,
  members: readonly number[],
  modelTargets: Record<number, string>,
): PaletteState {
  const targets = { ...state.targets };
  for (const e of members) if (modelTargets[e]) targets[e] = modelTargets[e];
  const keep = new Set(state.custom ?? []);
  const recipes = { ...state.recipes };
  for (const e of members) if (!keep.has(e)) delete recipes[e];
  return {
    ...state,
    targets,
    recipes,
    separated: state.separated.filter((e) => !members.includes(e)),
  };
}

export function toggleLock(
  state: PaletteState,
  groups: Group[],
  ext: number,
): PaletteState {
  const g = rootOf(groups, ext);
  const lockedNow = g.members.some((e) => state.locked.includes(e));
  const rest = state.locked.filter((e) => !g.members.includes(e));
  // unlocking a custom mix keeps its recipe but it is no longer marked custom
  const custom = lockedNow
    ? state.custom?.filter((e) => !g.members.includes(e))
    : state.custom;
  return {
    ...state,
    locked: lockedNow ? rest : [...rest, g.id],
    ...(custom ? { custom } : {}),
  };
}

export function mergeManual(
  state: PaletteState,
  a: number,
  b: number,
): PaletteState {
  const separated = state.separated.filter((e) => e !== a && e !== b);
  return { ...state, links: [...state.links, [a, b]], separated };
}

/** Merge several groups (ids = extruders from the same or different groups) into one, linking each to the first. */
export function mergeMany(
  state: PaletteState,
  ids: readonly number[],
): PaletteState {
  let out = state;
  for (let i = 1; i < ids.length; i++) out = mergeManual(out, ids[0], ids[i]);
  return out;
}

/** Split a group back into single colors: drops manual links and excludes members from auto-merge. */
export function unmerge(
  state: PaletteState,
  groups: Group[],
  ext: number,
): PaletteState {
  const g = rootOf(groups, ext);
  const inG = (e: number) => g.members.includes(e);
  return {
    ...state,
    links: state.links.filter(([a, b]) => !(inG(a) || inG(b))),
    separated: [...new Set([...state.separated, ...g.members])],
  };
}
