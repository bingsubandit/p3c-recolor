import JSZip from 'jszip';
import type { ColorAssignment, ExportFn, LoadedModel, Recipe } from '../types';
import {
  configMetadata,
  extruderOf,
  isNonPrintedSubtype,
  scanConfigObjects,
  type RawModel,
} from './load';
import { remapPaintString, type PaintDialect } from './paint';
import {
  midRecipeFor,
  previewHex,
  recipeKey,
  topRecipeFor,
  type TopChoice,
} from '../optimizer';
import { processOf } from '../printEstimate';
import { TOP_MID, TOP_PAINT } from '../topFaceRule';
import { paintTopFaces, type BandSlots, type TopFaceReport } from './topFaces';
import { applyOrientation } from './orient';
import { buildTexturedPackage } from '../textured/export3mf';
import type { TexturedRaw } from '../textured/types';
import { getRoles } from '../optimizer';
import {
  MAX_PHYSICAL_SLOTS,
  MAX_STUDIO_MIXED,
  MAX_STUDIO_TOTAL,
  P3C_ID,
  P3C_PROFILE,
  TEMPLATE_APPLICATION,
  getActiveFilamentSet,
  getActivePrinter,
  templateOf,
  type PrinterProfile,
  type ProjectTemplate,
  type Settings,
} from '../printers';
import { fallbackSlot, type FilamentSet } from '../filaments';
import {
  SEE_THROUGH_INFILL_PATTERN,
  SEE_THROUGH_INFILL_PCT,
  SEE_THROUGH_SHELL_LAYERS,
} from '../seeThrough';

import { applyFilamentTypes } from './filamentTypes';
export { TEMPLATE_APPLICATION };

/**
 * Settings without the filament_ prefix that still hold blocks of values per filament (a template with
 * n filaments has k*n values). Everything starting with filament_ is treated the same way.
 */
const PER_FILAMENT_KEYS = new Set([
  'activate_air_filtration',
  'additional_cooling_fan_speed',
  'additional_fan_full_speed_layer',
  'chamber_temperatures',
  'circle_compensation_speed',
  'close_additional_fan_first_x_layers',
  'close_fan_the_first_x_layers',
  'close_optional_fan_first_x_layers',
  'complete_print_exhaust_fan_speed',
  'cool_plate_temp',
  'cool_plate_temp_initial_layer',
  'cooling_perimeter_transition_distance',
  'cooling_slowdown_logic',
  'counter_coef_1',
  'counter_coef_2',
  'counter_coef_3',
  'counter_limit_max',
  'counter_limit_min',
  'default_filament_colour',
  'diameter_limit',
  'during_print_exhaust_fan_speed',
  'effect_plate_temp',
  'effect_plate_temp_initial_layer',
  'enable_overhang_bridge_fan',
  'enable_pressure_advance',
  'eng_plate_temp',
  'eng_plate_temp_initial_layer',
  'fan_cooling_layer_time',
  'fan_max_speed',
  'fan_min_speed',
  'fins_extrude_safe_temp',
  'first_x_layer_fan_speed',
  'first_x_layer_optional_fan_speed',
  'first_x_layer_part_fan_speed',
  'flush_volumes_vector',
  'full_fan_speed_layer',
  'hole_coef_1',
  'hole_coef_2',
  'hole_coef_3',
  'hole_limit_max',
  'hole_limit_min',
  'hot_plate_temp',
  'hot_plate_temp_initial_layer',
  'impact_strength_z',
  'ironing_fan_speed',
  'long_retractions_when_ec',
  'min_temperature_when_ec',
  'no_slow_down_for_cooling_on_outwalls',
  'nozzle_temperature',
  'nozzle_temperature_initial_layer',
  'nozzle_temperature_range_high',
  'nozzle_temperature_range_low',
  'optional_cooling_fan_speed',
  'optional_fan_full_speed_layer',
  'overhang_fan_speed',
  'overhang_fan_threshold',
  'overhang_threshold_participating_cooling',
  'override_process_overhang_speed',
  'pre_start_fan_time',
  'pressure_advance',
  'reduce_fan_stop_start_freq',
  'required_nozzle_HRC',
  'retraction_distances_when_ec',
  'slow_down_for_layer_cooling',
  'slow_down_layer_time',
  'slow_down_min_speed',
  'supertack_plate_temp',
  'supertack_plate_temp_initial_layer',
  'temperature_vitrification',
  'textured_plate_temp',
  'textured_plate_temp_initial_layer',
  'volumetric_speed_coefficients',
]);

