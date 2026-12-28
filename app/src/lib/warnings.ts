// The one list of warnings: what is wrong or doubtful about the setup and what it will print, said in one place (the
// chip in the top bar and the export page; the spool concerned carries the same mark). A new warning is added here
// and nowhere else. Errors that stop an action are not warnings: they stay where they happen.
import { joinNames } from './joinNames';
import { mixFilaments, setRoles, type FilamentSet } from './filaments';
import { materialOf, materialTypes } from './materials';
import type { PrinterProfile } from './printers';
import { findPrinterModel } from './printers/catalogue';
import { MAX_PHYSICAL_FILAMENTS, maxFilaments } from './printers/slots';
import type { MissingKind } from './textured/types';

export type WarningId =
  | 'missing-files'
  | 'mixed-types'
  | 'one-to-mix'
  | 'no-white'
  | 'see-through-opaque';

/**
 * The one thing that solves a warning: opens the spool's picker (`slot`), adds a spool and opens it, or asks for
 * more files of the object `addTo`.
 */
export interface WarningAction {
  label: string;
  slot?: number;
  addTo?: number;
}

export interface AppWarning {
  id: WarningId;
  severity: 'warn' | 'bad';
  /** short: it stands in the top bar */
  text: string;
  /** slots (1-based) of the spools concerned */
  slots: number[];
  action?: WarningAction;
}

export interface WarningInput {
  set: FilamentSet;
  /** the printer takes another spool */
  canAdd: boolean;
  /** see-through parts of the open model that would print opaque */
  opaqueSeeThrough?: number;
  /** an open model that was read without all its files */
  missing?: { object: number; kinds: readonly MissingKind[] };
}

/** Whether the printer takes another spool. */
export function canAddSpool(printer: PrinterProfile, spools: number): boolean {
  const m = printer.template
    ? undefined
    : findPrinterModel(printer.modelId ?? 'bambu-p3c');
  return spools < (m ? maxFilaments(m) : MAX_PHYSICAL_FILAMENTS);
}

const KIND_NAME: Record<MissingKind, string> = {
  bin: 'BIN',
  mtl: 'MTL',
  images: 'images',
};

/** "Add MTL", "Add BIN and images": the kinds only, never file names. */
export const addFilesLabel = (kinds: readonly MissingKind[]): string =>
  `Add ${joinNames(kinds.map((k) => KIND_NAME[k]))}`;

export function appWarnings({
  set,
  canAdd,
  opaqueSeeThrough = 0,
  missing,
}: WarningInput): AppWarning[] {
  const fs = set.filaments;
  const out: AppWarning[] = [];
  const usable = mixFilaments(set);
  const reserved = fs.filter((f) => f.calibrationOnly);
  const change = (slot: number): WarningAction => ({
    label: 'Change filament',
    slot,
  });
  const add: WarningAction | undefined = canAdd
    ? { label: 'Add filament' }
    : undefined;

  if (missing) {
    const label = addFilesLabel(missing.kinds);
    out.push({
      id: 'missing-files',
      severity: 'warn',
      text: label,
      slots: [],
      action: { label, addTo: missing.object },
    });
  }
  if (opaqueSeeThrough) {
    // a clear or tinted spool kept for calibration only is there, but not to print with
    const held = reserved.find((f) => f.transparency);
    out.push({
      id: 'see-through-opaque',
      severity: 'warn',
      text:
        opaqueSeeThrough === 1
          ? 'See-through part prints opaque'
          : `${opaqueSeeThrough} see-through parts print opaque`,
      slots: held ? [held.slot] : [],
      action: held ? change(held.slot) : add,
    });
  }
  if (reserved.length && usable.length === 1)
    out.push({
      id: 'one-to-mix',
      severity: 'warn',
      text: `Only ${usable[0].name} can be mixed`,
      slots: reserved.map((f) => f.slot),
      action: change(reserved[0].slot),
    });
  const types = materialTypes(fs);
  if (types.length > 1) {
    // the spools of the types that are not the one most of the set has
    const count = (t: string) => fs.filter((f) => materialOf(f) === t).length;
    const most = Math.max(...types.map(count));
    const main = types.filter((t) => count(t) === most);
    const odd = fs.filter((f) => main.length > 1 || materialOf(f) !== main[0]);
    out.push({
      id: 'mixed-types',
      severity: 'warn',
      text: `${types.join(' + ')} may bond poorly`,
      slots: odd.map((f) => f.slot),
      action: change(odd[0].slot),
    });
  }
  const white = setRoles(set).white;
  if (fs.length > 1 && !usable.some((f) => f.slot === white))
    out.push({
      id: 'no-white',
      severity: 'warn',
      text: 'No white to mix with',
      slots: [],
      action: add,
    });
  return out;
}
