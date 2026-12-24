// Plain-language checklist shown before an export: which filaments to load in which slots, which print
// settings the file carries, what to look at in Bambu Studio, and warnings (estimated colours, colours the
// set cannot reach, settings the print ignores). Pure: no UI and no light model, so it is cheap to test.
import {
  mixFilaments,
  setRoles,
  type FilamentSet,
  type SetFilament,
} from './filaments';
import { joinNames } from './joinNames';
import { nonPlaFilaments } from './materials';
import type { Transparency } from './palette';
import {
  SEE_THROUGH_ESTIMATE_LABEL,
  seeThroughFilaments,
  SEE_THROUGH_INFILL_PCT,
} from './seeThrough';
import { firstValue } from './printers';
import type { SetNote } from './setNotes';
import { DIFFERENT_DE } from './matchLevel';
import type { Trust } from './trust';
import type { Recipe } from './types';

export interface ChecklistLayer {
  /** group id (smallest member extruder) */
  id: number;
  recipe: Recipe;
  /** colour difference between the painted colour and the predicted print */
  de: number;
  transparency?: Transparency;
  /** the painted colour and the predicted print, shown as a pair when they are far apart */
  target?: string;
  preview?: string;
  /** slot (1-based) the see-through part prints in; absent for a see-through layer = no clear or tinted filament, exported opaque */
  seeThroughSlot?: number;
}

export interface ChecklistInput {
  filaments: readonly SetFilament[];
  /** filament slots the file declares (Bambu Studio lists one filament per slot); default: the filament count */
  physicalSlots?: number;
  printerName: string;
  /** project settings of the printer template (what the exported file carries) */
  settings: Record<string, unknown>;
  layers: readonly ChecklistLayer[];
  trust: Trust;
  notes: readonly SetNote[];
}

export interface SlotLine {
  slot: number;
  name: string;
  brand?: string;
  hex: string;
  /** number of colour layers whose recipe uses this slot */
  usedBy: number;
  /** kept for the calibration card: never part of a model's mixes */
  calibrationOnly?: boolean;
}

export type NoteMark =
  'warn' | 'stop' | 'info' | 'see-through' | 'estimate' | 'partial';

export interface ChecklistWarning {
  id: string;
  /** the full note */
  text: string;
  /** the few words shown beside the mark */
  short: string;
  mark: NoteMark;
  /** which part of the export page the note is about */
  about: 'load' | 'print';
  /** colour pairs: painted colour and predicted print */
  pairs?: { id: number; model: string; print: string }[];
  /** 'stop': the export is refused; 'warn': the print can differ from the preview; 'info': good to know */
  level: 'stop' | 'warn' | 'info';
}

export interface Checklist {
  slots: SlotLine[];
  /** filament numbers Bambu Studio lists that hold no filament of the set */
  unusedNumbers: number[];
  /** number of mixed colours Bambu Studio will list after the loaded filaments */
  mixedCount: number;
  settings: { label: string; value: string }[];
  /** things to look at in Bambu Studio after opening the file */
  studioSteps: string[];
  warnings: ChecklistWarning[];
}

const first = (v: unknown): string | undefined => {
  const x = firstValue(v);
  return x === undefined || x === null || x === '' ? undefined : String(x);
};

/** The print settings the file carries, read from the printer template (nothing is invented). */
export function settingLines(
  settings: Record<string, unknown>,
): { label: string; value: string }[] {
  const out: { label: string; value: string }[] = [];
  const add = (label: string, value: string | undefined) =>
    value !== undefined && out.push({ label, value });
  const num = (k: string, unit: string) => {
    const v = first(settings[k]);
    return v === undefined ? undefined : `${v}${unit}`;
  };
  add('Print profile', first(settings.print_settings_id));
  add('Layer height', num('layer_height', ' mm'));
  add('Walls', num('wall_loops', ''));
  add('Infill', first(settings.sparse_infill_density));
  add('Top layers', num('top_shell_layers', ''));
  add('Bottom layers', num('bottom_shell_layers', ''));
  const sub = first(settings.enable_mixed_color_sublayer);
  if (sub !== undefined)
    add('Mixed colours by sub-layers', sub === '1' ? 'on' : 'off');
  add('Prime volume', first(settings.prime_volume_mode));
  const flush = first(settings.flush_into_infill);
  if (flush !== undefined)
    add('Flush into infill', flush === '1' ? 'on' : 'off');
  return out;
}

