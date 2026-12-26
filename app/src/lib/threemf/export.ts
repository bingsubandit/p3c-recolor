// The exporter's API. It resolves what depends on the app's state (printer, filament set, colour table) into an
// `ExportJob`; `exportCore.ts` builds the file from that, on the page or in the export worker.
import type { ColorAssignment, ExportFn, LoadedModel, Recipe } from '../types';
import type { RawModel } from './load';
import {
  midRecipeFor,
  previewHex,
  recipeKey,
  topRecipeFor,
  getRoles,
  type TopChoice,
} from '../optimizer';
import { TOP_MID, TOP_PAINT } from '../topFaceRule';
import type { BandSlots } from './topFaces';
import type { TexturedRaw } from '../textured/types';
import {
  MAX_PHYSICAL_SLOTS,
  P3C_ID,
  P3C_PROFILE,
  TEMPLATE_APPLICATION,
  getActiveFilamentSet,
  getActivePrinter,
  templateOf,
  type PrinterProfile,
  type Settings,
} from '../printers';
import { fallbackSlot, type FilamentSet } from '../filaments';
import {
  buildProjectSettings,
  planSlots as planSlotsFor,
  planTopSlots as planTopSlotsFor,
  runExport,
  type ExportJob,
  type ExportOutput,
  type ExportSource,
  type SlotPlan,
  type TopChoices,
  type TopExportReport,
  type ZipEntry,
} from './exportCore';

export { TEMPLATE_APPLICATION };
export {
  buildProjectSettings,
  applyHeadCount,
  markSeeThroughParts,
  SEE_THROUGH_PART_SETTINGS,
  type SlotPlan,
  type TopExportReport,
} from './exportCore';

/** Physical slots of the active printer profile (5 for the built-in P3C). */
export const activePhysicalSlots = (): number =>
  getActivePrinter().physicalSlots;

export const planSlots = (
  assignments: ColorAssignment[],
  physical: number = activePhysicalSlots(),
  used?: readonly number[],
): SlotPlan => planSlotsFor(assignments, physical, used);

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

const CHOOSER = {
  top: (r: Recipe): TopChoice | undefined => topRecipeFor(r),
  mid: (r: Recipe): TopChoice | undefined => midRecipeFor(r),
  hex: previewHex,
};

/** `exportCore.planTopSlots` with the mixes of the active colour table. */
export const planTopSlots = (
  plan: SlotPlan,
  assignments: readonly ColorAssignment[],
  seeThrough: ReadonlySet<number> = new Set(),
  used?: BandSlots,
) => planTopSlotsFor(plan, assignments, seeThrough, used, CHOOSER);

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

function choicesFor(assignments: readonly ColorAssignment[]): TopChoices {
  const out: TopChoices = { top: {}, mid: {}, hex: {} };
  for (const a of assignments)
    for (const band of ['top', 'mid'] as const) {
      const c = CHOOSER[band](a.recipe);
      if (!c) continue;
      out[band][recipeKey(a.recipe)] = {
        recipe: c.recipe,
        de: c.de,
        deR: c.deR,
      };
      out.hex[recipeKey(c.recipe)] = previewHex(c.recipe);
    }
  return out;
}

/** A source of the export: the model's files read out of its zip, or its textured mesh. */
async function sourceOf(
  model: LoadedModel,
  set: FilamentSet | undefined,
  seeThrough: readonly number[] | undefined,
): Promise<ExportSource> {
  // unmapped colors fall back to the white filament; without one to print with, to the filament nearest to the
  // source colour (the checklist says so)
  const white = getRoles().white;
  const standIn = (s?: number): number =>
    white !== undefined && !set?.filaments[white - 1]?.calibrationOnly
      ? white
      : fallbackSlot(
          set,
          s === undefined ? undefined : model.sourcePalette[s - 1],
        );
  const base = {
    orient: model.orient,
    usedExtruders: model.usedExtruders,
    seeThrough,
    standIns: Array.from({ length: model.sourcePalette.length + 1 }, (_, s) =>
      standIn(s),
    ),
    standIn: standIn(),
  };
  if ((model.raw as { kind?: string }).kind === 'textured') {
    const raw = model.raw as TexturedRaw;
    return { ...base, content: { kind: 'textured', raw } };
  }
  // A real copy: JSZip's clone() shares the file table, so editing the clone edited the loaded model and a second
  // export (after changing a colour or a see-through setting) started from the first export's files.
  const files: ZipEntry[] = [];
  for (const [name, f] of Object.entries((model.raw as RawModel).zip.files))
    files.push({
      name,
      dir: f.dir,
      date: f.date,
      ...(f.dir ? {} : { data: await f.async('uint8array') }),
    });
  return {
    ...base,
    settings: (model.raw as { settings?: Record<string, string> }).settings,
    content: { kind: 'painted', files },
  };
}

/** The job of an export of `model`; `ensureTopRecipes` first when `ctx.topRecipe` is set. */
export async function exportJob(
  model: LoadedModel,
  assignments: ColorAssignment[],
  ctx?: ExportContext,
): Promise<ExportJob> {
  const printer = ctx?.printer ?? getActivePrinter();
  if (printer.physicalSlots > MAX_PHYSICAL_SLOTS)
    throw new Error(
      `Bambu Studio takes at most ${MAX_PHYSICAL_SLOTS} physical filaments, the printer profile has ${printer.physicalSlots}.`,
    );
  const set = ctx?.set ?? getActiveFilamentSet();
  const source = await sourceOf(model, set, ctx?.seeThroughExtruders);
  const topRecipe =
    source.content.kind !== 'textured' && ctx?.topRecipe === true;
  return {
    source,
    assignments,
    printer: {
      template: templateOf(printer),
      physical: printer.physicalSlots,
      // bundled templates are P3C-shaped (29 filament slots), uploaded ones are read generically
      legacy: !!printer.builtin || !printer.template,
      heads:
        !printer.template && (printer.modelId ?? P3C_ID) === P3C_ID
          ? printer.physicalSlots
          : undefined,
      keepFilamentFiles: !!printer.builtin,
    },
    filaments: set?.filaments,
    overrides: ctx?.projectOverrides,
    topRecipe,
    choices: topRecipe
      ? choicesFor(assignments)
      : { top: {}, mid: {}, hex: {} },
    topCapCounts: ctx?.topCapCounts,
  };
}

/** Run a job with `run` (the export worker; by default here) and report what it did. */
export async function exportWith(
  run: (job: ExportJob) => Promise<ExportOutput>,
  model: LoadedModel,
  assignments: ColorAssignment[],
  ctx?: ExportContext,
): Promise<Uint8Array> {
  const out = await run(await exportJob(model, assignments, ctx));
  if (out.top) ctx?.onTopReport?.(out.top);
  return out.bytes;
}

export const exportP3C: ExportFn = (model, assignments, ctx) =>
  exportWith(runExport, model, assignments, ctx);