export interface SlotPlan {
  /** source extruder -> new slot (1-based) */
  map: Map<number, number>;
  /** mixed assignments in slot order (slot = physical + 1 + index) */
  mixed: ColorAssignment[];
  total: number;
  /** physical slots the plan was made for */
  physical: number;
}

/** Physical slots of the active printer profile (5 for the built-in P3C). */
export const activePhysicalSlots = (): number =>
  getActivePrinter().physicalSlots;

export function planSlots(
  assignments: ColorAssignment[],
  physical: number = activePhysicalSlots(),
  /** source extruders the model really uses; assignments for any other extruder get no slot (no unused mixed slot) */
  used?: readonly number[],
): SlotPlan {
  const byExt = new Map<number, ColorAssignment>();
  const usedSet = used && used.length > 0 ? new Set(used) : undefined;
  for (const a of assignments)
    if (!usedSet || usedSet.has(a.sourceExtruder))
      byExt.set(a.sourceExtruder, a);
  const sorted = [...byExt.values()].sort(
    (a, b) => a.sourceExtruder - b.sourceExtruder,
  );
  const map = new Map<number, number>();
  const mixed: ColorAssignment[] = [];
  const slotOfKey = new Map<string, number>(); // identical recipes (merged colors) share one mixed slot
  for (const a of sorted) {
    if (a.recipe.slots.length === 1)
      map.set(a.sourceExtruder, a.recipe.slots[0]);
    else {
      const k = recipeKey(a.recipe);
      let slot = slotOfKey.get(k);
      if (slot === undefined) {
        mixed.push(a);
        slot = physical + mixed.length;
        slotOfKey.set(k, slot);
      }
      map.set(a.sourceExtruder, slot);
    }
  }
  return { map, mixed, total: physical + mixed.length, physical };
}

