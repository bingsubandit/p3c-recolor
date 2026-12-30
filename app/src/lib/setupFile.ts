// Reading, cleaning and writing setup files and stored setups. No state of its own but the id counter: the setup
// is passed in (sets.ts holds it).
import {
  isUntouchedDefault,
  SETUP_VERSION,
  upgradeSetup,
  usedOldSet,
  withDefault,
} from './defaultSets';
import {
  DEFAULT_SET_ID,
  normalizeSet,
  parseTdSource,
  type FilamentSet,
} from './filaments';
import { seeThroughKind } from './filaments/seeKind';
import {
  MAX_MIX_COMPONENTS,
  isRetiredPrinterId,
  P3C_PROFILE,
  type PrinterProfile,
} from './printers';
import { findPrinterModel } from './printers/catalogue';
import { physicalSlotsFor, profileForModel } from './printers/slots';
import { KEYS, lsMem, lsReadJSON, lsWriteJSON } from './state/storage';
import { deepEqual } from './undo/equal';

export const SETUP_KEY = KEYS.setup;

export interface SetupState {
  printers: PrinterProfile[];
  sets: FilamentSet[];
  printerId: string;
  setId: string;
}
/** The set that is active in a state. */
export const setOf = (s: SetupState): FilamentSet =>
  s.sets.find((x) => x.id === s.setId) ?? s.sets[0];
let counter = 0;
export const newId = (prefix: string): string =>
  `${prefix}-${Date.now().toString(36)}${(counter++).toString(36)}`;

/**
 * The setup with the active printer's slot count matched to the active set. The count is derived, never chosen:
 * a catalogue model has the heads it ships with or one per filament if that is more, an uploaded project its own
 * filaments or one per filament of the set. A stored count is ignored.
 */
export function fitPrinter(s: SetupState): SetupState {
  const set = setOf(s);
  const p = s.printers.find((x) => x.id === s.printerId) ?? P3C_PROFILE;
  const n = set.filaments.length;
  const m = p.template
    ? undefined
    : findPrinterModel(p.modelId ?? P3C_PROFILE.id);
  let next = p;
  if (m && (p.id === P3C_PROFILE.id || p.id === `model-${m.id}`))
    next = profileForModel(m, n, P3C_PROFILE);
  else if (m) next = { ...p, physicalSlots: physicalSlotsFor(m, n) };
  else if (p.template) {
    const own = p.template.settings.filament_colour;
    next = {
      ...p,
      physicalSlots: Math.max(n, Array.isArray(own) ? own.length : 1),
    };
  }
  if (next.id === p.id && next.physicalSlots === p.physicalSlots) return s;
  return {
    ...s,
    printers:
      next === P3C_PROFILE
        ? s.printers
        : [...s.printers.filter((x) => x.id !== next.id), next],
    printerId: next.id,
  };
}

/** A setup as stored, its items cleaned. Throws when an item does not read. */
export function readSetup(j: Partial<SetupState>): SetupState {
  const printerId = j.printerId ?? P3C_PROFILE.id;
  return fitPrinter({
    printers: cleanPrinters(j.printers ?? []),
    sets: withDefault((j.sets ?? []).map(cleanSet)),
    printerId: isRetiredPrinterId(printerId) ? P3C_PROFILE.id : printerId,
    setId: j.setId ?? DEFAULT_SET_ID,
  });
}

const cleanPrinters = (xs: unknown[]): PrinterProfile[] =>
  xs.filter((x) => !(isObj(x) && isRetiredPrinterId(x.id))).map(cleanPrinter);

/** The stored setup; null when there is none or it does not read. */
export function storedSetup(): SetupState | null {
  const j = lsReadJSON(SETUP_KEY) as Partial<SetupState> | null;
  if (!j) return null;
  try {
    return readSetup(
      upgradeSetup(j, usedOldSet(storedTexts())) as Partial<SetupState>,
    );
  } catch {
    return null;
  }
}

/** The records `usedOldSet` reads, as far as localStorage (or memory) holds them. */
export const storedTexts = (): Record<string, string | undefined> =>
  Object.fromEntries(
    Object.values(KEYS).flatMap((k) => {
      const t = lsMem()?.getItem(k);
      return t ? [[k, t]] : [];
    }),
  );

/** The setup as it is stored: marked as listing its sets itself. */
export const writeSetup = (s: SetupState): void => {
  lsWriteJSON(SETUP_KEY, { ...s, v: SETUP_VERSION });
};

export interface SetupFile {
  app: 'p3c-recolor';
  kind: 'setup';
  version: 1;
  printers: PrinterProfile[];
  sets: FilamentSet[];
}

/** The setup file that holds what a state has. */
export const setupText = (state: SetupState): string =>
  JSON.stringify(
    {
      app: 'p3c-recolor',
      kind: 'setup',
      version: 1,
      printers: state.printers,
      // the default set as it came is every browser's own
      sets: state.sets.filter((s) => !isUntouchedDefault(s)),
    } satisfies SetupFile,
    null,
    1,
  );

