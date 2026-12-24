// How many filaments a catalogue model can use and what switching between them costs, in plain words
// (UI stage 3). Pure functions over the catalogue; nothing here marks a printer as tested or untested.
import {
  MAX_MIX_COMPONENTS,
  MAX_STUDIO_MIXED,
  MAX_STUDIO_TOTAL,
  P3C_ID,
  type PrinterProfile,
} from '../printers';
import type { PrinterModel } from './catalogue';

/**
 * Bambu Studio's own limit on physical filaments in a project (BambuStudio Model.hpp lines 718-720 at the
 * pinned tag v02.09.02.62). Bounds the stepper for a model whose swap units (AMS) the catalogue has no data
 * about; nothing is assumed about how many units are connected.
 */
export const MAX_PHYSICAL_FILAMENTS = 32;

/** Bambu Studio's limit on physical plus mixed filaments in one project (Model.hpp 719-721 at tag v02.09.02.62). */
export const MAX_STUDIO_TOTAL_FILAMENTS = MAX_STUDIO_TOTAL;

/**
 * Most mixed slots (blended filaments) one app export may use: Bambu Studio's own limit of 64 mixed
 * filaments (Model.hpp 719-721 and the GUI checks in Plater.cpp at tag v02.09.02.62). The physical plus
 * mixed total must also stay within 96 (`MAX_STUDIO_TOTAL_FILAMENTS`).
 */
export const MAX_MIXED_SLOTS = MAX_STUDIO_MIXED;

/**
 * Most distinct mixed slots a calibration print uses. Stays at 24, the count the calibration prints and
 * Bambu's mixed-filament dialog have been checked with (docs/bambu-studio-notes.md); not raised with the
 * export cap so the prints do not change.
 */
export const CALIBRATION_MAX_MIXED_SLOTS = 24;

/**
 * Most colours a textured model's palette may ask for: one painted state per physical slot (the solo
 * colours) plus up to 64 mixed ones, and never more than the 96 painted states left after the heads.
 */
export const maxPaletteColors = (physicalSlots: number): number =>
  Math.min(
    physicalSlots + MAX_STUDIO_MIXED,
    MAX_STUDIO_TOTAL_FILAMENTS - physicalSlots,
  );

/** Tool heads or rack nozzles are the slots; other printers feed filaments through swap units (AMS). */
const holdsToolsInMachine = (m: PrinterModel): boolean =>
  m.architecture === 'tool-changer' || m.architecture === 'nozzle-rack';

/** Most filaments the printer can use at once: hot slots for tool changers and racks, else its known swap units, else Studio's limit. */
export function maxFilaments(m: PrinterModel): number {
  if (holdsToolsInMachine(m)) return m.hotSlots.max;
  if (m.swapSlots?.length)
    return m.swapSlots.reduce((n, u) => n + u.slotsPerUnit * u.maxUnits, 0);
  return MAX_PHYSICAL_FILAMENTS;
}

/** Filaments the printer ships with (heads for a tool changer); null when the catalogue does not know. */
export const shippedFilaments = (m: PrinterModel): number | null =>
  holdsToolsInMachine(m) ? m.hotSlots.shipped : null;

/** Physical slots written to the export: the shipped count, or more when more filaments are used. */
export const physicalSlotsFor = (m: PrinterModel, n: number): number =>
  Math.max(n, shippedFilaments(m) ?? 0, 1);

/** What changing filament costs on this printer, no jargon. */
export function switchNote(m: PrinterModel): string {
  switch (m.architecture) {
    case 'tool-changer':
      return 'Every filament has its own print head, so changing colour is quick and wastes almost no filament.';
    case 'nozzle-rack':
      return 'Nozzles wait hot in a rack, so changing colour is quicker than purging a single nozzle, but each change still takes time.';
    case 'dual-nozzle':
      return 'Two filaments are ready at once. Using more colours means swapping filament in one of the two nozzles, which costs time and filament.';
    default:
      return 'One nozzle prints every colour. Each colour change purges the nozzle, which costs print time and filament, so fewer layer-by-layer colour changes print faster.';
  }
}

/** A note when the count goes above what the printer ships with (or one swap unit); null otherwise. */
export function aboveShippedNote(m: PrinterModel, n: number): string | null {
  const shipped = shippedFilaments(m);
  if (shipped !== null) {
    return n > shipped
      ? `The ${m.name.replace(/^Bambu Lab /, '')} comes with ${shipped} print heads. More than ${shipped} filaments only works if you have fitted extra heads.`
      : null;
  }
  if (!holdsToolsInMachine(m) && m.swapSlots?.length) {
    const unit = m.swapSlots[0].slotsPerUnit;
    return n > unit
      ? `More than ${unit} filaments needs more than one filament unit (AMS) connected.`
      : null;
  }
  return null;
}

/** Profile for a catalogue model with `n` filaments; the unchanged P3C is the built-in profile. */
export function profileForModel(
  m: PrinterModel,
  n: number,
  builtinP3C: PrinterProfile,
): PrinterProfile {
  const slots = physicalSlotsFor(m, n);
  if (m.id === P3C_ID && slots === builtinP3C.physicalSlots) return builtinP3C;
  return {
    id: `model-${m.id}`,
    name: m.name,
    physicalSlots: slots,
    maxMixComponents: MAX_MIX_COMPONENTS,
    modelId: m.id,
  };
}