/** Project settings of `tpl` resized to `physical` + M filament slots (M = mixed slots of the plan). */
export function buildProjectSettings(
  tpl: ProjectTemplate,
  plan: SlotPlan,
  set?: FilamentSet,
  legacy = false,
): Settings {
  const T = tpl.settings;
  const n = (T.filament_colour as string[]).length;
  const N = plan.total;
  const P = plan.physical;
  // template filament whose values every mixed slot copies (the P3C template: its 6th, the first mixed one)
  const tMixed = (T.filament_is_mixed as string[] | undefined) ?? [];
  const firstMixed = tMixed.findIndex((m) => m === '1');
  // physical template slots (the P3C template: 5; its entries after them are mixed ones)
  const tPhys = firstMixed > 0 ? firstMixed : n;
  // slots beyond the template's physical ones copy its last PHYSICAL entry, never a mixed one
  const extra = P > tPhys;
  const mixedIdx = firstMixed > 0 ? tPhys : Math.min(P, n - 1);
  const tIdx = (i: number) =>
    i < P ? Math.min(i, extra ? tPhys - 1 : n - 1) : mixedIdx;
  const perFilament = (k: string, v: unknown[]) =>
    v.length >= n &&
    v.length % n === 0 &&
    (legacy || k.startsWith('filament_') || PER_FILAMENT_KEYS.has(k));
  const out: Settings = {};

  for (const [k, v] of Object.entries(T)) {
    if (!Array.isArray(v)) {
      out[k] = v;
      continue;
    }
    if (k === 'flush_volumes_matrix') {
      // one n x n matrix per extruder (dual-nozzle models write two)
      const blocks = v.length / (n * n);
      if (!Number.isInteger(blocks) || blocks < 1) {
        out[k] = v;
        continue;
      }
      const m: string[] = [];
      for (let b = 0; b < blocks; b++)
        for (let i = 0; i < N; i++)
          for (let j = 0; j < N; j++) {
            const ti = tIdx(i);
            let tj = tIdx(j);
            // same template filament for two different slots: use another template pair, not the (0) diagonal
            if (i !== j && ti === tj) tj = (ti + 1) % n;
            m.push(i !== j && n === 1 ? '280' : v[b * n * n + ti * n + tj]);
          }
      out[k] = m;
    } else if (
      (k === 'different_settings_to_system' || k === 'inherits_group') &&
      (legacy || v.length === n + 2)
    ) {
      // [process, filament_1..n, printer]
      const f = v.slice(1, 1 + n);
      const o = [v[0]];
      for (let i = 0; i < N; i++) o.push(f[tIdx(i)]);
      out[k] = o.concat(v.slice(1 + n));
    } else if (k === 'filament_self_index') {
      const b = v.length / n;
      const o: string[] = [];
      for (let i = 0; i < N; i++)
        for (let j = 0; j < b; j++) o.push(String(i + 1));
      out[k] = o;
    } else if (
      v.length > 0 &&
      (legacy ? !(v.length >= n && v.length % n === 0) : true) &&
      v.every(
        (s) =>
          typeof s === 'string' &&
          /^[A-Za-z_]+:[-\d.,]+$/.test(s) &&
          s.split(':')[1].split(',').length === n,
      ) &&
      (legacy || k.startsWith('filament_'))
    ) {
      // e.g. filament_dev_value_count: "name:v,v,v..." with one value per filament
      out[k] = v.map((s: string) => {
        const [name, csv] = s.split(':');
        const vals = csv.split(',');
        const o: string[] = [];
        for (let i = 0; i < N; i++) o.push(vals[tIdx(i)]);
        return name + ':' + o.join(',');
      });
    } else if (perFilament(k, v)) {
      const b = v.length / n;
      const o: unknown[] = [];
      for (let i = 0; i < N; i++)
        for (let j = tIdx(i) * b; j < (tIdx(i) + 1) * b; j++) o.push(v[j]);
      out[k] = o;
    } else out[k] = v;
  }

  // physical slots show the set's colors
  if (set)
    set.filaments.forEach((f, k) => {
      if (k >= P) return;
      for (const key of ['filament_colour', 'filament_multi_colour'])
        if (Array.isArray(out[key]))
          (out[key] as string[])[k] = f.hex.toUpperCase();
    });
  // a Bambu Studio without mixed-filament support has no such keys: create them
  for (const [key, def] of [
    ['filament_is_mixed', '0'],
    ['filament_mixed_components', ''],
    ['filament_mixed_sublayer_ratios', ''],
    ['filament_multi_colour', ''],
  ] as const)
    if (!Array.isArray(out[key]))
      out[key] = Array.from({ length: N }, (_, i) =>
        key === 'filament_multi_colour'
          ? ((out.filament_colour as string[])[i] ?? '#808080')
          : def,
      );

  // extra physical slots copied a physical template entry: make sure they are plain
  for (let i = tPhys; i < P; i++) {
    (out.filament_is_mixed as string[])[i] = '0';
    (out.filament_mixed_components as string[])[i] = '';
    (out.filament_mixed_sublayer_ratios as string[])[i] = '';
  }
  plan.mixed.forEach((a, k) => {
    const j = P + k;
    const pairs = a.recipe.slots
      .map((s, i) => [s, a.recipe.ratios[i]] as const)
      .sort((x, y) => x[0] - y[0]);
    (out.filament_is_mixed as string[])[j] = '1';
    (out.filament_mixed_components as string[])[j] = pairs
      .map((p) => p[0])
      .join(',');
    (out.filament_mixed_sublayer_ratios as string[])[j] = pairs
      .map((p) => p[1].toFixed(4))
      .join(',');
    (out.filament_colour as string[])[j] = a.previewHex;
    (out.filament_multi_colour as string[])[j] = a.previewHex;
  });
  if (set)
    applyFilamentTypes(out, set.filaments, [
      ...Array.from({ length: P }, (_, i) => i),
      ...plan.mixed.map((a) => Math.min(...a.recipe.slots) - 1),
    ]);
  return out;
}

/** The P3C project_settings object resized to 5 + M filament slots (kept for the built-in path). */
export const buildP3CSettings = (plan: SlotPlan): Settings =>
  buildProjectSettings(templateOf(P3C_PROFILE), plan, undefined, true);

/**
 * project_settings keys for every test or calibration print: purge waste must never go into infill, other
 * objects or support (it would mix other colors into the solid interiors the optics assume).
 */
export const TEST_PRINT_PROJECT_OVERRIDES: Record<string, string> = {
  flush_into_infill: '0',
  flush_into_objects: '0',
  flush_into_support: '0',
};

/** Files from the source project that must not survive into a P3C project. */
const isStale = (f: string) =>
  /^Metadata\/process_settings_\d+\.config$/.test(f) ||
  f === 'Metadata/filament_sequence.json' ||
  /^Metadata\/plate_\d+\.json$/.test(f);