export const isObj = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null;

export function cleanSet(x: unknown): FilamentSet {
  if (!isObj(x) || !Array.isArray(x.filaments) || typeof x.name !== 'string')
    throw new Error('Not a filament set');
  const s: FilamentSet = {
    id: typeof x.id === 'string' && x.id ? x.id : newId('set'),
    name: x.name,
    filaments: x.filaments.map((f) => {
      if (!isObj(f) || typeof f.hex !== 'string' || typeof f.name !== 'string')
        throw new Error('Bad filament entry');
      return {
        slot: 0,
        name: f.name,
        hex: f.hex,
        ...(typeof f.id === 'string' ? { id: f.id } : {}),
        ...(typeof f.brand === 'string' ? { brand: f.brand } : {}),
        ...(typeof f.abbr === 'string' ? { abbr: f.abbr } : {}),
        ...(typeof f.td === 'number' ? { td: f.td } : {}),
        ...(typeof f.td === 'number' && parseTdSource(f.tdSource)
          ? { tdSource: parseTdSource(f.tdSource) }
          : {}),
        ...(typeof f.td === 'number' && f.tdAtLeast === true
          ? { tdAtLeast: true }
          : {}),
        ...(typeof f.material === 'string' && f.material
          ? { material: f.material }
          : {}),
        ...(isObj(f.transparency) &&
        (f.transparency.kind === 'clear' || f.transparency.kind === 'tinted')
          ? {
              transparency: {
                // earlier releases stored 'tinted' for colourless filaments the database tags 'translucent'
                kind:
                  f.transparency.kind === 'tinted' &&
                  !f.transparency.attenuationMm
                    ? seeThroughKind(f.hex)
                    : f.transparency.kind,
                ...(typeof f.transparency.attenuationMm === 'number' &&
                f.transparency.attenuationMm > 0
                  ? { attenuationMm: f.transparency.attenuationMm }
                  : {}),
              },
            }
          : {}),
        ...(f.calibrationOnly === true ? { calibrationOnly: true } : {}),
        ...(isObj(f.optics)
          ? {
              optics: f.optics as unknown as {
                mut: [number, number, number];
                alb: [number, number, number];
              },
            }
          : {}),
      };
    }),
  };
  return normalizeSet(s);
}
export function cleanPrinter(x: unknown): PrinterProfile {
  if (
    !isObj(x) ||
    typeof x.name !== 'string' ||
    typeof x.physicalSlots !== 'number'
  )
    throw new Error('Not a printer profile');
  const t = x.template as PrinterProfile['template'];
  if (x.template !== undefined && !(isObj(t) && isObj(t.settings)))
    throw new Error('Bad printer template');
  return {
    id: typeof x.id === 'string' && x.id ? x.id : newId('printer'),
    name: x.name,
    physicalSlots: Math.max(1, Math.floor(x.physicalSlots)),
    maxMixComponents:
      typeof x.maxMixComponents === 'number'
        ? Math.max(
            1,
            Math.min(MAX_MIX_COMPONENTS, Math.floor(x.maxMixComponents)),
          )
        : MAX_MIX_COMPONENTS,
    ...(typeof x.modelId === 'string' ? { modelId: x.modelId } : {}),
    ...(t ? { template: t } : {}),
    ...(isObj(x.info)
      ? { info: x.info as unknown as PrinterProfile['info'] }
      : {}),
  };
}

export function readSetupFile(text: string): {
  printers: PrinterProfile[];
  sets: FilamentSet[];
} {
  let j: unknown;
  try {
    j = JSON.parse(text);
  } catch {
    throw new Error('Not valid JSON');
  }
  if (!isObj(j) || j.kind !== 'setup') throw new Error('Not a setup file');
  return {
    printers: cleanPrinters(Array.isArray(j.printers) ? j.printers : []),
    sets: (Array.isArray(j.sets) ? j.sets : []).map(cleanSet),
  };
}

/** Names of the printers and sets in a setup file that exist here with other content (importing would replace them). */
export function conflictsWith(text: string, state: SetupState): string[] {
  const { printers, sets } = readSetupFile(text);
  // as the file would hold them: no key order, no undefined values
  const same = (a: unknown, b: unknown) =>
    deepEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)));
  // the TD labels are display only: a set that differs in nothing else is not a conflict
  const unlabelled = (s: FilamentSet): FilamentSet => ({
    ...s,
    filaments: s.filaments.map(
      ({ tdSource: _label, tdAtLeast: _atLeast, ...f }) => f,
    ),
  });
  return [
    ...printers
      .filter((p) => {
        const mine = state.printers.find((q) => q.id === p.id);
        return mine && !same(mine, p);
      })
      .map((p) => p.name),
    ...sets
      .filter((s) => {
        const mine = state.sets.find((q) => q.id === s.id);
        return (
          mine &&
          !isUntouchedDefault(mine) &&
          !isUntouchedDefault(s) &&
          !same(unlabelled(mine), unlabelled(s))
        );
      })
      .map((s) => s.name),
  ];
}