/** What Bambu Studio's filament list shows: one entry per declared slot, then the mixed colors of the file. */
function studioListLine(inp: ChecklistInput, mixedCount: number): string {
  const n = inp.filaments.length;
  const slots = Math.max(n, inp.physicalSlots ?? n);
  let t = `The filament list should show ${slots} filament${slots === 1 ? '' : 's'}`;
  if (slots > n)
    t += `; ${slots === n + 1 ? `number ${slots} is` : `numbers ${n + 1} to ${slots} are`} not used (leave ${slots === n + 1 ? 'it' : 'them'} as ${slots === n + 1 ? 'it is' : 'they are'})`;
  if (mixedCount > 0)
    t += `, then ${mixedCount} mixed colour${mixedCount === 1 ? '' : 's'} added by this file. Leave them as they are`;
  return t + '.';
}

/** Shown in every export checklist: the colour plan was made for this orientation. */
export const ORIENTATION_NOTE =
  'Print in this orientation. Turning it on the bed is fine; tipping it onto another side changes how colours print.';

/** Shown in every export checklist: the predictions were made for prints with 3 or more walls. */
export const WALLS_NOTE =
  'Keep 3 or more walls in Bambu Studio. The colours are predicted for 3 walls or more; fewer walls change the colours.';

export function buildChecklist(inp: ChecklistInput): Checklist {
  const count = new Map<number, number>();
  for (const l of inp.layers)
    for (const s of l.recipe.slots) count.set(s, (count.get(s) ?? 0) + 1);
  const slots: SlotLine[] = inp.filaments.map((f, i) => {
    const usedBy = count.get(i + 1) ?? 0;
    return {
      slot: i + 1,
      name: f.name,
      brand: f.brand,
      hex: f.hex,
      usedBy,
      calibrationOnly: f.calibrationOnly,
    };
  });
  const key = (r: Recipe) => r.slots.join(',') + '|' + r.ratios.join(',');
  const mixedCount = new Set(
    inp.layers
      .filter((l) => l.recipe.slots.length > 1)
      .map((l) => key(l.recipe)),
  ).size;

  const warnings: ChecklistWarning[] = [];
  if (inp.trust.kind !== 'calibrated')
    warnings.push({
      id: 'trust',
      text: `${inp.trust.label}. ${inp.trust.detail}`,
      short: inp.trust.label.replace(/ \(.*\)$/, ''),
      mark:
        inp.trust.kind === 'stale'
          ? 'warn'
          : inp.trust.kind === 'partial'
            ? 'partial'
            : 'estimate',
      about: 'load',
      level: 'warn',
    });
  const far = inp.layers.filter((l) => l.de > DIFFERENT_DE);
  if (far.length)
    warnings.push({
      id: 'far',
      text: `${far.length === 1 ? '1 colour is' : `${far.length} colours are`} far from the painted colour (${far.map((l) => '#' + l.id).join(', ')}). The filaments cannot reach ${far.length === 1 ? 'it' : 'them'}; the closest mix is printed, as the preview shows.`,
      short: `${far.length === 1 ? '1 colour' : `${far.length} colours`} will look different`,
      mark: 'warn',
      about: 'print',
      pairs: far.flatMap((l) =>
        l.target && l.preview
          ? [{ id: l.id, model: l.target, print: l.preview }]
          : [],
      ),
      level: 'warn',
    });
  const ids = (l: readonly ChecklistLayer[]) =>
    l.map((x) => '#' + x.id).join(', ');
  const layersAre = (n: number) => (n === 1 ? '1 layer is' : `${n} layers are`);
  const seen = inp.layers.filter((l) => l.transparency);
  const printed = seen.filter((l) => l.seeThroughSlot !== undefined);
  const opaque = seen.filter((l) => l.seeThroughSlot === undefined);
  const parts = (n: number) =>
    n === 1 ? 'See-through part' : `${n} see-through parts`;
  if (printed.length)
    warnings.push({
      id: 'see-through',
      short: `${parts(printed.length)}: ${SEE_THROUGH_INFILL_PCT}% infill, colour is a guess`,
      mark: 'see-through',
      about: 'print',
      text: `${layersAre(printed.length)} see-through (${ids(printed)}): each is printed through its volume in its own clear or tinted filament${printed.some((l) => l.recipe.slots.length > 1) ? ' (with the colour added to it, mixed in every layer)' : ''} with ${SEE_THROUGH_INFILL_PCT}% infill and solid shells. Check the infill in Studio. The colour shown is an ${SEE_THROUGH_ESTIMATE_LABEL}.`,
      level: 'warn',
    });
  // a clear filament kept for calibration only is in the set, but not there to print with
  const reserved =
    !seeThroughFilaments(inp.filaments).length &&
    inp.filaments.some((f) => f.transparency);
  if (opaque.length)
    warnings.push({
      id: 'see-through-none',
      short: `${parts(opaque.length)} printed opaque: ${reserved ? 'the clear spool is for calibration only' : 'needs a clear spool'}`,
      mark: 'warn',
      about: 'print',
      text: `${layersAre(opaque.length)} marked see-through (${ids(opaque)}) but ${reserved ? "this set's clear or tinted filament is for calibration only" : 'this set has no clear or tinted filament'}, so ${opaque.length === 1 ? 'it is' : 'they are'} exported opaque. ${reserved ? 'Use it in mixes (Setup)' : 'Add a clear or tinted filament'} to print ${opaque.length === 1 ? 'it' : 'them'} see-through.`,
      level: 'warn',
    });
  const names = (fs: readonly SetFilament[]) =>
    joinNames(fs.map((f) => f.name));
  for (const n of inp.notes) {
    if (n.id !== 'no-black' && n.id !== 'see-through' && n.id !== 'material')
      continue;
    const short =
      n.id === 'no-black'
        ? 'No solid black: less exact'
        : n.id === 'see-through'
          ? seeThroughFilaments(inp.filaments).length
            ? `${names(seeThroughFilaments(inp.filaments))}: for see-through parts`
            : `${names(inp.filaments.filter((f) => f.transparency))}: see-through, for calibration only`
          : `${names(nonPlaFilaments(inp.filaments))}: not PLA, mixed only with its own material`;
    warnings.push({
      id: 'note-' + n.id,
      text: n.text,
      short,
      mark: n.id === 'see-through' ? 'see-through' : 'info',
      about: 'load',
      level: 'info',
    });
  }
  // colours the file cannot map go to the white filament; without one to print with, to the nearest filament
  const set: FilamentSet = {
    id: 'checklist',
    name: 'checklist',
    filaments: [...inp.filaments],
  };
  const white = setRoles(set).white;
  if (inp.filaments.length && !mixFilaments(set).some((f) => f.slot === white))
    warnings.push({
      id: 'no-white',
      short: 'No white: unmatched parts take the closest filament',
      mark: 'warn',
      about: 'load',
      text: 'This set has no white filament to print with, so any part the preview cannot match is printed in your filament closest to its own colour instead of white. Check those parts in Bambu Studio, or add a white filament.',
      level: 'warn',
    });
  warnings.push({
    id: 'orientation',
    text: ORIENTATION_NOTE,
    short: 'Turning is fine; tipping changes colours',
    mark: 'info',
    about: 'print',
    level: 'info',
  });
  // one walls item: the stronger warning when the file's own setting is below 3, the plain note otherwise
  const wallCount = Number(first(inp.settings.wall_loops));
  const fewWalls = Number.isFinite(wallCount) && wallCount < 3;
  warnings.push({
    id: 'walls',
    text: fewWalls
      ? `This file is set to ${wallCount} wall${wallCount === 1 ? '' : 's'}. The colours are predicted for 3 walls or more; fewer walls change the colours. Set Walls to 3 or more in Bambu Studio.`
      : WALLS_NOTE,
    short: fewWalls
      ? `This file has ${wallCount}: set 3 or more`
      : 'Fewer changes colours',
    mark: fewWalls ? 'warn' : 'info',
    about: 'print',
    level: fewWalls ? 'warn' : 'info',
  });
  if (inp.layers.length === 0)
    warnings.push({
      id: 'empty',
      text: 'There are no colours to export.',
      short: 'No colours to export',
      mark: 'stop',
      about: 'print',
      level: 'stop',
    });

  const studioSteps = [
    `Open the file in Bambu Studio. It should show the ${inp.printerName} and the print profile above, not a custom printer.`,
    studioListLine(inp, mixedCount),
    'Check that filament 1, 2, 3… in Studio is the spool listed under that number above.',
    'Slice and look at the layer preview: mixed colours appear as thin stripes of their filaments in each layer.',
  ];
  if (printed.length)
    studioSteps.push(
      `Select each see-through part (${ids(printed)}) and check that its infill reads ${SEE_THROUGH_INFILL_PCT}% and that it prints in its own clear or tinted filament.`,
    );
  return {
    slots,
    unusedNumbers: Array.from(
      {
        length: Math.max(0, (inp.physicalSlots ?? 0) - inp.filaments.length),
      },
      (_, i) => inp.filaments.length + i + 1,
    ),
    mixedCount,
    settings: settingLines(inp.settings),
    studioSteps,
    warnings,
  };
}