/** What an export targets: a printer profile (template, physical slots) and the set whose colors fill the slots. */
export interface ExportContext {
  printer?: PrinterProfile;
  set?: FilamentSet;
  /** project_settings.config keys to force after the template is resized (e.g. wipe_tower_x, sub-layer mode). */
  projectOverrides?: Record<string, string | string[]>;
  /**
   * Source extruders of see-through groups that print in a clear or tinted filament slot (their assignments carry
   * that single slot). Every part of these extruders gets its own 100% infill setting (see markSeeThroughParts).
   */
  seeThroughExtruders?: readonly number[];
  /**
   * Paint the upward faces in the mix of their band (topFaceRule.ts; `optimizer.topRecipeFor`; `ensureTopRecipes`
   * first). The app's export of a model turns it on; calibration and test prints print exactly the recipes they are
   * given, so it is off unless asked for. Not for textured models.
   */
  topRecipe?: boolean;
  /** fill `TopFaceReport.capCounts` (slow on large models) */
  topCapCounts?: boolean;
  /** Called with what the top-recipe export did (faces painted, thin roofs kept, recipes that did not fit the slot budget). */
  onTopReport?: (r: TopExportReport) => void;
}

export interface TopExportReport extends TopFaceReport {
  /** wall recipes that got a top recipe */
  recipes: number;
  /** top recipes not added because Bambu Studio's mixed or total filament limit was reached */
  overBudget: number;
}

/**
 * Stage 3B: give each used wall recipe its top mix S (`topRecipeFor`) and middle mix M (`midRecipeFor`) a slot: a
 * single filament keeps its slot, a recipe already in the plan shares its slot, any other is appended as a mixed slot
 * while Bambu Studio's limits allow. All S come before all M, so M is dropped first; within each, largest predicted
 * gain first. With `used` (the slots on faces of each band) only mixes some face takes get a slot. Returns the extended plan and the maps wall slot -> top slot and wall slot -> middle slot.
 */
export function planTopSlots(
  plan: SlotPlan,
  assignments: readonly ColorAssignment[],
  seeThrough: ReadonlySet<number> = new Set(),
  used?: BandSlots,
): {
  plan: SlotPlan;
  topOf: Map<number, number>;
  midOf: Map<number, number>;
  overBudget: number;
} {
  const mixed = [...plan.mixed];
  const slotOfKey = new Map<string, number>();
  mixed.forEach((a, i) =>
    slotOfKey.set(recipeKey(a.recipe), plan.physical + i + 1),
  );
  const wall = new Map<number, ColorAssignment>();
  for (const a of assignments) {
    const slot = plan.map.get(a.sourceExtruder);
    // a see-through part keeps its recipe: a top mix chosen by colour would cover what shows through it
    if (
      slot !== undefined &&
      !wall.has(slot) &&
      !seeThrough.has(a.sourceExtruder)
    )
      wall.set(slot, a);
  }
  let overBudget = 0;
  const place = (
    choose: (r: Recipe) => TopChoice | undefined,
    onFaces?: ReadonlySet<number>,
  ): Map<number, number> => {
    const wanted = [...wall]
      .filter(([slot]) => !onFaces || onFaces.has(slot))
      .map(([slot, a]) => ({ slot, a, c: choose(a.recipe) }))
      .filter((x) => x.c && recipeKey(x.c.recipe) !== recipeKey(x.a.recipe))
      .sort((x, y) => y.c!.deR - y.c!.de - (x.c!.deR - x.c!.de));
    const of = new Map<number, number>();
    for (const { slot, a, c } of wanted) {
      const s = c!.recipe;
      if (s.slots.length === 1) {
        of.set(slot, s.slots[0]);
        continue;
      }
      const k = recipeKey(s);
      let sl = slotOfKey.get(k);
      if (sl === undefined) {
        if (
          mixed.length + 1 > MAX_STUDIO_MIXED ||
          plan.physical + mixed.length + 1 > MAX_STUDIO_TOTAL
        ) {
          overBudget++;
          continue;
        }
        mixed.push({
          sourceExtruder: a.sourceExtruder,
          recipe: s,
          previewHex: previewHex(s),
        });
        sl = plan.physical + mixed.length;
        slotOfKey.set(k, sl);
      }
      of.set(slot, sl);
    }
    return of;
  };
  const topOf = place(topRecipeFor, used?.top);
  const midOf = place(midRecipeFor, used?.mid);
  return {
    plan: { ...plan, mixed, total: plan.physical + mixed.length },
    topOf,
    midOf,
    overBudget,
  };
}

/**
 * The top and middle mixes of a model export, for the preview and the print estimate: `tops` maps a source extruder to
 * its S where faces are repainted; `keepR` lists the extruders whose S faces stay in the wall recipe (textured model,
 * see-through, no slot left within Studio's limits). `mids` and `keepMidR` are the same for M. The same plan as
 * `exportP3C` with `topRecipe`, given the preview's decision per triangle `topMask` (without it every colour counts as
 * on faces of both bands).
 */
