// Plain-language checklist shown before an export: which filaments to load in which slots, which print
// settings the file carries, what to look at in Bambu Studio, and warnings (estimated colours, colours the
// set cannot reach, settings the print ignores). Pure: no UI and no light model, so it is cheap to test.
import {
  fallbackSlot,
  setRoles,
  type FilamentSet,
  type SetFilament,
} from './filaments';
import type { Transparency } from './palette';
import {
  SEE_THROUGH_ESTIMATE_LABEL,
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
  /** slot (1-based) the see-through part prints in; absent for a see-through layer = no clear or tinted filament, exported opaque */
  seeThroughSlot?: number;
}

export interface ChecklistInput {
  filaments: readonly SetFilament[];
  /** physical slot (1-based) of each filament, in order; default 1..n */
  colourSlots?: readonly number[];
  /** print heads the file declares (Bambu Studio lists one filament per head); default: the filament count */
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
}

export interface ChecklistWarning {
  id: string;
  text: string;
  /** 'stop': the export is refused; 'warn': the print can differ from the preview; 'info': good to know */
  level: 'stop' | 'warn' | 'info';
}

export interface Checklist {
  slots: SlotLine[];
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

/** What Bambu Studio's filament list shows: one entry per print head, then the mixed colors of the file. */
function studioListLine(inp: ChecklistInput, mixedCount: number): string {
  const n = inp.filaments.length;
  const heads = Math.max(n, inp.physicalSlots ?? n);
  const used = new Set(inp.colourSlots ?? inp.filaments.map((_, i) => i + 1));
  const empty = Array.from({ length: heads }, (_, i) => i + 1).filter(
    (k) => !used.has(k),
  );
  let t = `The filament list should show ${heads} filament${heads === 1 ? '' : 's'} (one per print head)`;
  if (empty.length)
    t += `, of which slot${empty.length === 1 ? '' : 's'} ${empty.join(', ')} ${empty.length === 1 ? 'is' : 'are'} not used for colour (leave ${empty.length === 1 ? 'it' : 'them'} as ${empty.length === 1 ? 'it is' : 'they are'})`;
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
      slot: inp.colourSlots?.[i] ?? i + 1,
      name: f.name,
      brand: f.brand,
      hex: f.hex,
      usedBy,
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
      level: 'warn',
    });
  const far = inp.layers.filter((l) => l.de > DIFFERENT_DE);
  if (far.length)
    warnings.push({
      id: 'far',
      text: `${far.length === 1 ? '1 colour is' : `${far.length} colours are`} far from the painted colour (${far.map((l) => '#' + l.id).join(', ')}). The filaments cannot reach ${far.length === 1 ? 'it' : 'them'}; the closest mix is printed, as the preview shows.`,
      level: 'warn',
    });
  const ids = (l: readonly ChecklistLayer[]) =>
    l.map((x) => '#' + x.id).join(', ');
  const layersAre = (n: number) => (n === 1 ? '1 layer is' : `${n} layers are`);
  const seen = inp.layers.filter((l) => l.transparency);
  const printed = seen.filter((l) => l.seeThroughSlot !== undefined);
  const opaque = seen.filter((l) => l.seeThroughSlot === undefined);
  if (printed.length)
    warnings.push({
      id: 'see-through',
      text: `${layersAre(printed.length)} see-through (${ids(printed)}): each is printed through its volume in its own clear or tinted filament with ${SEE_THROUGH_INFILL_PCT}% infill and solid shells. Check the infill in Studio. The colour shown is an ${SEE_THROUGH_ESTIMATE_LABEL}.`,
      level: 'warn',
    });
  if (opaque.length)
    warnings.push({
      id: 'see-through-none',
      text: `${layersAre(opaque.length)} marked see-through (${ids(opaque)}) but this set has no clear or tinted filament, so ${opaque.length === 1 ? 'it is' : 'they are'} exported opaque. Add a clear or tinted filament to print ${opaque.length === 1 ? 'it' : 'them'} see-through.`,
      level: 'warn',
    });
  for (const n of inp.notes)
    if (n.id === 'no-black' || n.id === 'see-through' || n.id === 'material')
      warnings.push({ id: 'note-' + n.id, text: n.text, level: 'info' });
  // colours the file cannot map go to the white filament; without one a different filament takes their place
  const set: FilamentSet = {
    id: 'checklist',
    name: 'checklist',
    filaments: [...inp.filaments],
  };
  if (inp.filaments.length && setRoles(set).white === undefined) {
    const sub = inp.filaments.find((f) => f.slot === fallbackSlot(set));
    warnings.push({
      id: 'no-white',
      text: `This set has no white filament, so any part the preview cannot match is printed in ${sub?.name ?? 'the first filament'} instead of white. Check those parts in Bambu Studio, or add a white filament.`,
      level: 'warn',
    });
  }
  warnings.push({
    id: 'orientation',
    text: ORIENTATION_NOTE,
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
    level: fewWalls ? 'warn' : 'info',
  });
  if (inp.layers.length === 0)
    warnings.push({
      id: 'empty',
      text: 'There are no colours to export.',
      level: 'stop',
    });

  const studioSteps = [
    `Open the file in Bambu Studio. It should show the ${inp.printerName} and the print profile above, not a custom printer.`,
    studioListLine(inp, mixedCount),
    'Check that the spool loaded in each slot is the one listed above, in the same order.',
    'Slice and look at the layer preview: mixed colours appear as thin stripes of their filaments in each layer.',
  ];
  if (printed.length)
    studioSteps.push(
      `Select each see-through part (${ids(printed)}) and check that its infill reads ${SEE_THROUGH_INFILL_PCT}% and that it prints in its own clear or tinted filament.`,
    );
  return {
    slots,
    mixedCount,
    settings: settingLines(inp.settings),
    studioSteps,
    warnings,
  };
}
