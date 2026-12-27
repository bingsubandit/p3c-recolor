// The export build itself, free of app state: everything that depends on the active printer, set or colour table is
// resolved by `export.ts` into an `ExportJob` of plain data, so the same code runs on the page and in the export worker.
import JSZip from 'jszip';
import type { ColorAssignment, Recipe } from '../types';
import {
  configMetadata,
  extruderOf,
  isNonPrintedSubtype,
  scanConfigObjects,
} from './load';
import { remapPaintString, type PaintDialect } from './paint';
import { recipeKey } from '../recipeKey';
import { processOf } from '../printEstimate';
import {
  noTopFaces,
  prepareTopFaces,
  type BandSlots,
  type TopFaceReport,
} from './topFaces';
import {
  BAND_WALL,
  DESIGN_ANGLES,
  nearestKept,
  PAINT_SLICES,
} from '../topFaceRule';
import { assembleProject } from './assemble';
import { carve, type Share } from './carve';
import {
  placeObjects,
  plateCount,
  plateOrigin,
  plateSettings,
  type boxOf,
} from '../scene/position';
import type { ColourMap } from '../scene/scene';
import { firstValue } from '../printerLimits';
import { applyOrientation } from './orient';
import { buildTexturedPackage } from '../textured/export3mf';
import type { TexturedRaw } from '../textured/types';
import type { ProjectTemplate, Settings } from '../printers';
import { MAX_STUDIO_MIXED, MAX_STUDIO_TOTAL } from '../printerLimits';
import type { SetFilament } from '../filaments';
import {
  SEE_THROUGH_INFILL_PATTERN,
  SEE_THROUGH_INFILL_PCT,
  SEE_THROUGH_SHELL_LAYERS,
} from '../seeThroughPrint';
import { applyFilamentTypes } from './filamentTypes';
import { flushMatrix } from './flushVolumes';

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

export function planSlots(
  assignments: ColorAssignment[],
  physical: number,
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
  set?: { filaments: readonly SetFilament[] },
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
    applyFilamentTypes(
      out,
      set.filaments,
      [
        ...Array.from({ length: P }, (_, i) => i),
        ...plan.mixed.map((a) => Math.min(...a.recipe.slots) - 1),
      ],
      P,
      legacy ? T : undefined,
    );
  // purge volumes follow the colours where filaments share a nozzle; on the P3C each has its own head and the
  // template's matrix changes nothing in the slice (docs/bambu-studio-notes.md)
  if (set && legacy && out.printer_model !== 'Bambu Lab P3C') {
    const block = flushMatrix(
      String(out.printer_model),
      out.filament_colour as string[],
    );
    const matrix = out.flush_volumes_matrix;
    // one block per nozzle
    if (block && Array.isArray(matrix))
      out.flush_volumes_matrix = matrix.map((_, i) => block[i % block.length]);
  }
  return out;
}

/** Files from the source project that must not survive into a P3C project. */
const isStale = (f: string) =>
  /^Metadata\/process_settings_\d+\.config$/.test(f) ||
  f === 'Metadata/filament_sequence.json' ||
  /^Metadata\/plate_\d+\.json$/.test(f);

export interface TopExportReport extends TopFaceReport {
  /** wall recipes that got a mix of a band */
  recipes: number;
  /** mixes of a band not added because Bambu Studio's mixed or total filament limit was reached */
  overBudget: number;
}
/** The mixes of a wall recipe by band (`optimizer.bandChoices`, `threeChoices`), and the preview colour of a mix. */
export interface TopChooser {
  five: (r: Recipe) => readonly (TopChoice | undefined)[];
  three: (r: Recipe) => readonly (TopChoice | undefined)[];
  hex: (r: Recipe) => string;
}
const FIVE_BANDS = [0, 1, 2, 3];
/** `optimizer.THREE_BANDS` */
const THREE_BANDS = [0, 2];
/** The part of `optimizer.TopChoice` the slot plan reads. */
export type TopChoice = { recipe: Recipe; de: number; deR: number };
/** `TopChooser` as data: by `recipeKey` of the wall recipe, and of the mix for its colour. */
export interface TopChoices {
  five: Record<string, readonly (TopChoice | undefined)[]>;
  three: Record<string, readonly (TopChoice | undefined)[]>;
  hex: Record<string, string>;
}
export const chooserOf = (c: TopChoices): TopChooser => ({
  five: (r) => c.five[recipeKey(r)] ?? [],
  three: (r) => c.three[recipeKey(r)] ?? [],
  hex: (r) => c.hex[recipeKey(r)],
});