export function topRecipesOf(
  model: Pick<LoadedModel, 'raw' | 'usedExtruders'> &
    Partial<Pick<LoadedModel, 'states'>>,
  assignments: readonly ColorAssignment[],
  seeThroughExtruders: Iterable<number> = [],
  printer: PrinterProfile = getActivePrinter(),
  topMask?: ArrayLike<number>,
): {
  tops: Record<number, Recipe>;
  keepR: Set<number>;
  mids: Record<number, Recipe>;
  keepMidR: Set<number>;
} {
  if ((model.raw as { kind?: string } | undefined)?.kind === 'textured') {
    const all = () => new Set(assignments.map((a) => a.sourceExtruder));
    return { tops: {}, keepR: all(), mids: {}, keepMidR: all() };
  }
  const seeThrough = new Set(seeThroughExtruders);
  const base = planSlots(
    [...assignments],
    printer.physicalSlots,
    model.usedExtruders,
  );
  let used: BandSlots | undefined;
  if (topMask && model.states) {
    used = { top: new Set(), mid: new Set() };
    for (let t = 0; t < topMask.length; t++) {
      const band = topMask[t];
      if (band !== TOP_PAINT && band !== TOP_MID) continue;
      const slot = base.map.get(model.states[t] || model.usedExtruders[0]);
      if (slot !== undefined)
        (band === TOP_MID ? used.mid : used.top).add(slot);
    }
  }
  const { plan, topOf, midOf } = planTopSlots(
    base,
    assignments,
    seeThrough,
    used,
  );
  const painted = (
    of: ReadonlyMap<number, number>,
    choose: (r: Recipe) => TopChoice | undefined,
  ) => {
    const recipes: Record<number, Recipe> = {};
    const keep = new Set(seeThrough);
    for (const a of assignments) {
      const slot = base.map.get(a.sourceExtruder);
      const to = slot === undefined ? undefined : of.get(slot);
      const s = choose(a.recipe)?.recipe;
      if (!s || seeThrough.has(a.sourceExtruder)) continue;
      if (to !== undefined)
        recipes[a.sourceExtruder] =
          to > plan.physical ? plan.mixed[to - plan.physical - 1].recipe : s;
      else if (recipeKey(s) !== recipeKey(a.recipe)) keep.add(a.sourceExtruder);
    }
    return { recipes, keep };
  };
  const s = painted(topOf, topRecipeFor);
  const m = painted(midOf, midRecipeFor);
  return { tops: s.recipes, keepR: s.keep, mids: m.recipes, keepMidR: m.keep };
}

/**
 * Part-level settings written on a see-through part: the keys the swatch and calibration prints use (100% zig-zag
 * infill, shells high enough that the whole part is shell, see SEE_THROUGH_SHELL_LAYERS).
 */
export const SEE_THROUGH_PART_SETTINGS: Record<string, string> = {
  sparse_infill_density: `${SEE_THROUGH_INFILL_PCT}%`,
  sparse_infill_pattern: SEE_THROUGH_INFILL_PATTERN,
  top_shell_layers: String(SEE_THROUGH_SHELL_LAYERS),
  bottom_shell_layers: String(SEE_THROUGH_SHELL_LAYERS),
};

/** Rewrite the value of every `<metadata key="extruder" .../>` of a model_settings.config through `map`. */
function remapExtruderMetadata(
  ms: string,
  map: (source: number) => number,
): string {
  let out = ms;
  const hits = configMetadata(ms)
    .filter(
      (t) => t.attrs.key === 'extruder' && /^\s*\d+/.test(t.attrs.value ?? ''),
    )
    .reverse();
  for (const t of hits) {
    const attrs = {
      ...t.attrs,
      value: String(map(parseInt(t.attrs.value, 10))),
    };
    const text = Object.entries(attrs)
      .map(
        ([k, v]) =>
          `${k}="${v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')}"`,
      )
      .join(' ');
    out = out.slice(0, t.start) + `<metadata ${text}/>` + out.slice(t.end);
  }
  return out;
}

/** `<metadata key=.. value=../>` lines for `settings`, replacing any line of the same key already in `body`. */
function withMetadata(
  body: string,
  settings: Record<string, string>,
  indent: string,
): string {
  let out = body;
  const add: string[] = [];
  for (const [k, v] of Object.entries(settings)) {
    const line = `<metadata key="${k}" value="${v}"/>`;
    const hit = configMetadata(out).find((t) => t.attrs.key === k);
    if (hit) out = out.slice(0, hit.start) + line + out.slice(hit.end);
    else add.push(indent + line);
  }
  return add.length
    ? out.replace(/\s*$/, '') + '\n' + add.join('\n') + '\n'
    : out;
}

