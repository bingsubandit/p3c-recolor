// Palette logic: surface-area shares, merging similar colors, capping the number of mixed filaments,
// locks. Pure functions over a small PaletteState so the UI stays thin.
import { deltaE00, hexToLab, labToHex, type Lab } from './color';
import {
  candidateRecipes,
  optimizeColor,
  recipeKey,
  recipeLab,
  type OptimizerParams,
  DEFAULT_PARAMS,
} from './optimizer';
import type { Recipe } from './types';

import { MAX_MIXED_SLOTS } from './printers/slots';

export const MAX_CAP = MAX_MIXED_SLOTS;

/** Surface-area share (0..1) per source extruder. State 0 counts as `fallback`. */
export function surfaceAreas(
  positions: Float32Array,
  states: ArrayLike<number>,
  fallback: number,
): Record<number, number> {
  const out: Record<number, number> = {};
  let total = 0;
  for (let i = 0; i < states.length; i++) {
    const o = i * 9;
    const ux = positions[o + 3] - positions[o],
      uy = positions[o + 4] - positions[o + 1],
      uz = positions[o + 5] - positions[o + 2];
    const vx = positions[o + 6] - positions[o],
      vy = positions[o + 7] - positions[o + 1],
      vz = positions[o + 8] - positions[o + 2];
    const a =
      0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
    const e = states[i] || fallback;
    out[e] = (out[e] ?? 0) + a;
    total += a;
  }
  if (total > 0) for (const k of Object.keys(out)) out[+k] /= total;
  return out;
}

/**
 * Optional see-through setting of a SOLID PART group (opaque when absent). The preview colour comes from
 * predictPart (seeThrough.ts) and the export prints the part in a clear or tinted filament at 100% infill.
 */