/** What of a printer profile the build reads. */
export interface ExportPrinter {
  template: ProjectTemplate;
  physical: number;
  /** read the template as P3C-shaped (bundled templates) */
  legacy: boolean;
  /** resize the print-head keys to this many heads */
  heads?: number;
  /** keep the source file's filament_settings files */
  keepFilamentFiles: boolean;
}

export interface ZipEntry {
  name: string;
  dir: boolean;
  date: Date;
  data?: Uint8Array;
}

export interface ExportSource {
  content:
    | {
        kind: 'painted';
        files: ZipEntry[] /** only these items of the file, whose `files` other sources have too */;
        share?: Share;
      }
    | { kind: 'textured'; raw: TexturedRaw };
  /** of a project of several: the object's name, its box as oriented, and its extruder -> colour id */
  name?: string;
  box?: ReturnType<typeof boxOf>;
  colours?: ColourMap;
  /** object settings of the file that the top rule's process reads */
  settings?: Record<string, string>;
  orient?: number[];
  usedExtruders: number[];
  seeThrough?: readonly number[];
  /** slot of a source extruder without an assignment (index = extruder), and of one beyond the list */
  standIns: number[];
  standIn: number;
}

export interface ExportJob {
  /** the objects in list order; assignments and see-through are by colour id (one source: its own extruders) */
  sources: ExportSource[];
  assignments: ColorAssignment[];
  printer: ExportPrinter;
  filaments?: readonly SetFilament[];
  overrides?: Record<string, string | string[]>;
  topRecipe: boolean;
  choices: TopChoices;
  topCapCounts?: boolean;
}

export interface ExportOutput {
  bytes: Uint8Array;
  /** present when the top and middle mixes were painted */
  top?: TopExportReport;
}

/** What a colour prints on its upward faces: a mix per design angle it has, and per slice the one it takes. */
interface Offer {
  slot: number;
  a: ColorAssignment;
  /** the design angles a slice of this colour takes, with their band and mix */
  takes: { band: number; c: TopChoice }[];
  /** the design angles that stay as the wall recipe: its own mix, or none known */
  wallAt: number[];
  /** by slice: the index into `takes`, undefined for the wall recipe */
  bySlice: (number | undefined)[];
}

/**
 * The mixes of one colour as far as faces take them: every slice takes the nearest of the `designs` bands (and the
 * wall's, R).
 */
function offerOf(
  slot: number,
  a: ColorAssignment,
  choices: readonly (TopChoice | undefined)[],
  designs: readonly number[],
  used: BandSlots | undefined,
): Offer {
  const kept = [...designs, BAND_WALL].map((b) => DESIGN_ANGLES[b]);
  const same = (c: TopChoice | undefined) =>
    !c || recipeKey(c.recipe) === recipeKey(a.recipe);
  const takes: Offer['takes'] = [];
  const bySlice = Array.from({ length: PAINT_SLICES }, (_, s) => {
    if (used && !used[s].has(slot)) return undefined;
    const band = DESIGN_ANGLES.indexOf(nearestKept(s, kept) as 0);
    const c = choices[band];
    if (!c || same(c)) return undefined;
    let at = takes.findIndex((x) => x.band === band);
    if (at < 0) at = takes.push({ band, c }) - 1;
    return at;
  });
  const wallAt = designs.filter((b) => same(choices[b]));
  return {
    slot,
    a,
    takes,
    wallAt: wallAt.map((b) => DESIGN_ANGLES[b]),
    bySlice,
  };
}

const gainOf = (c: TopChoice) => c.deR - c.de;

/** The mixed recipes of `offers` that `plan` does not have yet. */
function newMixes(plan: SlotPlan, offers: readonly Offer[]): number {
  const have = new Set(plan.mixed.map((a) => recipeKey(a.recipe)));
  const add = new Set<string>();
  for (const o of offers)
    for (const { c } of o.takes)
      if (c.recipe.slots.length > 1 && !have.has(recipeKey(c.recipe)))
        add.add(recipeKey(c.recipe));
  return add.size;
}