/**
 * Write the see-through infill setting (SEE_THROUGH_PART_SETTINGS) on every part whose SOURCE extruder is in
 * `extruders`, in the text of Metadata/model_settings.config (call it BEFORE the extruder remap). A part without
 * its own extruder uses its object's (default 1). An object without parts gets the setting on the object itself.
 * Returns the new text; the number of marked parts is in `marked`.
 */
export function markSeeThroughParts(
  ms: string,
  extruders: ReadonlySet<number>,
): { text: string; marked: number } {
  let marked = 0;
  let text = '';
  let cursor = 0;
  for (const o of scanConfigObjects(ms)) {
    const firstPart = o.parts.length ? o.parts[0].start : o.closeStart;
    const objExt = extruderOf(ms.slice(o.openEnd, firstPart)) ?? 1;
    text += ms.slice(cursor, o.openEnd);
    cursor = o.end;
    if (!o.parts.length) {
      const body = ms.slice(o.openEnd, o.closeStart);
      if (!extruders.has(objExt)) text += body;
      else {
        marked++;
        text += withMetadata(body, SEE_THROUGH_PART_SETTINGS, '    ');
      }
      text += ms.slice(o.closeStart, o.end);
      continue;
    }
    let at = o.openEnd;
    for (const pt of o.parts) {
      text += ms.slice(at, pt.start);
      at = pt.end;
      const whole = ms.slice(pt.start, pt.end);
      // negative parts, modifiers and support volumes print nothing: leave them as they are
      const ext = pt.selfClose
        ? undefined
        : extruderOf(ms.slice(pt.openEnd, pt.closeStart));
      if (
        isNonPrintedSubtype(pt.attrs.subtype) ||
        !extruders.has(ext ?? objExt)
      ) {
        text += whole;
        continue;
      }
      marked++;
      const open = ms.slice(pt.start, pt.openEnd).replace(/\s*\/>$/, '>');
      const content = withMetadata(
        pt.selfClose ? '\n' : ms.slice(pt.openEnd, pt.closeStart),
        SEE_THROUGH_PART_SETTINGS,
        '      ',
      );
      text += `${open}${content}    </part>`;
    }
    text += ms.slice(at, o.end);
  }
  text += ms.slice(cursor);
  return { text, marked };
}

/**
 * Print-head keys of a P3C-shaped template resized to `heads` heads (Maia's 6-head P3C project differs from
 * the 5-head one only here, plus the per-filament arrays): without them Studio shows a custom printer.
 */
export function applyHeadCount(settings: Settings, heads: number): void {
  const slot = settings.extruder_nozzle_slot;
  if (!Array.isArray(slot) || slot.length === heads) return;
  const rep = <T>(a: unknown, fallback: T): T[] =>
    Array.from({ length: heads }, (_, i) =>
      Array.isArray(a) && a.length
        ? (a[Math.min(i, a.length - 1)] as T)
        : fallback,
    );
  settings.extruder_nozzle_slot = Array.from({ length: heads }, (_, i) =>
    String(i),
  );
  settings.extruder_nozzle_diameter = rep(
    settings.extruder_nozzle_diameter,
    '0.4',
  );
  settings.extruder_nozzle_volume_type = rep(
    settings.extruder_nozzle_volume_type,
    'Standard',
  );
  if (settings.extruder_nozzle_count !== undefined)
    settings.extruder_nozzle_count = [String(heads)];
  for (const k of ['extruder_nozzle_stats', 'extruder_nozzle_stats_new'])
    if (Array.isArray(settings[k])) settings[k] = [`Standard#${heads}`];
}

/** Settings/identity files shared by both export paths (painted-3mf and from-scratch textured). */
function projectSettingsOf(
  plan: SlotPlan,
  printer: PrinterProfile,
  set?: FilamentSet,
  overrides?: ExportContext['projectOverrides'],
): Settings {
  const tpl = templateOf(printer);
  const settings = buildProjectSettings(
    tpl,
    plan,
    set,
    // bundled templates are P3C-shaped (29 filament slots), uploaded ones are read generically
    !!printer.builtin || !printer.template,
  );
  if (!printer.template && (printer.modelId ?? P3C_ID) === P3C_ID)
    applyHeadCount(settings, printer.physicalSlots);
  if (overrides) Object.assign(settings, overrides);
  return settings;
}