export interface Transparency {
  kind: 'clear' | 'tinted';
  /** tint colour for kind 'tinted' */
  tintHex?: string;
  /** attenuation length in mm */
  attenuationMm?: number;
  thicknessMm?: number | 'auto';
  background?: 'white' | 'black' | 'backlit' | 'scene';
  /** clear or tinted filament slot (1-based) the user picked; absent = the first one of this kind in the set */
  slot?: number;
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
  /** Merge colors whose targets are within this ΔE00 (0 = off). */
  threshold: number;
  /** Manual merges. */
  links: [number, number][];
  /** Extruders excluded from merging (after an explicit unmerge). */
  separated: number[];
  /** Max number of distinct multi-slot recipes; null = no cap. */
  cap: number | null;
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
    threshold: 0,
    links: [],
    separated: [],
    cap: null,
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
  const sep = new Set(state.separated);
  if (state.threshold > 0) {
    const labs = new Map(exts.map((e) => [e, hexToLab(state.targets[e])]));
    for (let i = 0; i < exts.length; i++) {
      if (sep.has(exts[i])) continue;
      for (let j = i + 1; j < exts.length; j++) {
        if (sep.has(exts[j])) continue;
        if (deltaE00(labs.get(exts[i])!, labs.get(exts[j])!) <= state.threshold)
          union(exts[i], exts[j]);
      }
    }
  }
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
 * Slot (1-based) a see-through setting prints in, or undefined when the set has no clear or tinted filament for
 * it. A group with a slot is not optimised: it takes that single slot and is left out of the cost.
 */
export type SeeThroughSlotFn = (t: Transparency) => number | undefined;

export interface SolveOptions {
  /** Re-optimize every unlocked group, even ones that already have a consistent recipe. */
  force?: boolean;
  /** see-through groups take a single slot and skip the optimiser (see SeeThroughSlotFn) */
  seeThroughSlot?: SeeThroughSlotFn;
}

/** Slot of a see-through group (every member shares the setting), or undefined for an opaque one. */
export function groupSeeThroughSlot(
  state: PaletteState,
  g: Group,
  slotOf?: SeeThroughSlotFn,
): number | undefined {
  const t = state.transparency?.[g.id];
  return t && slotOf ? slotOf(t) : undefined;
}

/**
 * Choose recipes for all groups. Locked groups keep their recipe. Unlocked groups with a consistent
 * recipe keep it unless `force` (or a cap is set). Without a cap each free group takes its best
 * single-color optimizer result; with a cap, a joint set of at most `cap` multi-slot recipes
 * (counting those of locked groups) is chosen to minimize total area-weighted ΔE00.
 */
export function solve(
  state: PaletteState,
  areas: Record<number, number>,
  params: Partial<OptimizerParams> = DEFAULT_PARAMS,
  opts: SolveOptions = {},
): Solution {
  const p = { ...DEFAULT_PARAMS, ...params };
  const groups = buildGroups(state, areas);
  const cap =
    state.cap === null
      ? null
      : Math.max(0, Math.min(MAX_CAP, Math.floor(state.cap)));
  const force = !!opts.force || cap !== null;
  const chosen = new Map<number, Recipe>(); // group id -> recipe
  const free: Group[] = [];
  for (const g of groups) {
    const see = groupSeeThroughSlot(state, g, opts.seeThroughSlot);
    if (see !== undefined) {
      chosen.set(g.id, { slots: [see], ratios: [1] });
      continue;
    }
    const have = g.members.map((e) => state.recipes[e]);
    const own = g.locked
      ? have[g.members.findIndex((e) => state.locked.includes(e))]
      : have[0];
    const consistent = have.every(
      (r) => r && recipeKey(r) === recipeKey(have[0]),
    );
    if (g.locked && own) chosen.set(g.id, own);
    else if (!force && consistent && have[0]) chosen.set(g.id, have[0]);
    else free.push(g);
  }

  if (cap === null) {
    for (const g of free)
      chosen.set(g.id, optimizeColor(g.target, p).best.recipe);
  } else {
    const fixedMixed = distinctMixed(chosen.values());
    // Uncapped (normal optimizer) answer; use it directly if it already fits the cap.
    const normal = new Map(
      free.map((g) => [g.id, optimizeColor(g.target, p).best.recipe]),
    );
    const total = distinctMixed([...chosen.values(), ...normal.values()])
      .length;
    if (total <= cap) normal.forEach((r, id) => chosen.set(id, r));
    else
      selectCapped(
        free,
        state,
        areas,
        p,
        Math.max(0, cap - fixedMixed.length),
        [...chosen.values()],
        chosen,
      );
  }

  const recipes: Record<number, Recipe> = {};
  for (const g of groups)
    for (const e of g.members) recipes[e] = chosen.get(g.id)!;
  return {
    recipes,
    ...summarize({ ...state, recipes }, areas, p, opts.seeThroughSlot),
  };
}

/** Cost / mix-count summary of the current recipes (used by the UI and by solve). */
export function summarize(
  state: PaletteState,
  areas: Record<number, number>,
  params: Partial<OptimizerParams> = DEFAULT_PARAMS,
  seeThroughSlot?: SeeThroughSlotFn,
): Omit<Solution, 'recipes'> {
  // see-through groups are not matched to a painted colour: they are left out of the costs
  const groups = buildGroups(state, areas).filter(
    (g) => groupSeeThroughSlot(state, g, seeThroughSlot) === undefined,
  );
  const cost = totalCost(groups, state, areas, state.recipes);
  const best = bestPossible(groups, state, areas, params);
  const uncappedCost = groups.reduce((s, g, i) => s + g.area * best[i], 0);
  return {
    cost,
    uncappedCost,
    mixedCount: distinctMixed(Object.values(state.recipes)).length,
  };
}

const SLOT_TIEBREAK = 0.02; // tiny preference for fewer filaments among near-equal recipes

/** Joint selection of <= `budget` new multi-slot recipes (plus any pure / already-fixed ones) for the free groups. */
function selectCapped(
  free: Group[],
  state: PaletteState,
  areas: Record<number, number>,
  params: OptimizerParams,
  budget: number,
  fixed: Recipe[],
  out: Map<number, Recipe>,
): void {
  if (!free.length) return;
  const cands = candidateRecipes(params);
  const fixedKeys = new Set(fixed.map(recipeKey));
  // always-available recipes: pure filaments and recipes of locked/fixed groups
  const always: number[] = [];
  const optional: number[] = [];
  cands.forEach((c, i) =>
    (c.recipe.slots.length === 1 || fixedKeys.has(recipeKey(c.recipe))
      ? always
      : optional
    ).push(i),
  );
  const w = free.map((g) => g.area || 1e-9);
  // D[g][c]: weighted cost of group g using candidate c
  const D = free.map((g, gi) =>
    cands.map(
      (c) =>
        w[gi] *
        (memberDe(g, state, areas, c.lab) +
          SLOT_TIEBREAK * (c.recipe.slots.length - 1)),
    ),
  );
  const cur = free.map((_, gi) => Math.min(...always.map((c) => D[gi][c])));
  const total = (sel: number[]) =>
    free.reduce(
      (s, _, gi) => s + Math.min(cur[gi], ...sel.map((c) => D[gi][c])),
      0,
    );

  let sel: number[] = [];
  for (let k = 0; k < budget; k++) {
    let bestC = -1,
      bestGain = 1e-9;
    const base = total(sel);
    for (const c of optional) {
      if (sel.includes(c)) continue;
      let t = 0;
      for (let gi = 0; gi < free.length; gi++) {
        let m = Math.min(cur[gi], D[gi][c]);
        for (const s of sel) m = Math.min(m, D[gi][s]);
        t += m;
      }
      if (base - t > bestGain) {
        bestGain = base - t;
        bestC = c;
      }
    }
    if (bestC < 0) break;
    sel.push(bestC);
  }
  // swap refinement (k-medoids style)
  let improved = true,
    guard = 0;
  while (improved && guard++ < 20) {
    improved = false;
    for (let i = 0; i < sel.length; i++) {
      const rest = sel.filter((_, j) => j !== i);
      let bestC = sel[i],
        bestT = total(sel);
      for (const c of optional) {
        if (sel.includes(c)) continue;
        const t = total([...rest, c]);
        if (t < bestT - 1e-9) {
          bestT = t;
          bestC = c;
        }
      }
      if (bestC !== sel[i]) {
        sel = [...rest.slice(0, i), bestC, ...rest.slice(i)];
        improved = true;
      }
    }
  }
  const allowed = [...always, ...sel];
  free.forEach((g, gi) => {
    let bi = allowed[0];
    for (const c of allowed) if (D[gi][c] < D[gi][bi]) bi = c;
    out.set(g.id, cands[bi].recipe);
  });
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
  if (t === undefined) {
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
    (t.attenuationMm !== undefined &&
      !(Number.isFinite(t.attenuationMm) && t.attenuationMm > 0)) ||
    (typeof t.thicknessMm === 'number' &&
      !(Number.isFinite(t.thicknessMm) && t.thicknessMm > 0)) ||
    (t.slot !== undefined && !(Number.isInteger(t.slot) && t.slot > 0))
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
 * changes) and are excluded from the merge-by-distance threshold, so the row neither absorbs another row nor
 * is absorbed by one while it is dragged, and no other row's own target is touched. The pin is lifted by Unmerge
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