/**
 * Stage 3B: give each used wall recipe the mixes of its upward faces slots: a single filament keeps its slot, a recipe
 * already in the plan shares its slot, any other is appended as a mixed slot. With `used` (the slots on faces of each
 * slice) only mixes some face takes get a slot. When all five-band mixes (`TopChooser.five`) do not fit Bambu Studio's
 * limits, every colour starts from its three mixes (`TopChooser.three`: flat, 45 degrees, R) and takes the five-band
 * ones, the largest gain of the two added bands first, while they fit; where the three do not fit either, the flat
 * mixes come first, then those of 45 degrees, the largest gain first. A face whose mix got no slot takes the nearest
 * design angle that has one (R at least). Returns the extended plan and, per slice, the map wall slot -> slot.
 */
export function planTopSlots(
  plan: SlotPlan,
  assignments: readonly ColorAssignment[],
  seeThrough: ReadonlySet<number> = new Set(),
  used: BandSlots | undefined,
  choose: TopChooser,
): {
  plan: SlotPlan;
  bandOf: Map<number, number>[];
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
  const fits = (offers: readonly Offer[]) => {
    const n = mixed.length + newMixes(plan, offers);
    return n <= MAX_STUDIO_MIXED && plan.physical + n <= MAX_STUDIO_TOTAL;
  };
  const colours = [...wall];
  const five = colours.map(([slot, a]) =>
    offerOf(slot, a, choose.five(a.recipe), FIVE_BANDS, used),
  );
  let offers = five;
  if (!fits(five)) {
    offers = colours.map(([slot, a]) =>
      offerOf(slot, a, choose.three(a.recipe), THREE_BANDS, used),
    );
    // what the two added bands gain over the wall recipe
    const extra = (o: Offer) =>
      o.takes.reduce((n, x) => n + (x.band % 2 ? gainOf(x.c) : 0), 0);
    const order = five
      .map((o, i) => ({ i, g: extra(o) }))
      .sort((x, y) => y.g - x.g);
    for (const { i } of order) {
      const next = offers.map((o, k) => (k === i ? five[i] : o));
      if (fits(next)) offers = next;
    }
  }

  // slots: flat mixes first, then 45 degrees, then the added bands; each the largest gain first
  const rank = [0, 2, 1, 3];
  const wanted = offers
    .flatMap((o) => o.takes.map((x, at) => ({ o, at, ...x })))
    .sort(
      (x, y) =>
        rank.indexOf(x.band) - rank.indexOf(y.band) ||
        gainOf(y.c) - gainOf(x.c),
    );
  const placed = new Map<Offer, Map<number, number>>(
    offers.map((o) => [o, new Map()]),
  );
  for (const { o, at, c } of wanted) {
    const s = c.recipe;
    if (s.slots.length === 1) {
      placed.get(o)!.set(at, s.slots[0]);
      continue;
    }
    const k = recipeKey(s);
    let sl = slotOfKey.get(k);
    if (sl === undefined) {
      if (
        mixed.length + 1 > MAX_STUDIO_MIXED ||
        plan.physical + mixed.length + 1 > MAX_STUDIO_TOTAL
      )
        continue;
      mixed.push({
        sourceExtruder: o.a.sourceExtruder,
        recipe: s,
        previewHex: choose.hex(s),
      });
      sl = plan.physical + mixed.length;
      slotOfKey.set(k, sl);
    }
    placed.get(o)!.set(at, sl);
  }

  const bandOf = Array.from(
    { length: PAINT_SLICES },
    () => new Map<number, number>(),
  );
  for (const o of offers) {
    const slots = placed.get(o)!;
    // a mix without a slot: the nearest design angle that has one
    const kept = [
      ...o.takes.flatMap((x, at) =>
        slots.has(at) ? [DESIGN_ANGLES[x.band]] : [],
      ),
      ...o.wallAt,
      DESIGN_ANGLES[BAND_WALL],
    ];
    o.bySlice.forEach((at, s) => {
      if (at === undefined) return;
      let sl = slots.get(at);
      if (sl === undefined) {
        const near = nearestKept(s, kept);
        const other = o.takes.findIndex((x) => DESIGN_ANGLES[x.band] === near);
        sl = slots.get(other);
      }
      if (sl !== undefined) bandOf[s].set(o.slot, sl);
    });
  }
  // the mixes of the five-band plan that are not printed
  const overBudget = five.reduce((n, o, i) => {
    const slots = placed.get(offers[i])!;
    const got = new Set(
      offers[i].takes.flatMap((x, at) =>
        slots.has(at) ? [recipeKey(x.c.recipe)] : [],
      ),
    );
    return n + o.takes.filter((x) => !got.has(recipeKey(x.c.recipe))).length;
  }, 0);
  return {
    plan: { ...plan, mixed, total: plan.physical + mixed.length },
    bandOf,
    overBudget,
  };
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
function projectSettingsOf(plan: SlotPlan, job: ExportJob): Settings {
  const { printer } = job;
  const settings = buildProjectSettings(
    printer.template,
    plan,
    job.filaments && { filaments: job.filaments },
    printer.legacy,
  );
  if (printer.heads !== undefined) applyHeadCount(settings, printer.heads);
  if (job.overrides) Object.assign(settings, job.overrides);
  return settings;
}

async function writeProject(
  zip: JSZip,
  plan: SlotPlan,
  job: ExportJob,
  plates = 1,
): Promise<void> {
  const tpl = job.printer.template;
  const settings = projectSettingsOf(plan, job);
  // one tower position per plate: with a single one Bambu Studio puts the tower of the second plate elsewhere
  if (plates > 1)
    for (const k of ['wipe_tower_x', 'wipe_tower_y']) {
      const v = settings[k];
      settings[k] = Array(plates).fill(Array.isArray(v) ? v[0] : v);
    }
  zip.file(
    'Metadata/project_settings.config',
    JSON.stringify(settings, null, 4),
  );
  zip.file('Metadata/slice_info.config', tpl.sliceInfo);
  if (!job.printer.keepFilamentFiles)
    for (const f of Object.keys(zip.files))
      if (/^Metadata\/filament_settings_\d+\.config$/.test(f)) zip.remove(f);
  for (const f of tpl.filamentSettings) zip.file(f.file, f.text);
  for (const f of Object.keys(zip.files)) if (isStale(f)) zip.remove(f);
}

const colourOf = (source: ExportSource, e: number): number =>
  source.colours?.[e] ?? e;

const slotsOf =
  (source: ExportSource, plan: SlotPlan) =>
  (s: number): number =>
    s === 0
      ? 0
      : (plan.map.get(colourOf(source, s)) ??
        source.standIns[s] ??
        source.standIn);

const compress = (z: JSZip) =>
  z.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
    compressionOptions: { level: 3 },
  });