async function writeProject(
  zip: JSZip,
  plan: SlotPlan,
  printer: PrinterProfile,
  set?: FilamentSet,
  overrides?: ExportContext['projectOverrides'],
): Promise<void> {
  const tpl = templateOf(printer);
  const settings = projectSettingsOf(plan, printer, set, overrides);
  zip.file(
    'Metadata/project_settings.config',
    JSON.stringify(settings, null, 4),
  );
  zip.file('Metadata/slice_info.config', tpl.sliceInfo);
  if (!printer.builtin)
    for (const f of Object.keys(zip.files))
      if (/^Metadata\/filament_settings_\d+\.config$/.test(f)) zip.remove(f);
  for (const f of tpl.filamentSettings) zip.file(f.file, f.text);
  for (const f of Object.keys(zip.files)) if (isStale(f)) zip.remove(f);
}

export const exportP3C: ExportFn = async (model, assignments, ctx) => {
  const printer = ctx?.printer ?? getActivePrinter();
  const application = templateOf(printer).application;
  if (printer.physicalSlots > MAX_PHYSICAL_SLOTS)
    throw new Error(
      `Bambu Studio takes at most ${MAX_PHYSICAL_SLOTS} physical filaments, the printer profile has ${printer.physicalSlots}.`,
    );
  const basePlan = planSlots(
    assignments,
    printer.physicalSlots,
    model.usedExtruders,
  );
  const textured = (model.raw as { kind?: string }).kind === 'textured';
  const topOn = !textured && ctx?.topRecipe === true;
  const plan = basePlan;
  if (plan.mixed.length > MAX_STUDIO_MIXED)
    throw new Error(
      `Bambu Studio takes at most ${MAX_STUDIO_MIXED} mixed filaments, this export needs ${plan.mixed.length}. Reduce the number of mixed filaments (Max mixed filaments).`,
    );
  if (plan.total > MAX_STUDIO_TOTAL)
    throw new Error(
      `Bambu Studio takes at most ${MAX_STUDIO_TOTAL} filaments in total (physical plus mixed), this export needs ${plan.total}.`,
    );
  // unmapped colors fall back to the white filament; without one to print with, to the filament nearest to the
  // source colour (the checklist says so)
  const set = ctx?.set ?? getActiveFilamentSet();
  const white = getRoles().white;
  const standIn = (s: number): number =>
    white !== undefined && !set?.filaments[white - 1]?.calibrationOnly
      ? white
      : fallbackSlot(set, model.sourcePalette[s - 1]);
  const slotOf = (s: number) => (s === 0 ? 0 : (plan.map.get(s) ?? standIn(s)));
  const gen = (z: JSZip) =>
    z.generateAsync({
      type: 'uint8array',
      compression: 'DEFLATE',
      compressionOptions: { level: 3 },
    });

  if (textured) {
    const zip = buildTexturedPackage(
      model.raw as TexturedRaw,
      (s) => slotOf(s) || standIn(1),
      application,
    );
    await writeProject(
      zip,
      plan,
      printer,
      ctx?.set ?? getActiveFilamentSet(),
      ctx?.projectOverrides,
    );
    await applyOrientation(zip, model.orient);
    return gen(zip);
  }

  const raw = model.raw as RawModel;
  // A real copy: JSZip's clone() shares the file table, so editing the clone edited the loaded model and a second
  // export (after changing a colour or a see-through setting) started from the first export's files.
  const zip = new JSZip();
  for (const [name, f] of Object.entries(raw.zip.files))
    if (f.dir) zip.file(name, null, { dir: true, date: f.date });
    else zip.file(name, await f.async('uint8array'), { date: f.date });

  // 1. project settings + template identity files; with top and middle mixes after step 5, which decides the slots
  const writeFinal = (final: SlotPlan) =>
    writeProject(
      zip,
      final,
      printer,
      ctx?.set ?? getActiveFilamentSet(),
      ctx?.projectOverrides,
    );
  if (!topOn) await writeFinal(plan);
  // 2. paint_color remap in every model file; a PrusaSlicer slic3rpe:mmu_segmentation becomes a Bambu paint_color
  const caches = {
    bambu: new Map<string, string>(),
    prusa: new Map<string, string>(),
  };
  const fix = (s: string, dialect: PaintDialect) => {
    const cache = caches[dialect];
    let r = cache.get(s);
    if (r === undefined) {
      r = remapPaintString(s, slotOf, dialect, 'bambu');
      cache.set(s, r);
    }
    return r;
  };
  const modelNames = Object.keys(zip.files).filter(
    (f) => f.endsWith('.model') && !zip.files[f].dir,
  );
  for (const name of modelNames) {
    const text = await zip.file(name)!.async('string');
    if (
      !text.includes('paint_color') &&
      !text.includes('slic3rpe:mmu_segmentation')
    )
      continue;
    zip.file(
      name,
      text.replace(
        /\s(paint_color|slic3rpe:mmu_segmentation)\s*=\s*(?:"([^"]*)"|'([^']*)')/g,
        (_m, k: string, d: string | undefined, sq: string | undefined) => {
          const s = d ?? sq ?? '';
          const r = fix(s, k === 'paint_color' ? 'bambu' : 'prusa');
          return r ? ` paint_color="${r}"` : '';
        },
      ),
    );
  }

  // 3. object/part extruder metadata
  const msFile = zip.file('Metadata/model_settings.config');
  if (msFile) {
    let ms = await msFile.async('string');
    // see-through parts: their own 100% infill (source extruder numbers, so before the remap)
    if (ctx?.seeThroughExtruders?.length)
      ms = markSeeThroughParts(ms, new Set(ctx.seeThroughExtruders)).text;
    ms = remapExtruderMetadata(ms, (v) => slotOf(v) || standIn(1));
    // objects without an object-level extruder default to extruder 1 in the source
    const missing = scanConfigObjects(ms)
      .filter(
        (o) =>
          extruderOf(
            ms.slice(
              o.openEnd,
              o.parts.length ? o.parts[0].start : o.closeStart,
            ),
          ) === undefined,
      )
      .reverse();
    for (const o of missing) {
      const ins = `\n    <metadata key="extruder" value="${slotOf(1) || standIn(1)}"/>`;
      ms = ms.slice(0, o.openEnd) + ins + ms.slice(o.openEnd);
    }
    zip.file('Metadata/model_settings.config', ms);
  } else if (slotOf(1) !== 1 || ctx?.seeThroughExtruders?.includes(1)) {
    // No model_settings: objects default to extruder 1, so record the remapped slot explicitly.
    const root = (await zip.file('3D/3dmodel.model')?.async('string')) ?? '';
    const build = /<build\b[\s\S]*?<\/build>/.exec(root)?.[0] ?? '';
    const ids = [
      ...new Set([...build.matchAll(/objectid="([^"]*)"/g)].map((x) => x[1])),
    ];
    const slot = slotOf(1) || standIn(1);
    // written with source extruder 1, marked, then remapped like the file path above
    let text = `<?xml version="1.0" encoding="UTF-8"?>\n<config>\n${ids
      .map(
        (id) =>
          `  <object id="${id}">\n    <metadata key="extruder" value="1"/>\n  </object>\n`,
      )
      .join('')}</config>\n`;
    if (ctx?.seeThroughExtruders?.includes(1))
      text = markSeeThroughParts(text, new Set([1])).text;
    text = remapExtruderMetadata(text, () => slot);
    zip.file('Metadata/model_settings.config', text);
  }

  // 4. slicer version in the root model
  const rootFile = zip.file('3D/3dmodel.model');
  if (rootFile) {
    const t = await rootFile.async('string');
    zip.file(
      '3D/3dmodel.model',
      t.replace(
        /(<metadata name="Application">)[^<]*(<\/metadata>)/,
        `$1${application}$2`,
      ),
    );
  }

  // 5. print orientation: composed into the build items before the top faces are chosen, so the world-up angle of
  // paintTopFaces is the oriented one
  await applyOrientation(zip, model.orient);

  if (topOn) {
    const see = new Set(ctx?.seeThroughExtruders);
    let tops = planTopSlots(plan, assignments, see);
    let rep: TopFaceReport = {
      repainted: 0,
      mid: 0,
      candidates: 0,
      thin: 0,
      shared: 0,
      capCounts: [],
    };
    if (tops.topOf.size + tops.midOf.size) {
      // the process of the project (template plus overrides; the mixed slots do not change it), as the preview reads it
      const settings = projectSettingsOf(
        plan,
        printer,
        ctx?.set ?? getActiveFilamentSet(),
        ctx?.projectOverrides,
      );
      rep = await paintTopFaces(
        zip,
        (used) => {
          tops = planTopSlots(plan, assignments, see, used);
          return { top: tops.topOf, mid: tops.midOf };
        },
        processOf(
          settings,
          (model.raw as { settings?: Record<string, string> }).settings,
        ),
        ctx?.topCapCounts,
      );
    }
    await writeFinal(tops.plan);
    ctx?.onTopReport?.({
      ...rep,
      recipes: new Set([...tops.topOf.keys(), ...tops.midOf.keys()]).size,
      overBudget: tops.overBudget,
    });
  }

  return gen(zip);
};