/**
 * One source as a package in the export's slots, oriented, with the slicer version in its root model; without the
 * project files.
 */
async function writeSource(
  source: ExportSource,
  slotOf: (s: number) => number,
  application: string,
): Promise<JSZip> {
  const standIn = (s: number) => source.standIns[s] ?? source.standIn;
  const { content, seeThrough } = source;
  if (content.kind === 'textured') {
    const zip = buildTexturedPackage(
      content.raw,
      (s) => slotOf(s) || standIn(1),
      application,
    );
    await applyOrientation(zip, source.orient);
    return zip;
  }
  const zip = new JSZip();
  for (const f of content.files)
    if (f.dir) zip.file(f.name, null, { dir: true, date: f.date });
    else zip.file(f.name, f.data!, { date: f.date });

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
    if (seeThrough?.length)
      ms = markSeeThroughParts(ms, new Set(seeThrough)).text;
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
  } else if (slotOf(1) !== 1 || seeThrough?.includes(1)) {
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
    if (seeThrough?.includes(1))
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
  await applyOrientation(zip, source.orient);

  return zip;
}

/** The sources with each share's own package instead of the files of the whole source. */
async function carved(
  sources: readonly ExportSource[],
): Promise<ExportSource[]> {
  const byFile = new Map<ZipEntry[], number[]>();
  sources.forEach(({ content }, i) => {
    if (content.kind !== 'painted' || !content.share) return;
    const of = byFile.get(content.files);
    if (of) of.push(i);
    else byFile.set(content.files, [i]);
  });
  const out = [...sources];
  for (const [files, at] of byFile) {
    const packages = await carve(
      files,
      at.map((i) => (sources[i].content as { share: Share }).share),
    );
    at.forEach((i, k) => {
      out[i] = {
        ...sources[i],
        content: { kind: 'painted', files: packages[k] },
      };
    });
  }
  return out;
}

/** The files of one plan: the one source's own package, or the sources assembled over their plates. */
async function packageOf(
  job: ExportJob,
  zips: JSZip[],
  plan: SlotPlan,
): Promise<{ zip: JSZip; plates: number }> {
  // only a source with a box is placed; the other keeps its place in its file, with the plates of its file
  if (!job.sources[0].box) {
    const ms = await zips[0]
      .file('Metadata/model_settings.config')
      ?.async('string');
    return { zip: zips[0], plates: ms?.match(/<plate>/g)?.length ?? 1 };
  }
  const settings = projectSettingsOf(plan, job);
  const bed = plateSettings(settings);
  const boxes = job.sources.map((s) => s.box!);
  const places = placeObjects(boxes, bed);
  const plates = plateCount(places);
  const zip = await assembleProject(
    job.sources.map((source, i) => {
      const [ox, oy] = plateOrigin(places[i].plate, plates, bed);
      const slot = slotsOf(source, plan);
      return {
        zip: zips[i],
        name: source.name!,
        rename: source.content.kind === 'textured',
        extruder: slot(1) || (source.standIns[1] ?? source.standIn),
        plate: places[i].plate,
        dx: ox + places[i].x - boxes[i].x,
        dy: oy + places[i].y - boxes[i].y,
      };
    }),
    {
      application: job.printer.template.application,
      plates,
      layerHeight: String(firstValue(settings.layer_height)),
    },
  );
  return { zip, plates };
}

/** Plan the slots once for all sources, write each, assemble them, add the project files, compress. */
export async function runExport(job: ExportJob): Promise<ExportOutput> {
  const { sources, assignments, printer } = job;
  const used = new Set(
    sources.flatMap((s) => s.usedExtruders.map((e) => colourOf(s, e))),
  );
  const plan = planSlots(assignments, printer.physical, [...used]);
  if (plan.mixed.length > MAX_STUDIO_MIXED)
    throw new Error(
      `Bambu Studio takes at most ${MAX_STUDIO_MIXED} mixed filaments, this export needs ${plan.mixed.length}. Reduce the number of mixed filaments (Max mixed filaments).`,
    );
  if (plan.total > MAX_STUDIO_TOTAL)
    throw new Error(
      `Bambu Studio takes at most ${MAX_STUDIO_TOTAL} filaments in total (physical plus mixed), this export needs ${plan.total}.`,
    );
  const zips: JSZip[] = [];
  for (const source of await carved(sources))
    zips.push(
      await writeSource(
        source,
        slotsOf(source, plan),
        printer.template.application,
      ),
    );
  const write = async (final: SlotPlan) => {
    const { zip, plates } = await packageOf(job, zips, final);
    await writeProject(zip, final, job, plates);
    return compress(zip);
  };
  const painted = sources.flatMap((s, i) =>
    s.content.kind === 'painted' ? [i] : [],
  );
  if (!job.topRecipe || !painted.length) return { bytes: await write(plan) };

  const choose = chooserOf(job.choices);
  const see = new Set(
    sources.flatMap((s) => (s.seeThrough ?? []).map((e) => colourOf(s, e))),
  );
  let tops = planTopSlots(plan, assignments, see, undefined, choose);
  const rep = noTopFaces();
  if (tops.bandOf.some((m) => m.size)) {
    // the process of the project (template plus overrides; the mixed slots do not change it), as the preview reads it
    const settings = projectSettingsOf(plan, job);
    const found: NonNullable<Awaited<ReturnType<typeof prepareTopFaces>>>[] =
      [];
    for (const i of painted) {
      const t = await prepareTopFaces(
        zips[i],
        processOf(settings, sources[i].settings),
        job.topCapCounts,
      );
      if (t) found.push(t);
    }
    if (found.length) {
      const bands: BandSlots = Array.from(
        { length: PAINT_SLICES },
        (_, b) => new Set(found.flatMap((t) => [...t.used[b]])),
      );
      tops = planTopSlots(plan, assignments, see, bands, choose);
      for (const t of found) {
        const r = await t.apply(tops.bandOf);
        rep.repainted += r.repainted;
        r.bands.forEach((n, b) => (rep.bands[b] += n));
        rep.candidates += r.candidates;
        rep.thin += r.thin;
        rep.shared += r.shared;
        r.capCounts.forEach(
          (n, k) => (rep.capCounts[k] = (rep.capCounts[k] ?? 0) + n),
        );
      }
    }
  }
  return {
    bytes: await write(tops.plan),
    top: {
      ...rep,
      recipes: new Set(tops.bandOf.flatMap((m) => [...m.keys()])).size,
      overBudget: tops.overBudget,
    },
  };
}
