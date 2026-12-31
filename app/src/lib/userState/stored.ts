// The stored setup, corrections, printed cards and viewer light as a UserState, pure. It reads the stored texts it
// is given and never writes or deletes anything; a part that cannot be read is skipped with its reason, never guessed.
// The calibrations are the one store's (calibration/recordStore.ts).
import { filamentId } from '../calibration/library';
import { validSwatch } from '../calibration/cardPlanStore';
import { cardPlanId } from '../calibration/card';
import { slotKeyOf, slotRecord, type StoredTexts } from '../calibration/slotFits';
import type { RGB } from '../color';
import { isUntouchedDefault, SETUP_VERSION, withDefault } from '../defaultSets';
import type { FilamentSet, SetFilament } from '../filaments';
import { P3C_ID, P3C_PROFILE, isRetiredPrinterId } from '../printers';
import { KEYS } from '../state/storage';
import { loadLightPrefs } from '../viewerLightPrefs';
import { filamentKey, identityOfLegacy } from './identity';
import {
  emptyUserState,
  type CorrectionRecord,
  type Filament,
  type Loadout,
  type Printer,
  type Problem,
  type UserState,
} from './schema';
import { setOf } from './sets';

export interface StoredState {
  state: UserState;
  /** what could not be read, and why */
  skipped: Problem[];
}

const isObj = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);
const rgbOf = (x: unknown): RGB | undefined =>
  Array.isArray(x) &&
  x.length === 3 &&
  x.every((v) => typeof v === 'number' && Number.isFinite(v))
    ? ([x[0], x[1], x[2]] as RGB)
    : undefined;
const byKey =
  <T>(f: (t: T) => string) =>
  (a: T, b: T) =>
    f(a) < f(b) ? -1 : f(a) > f(b) ? 1 : 0;
/** `savedAt` is a parameter so that reading twice gives the same document. */
export function userStateOfTexts(
  texts: StoredTexts,
  savedAt: string,
): StoredState {
  const skipped: Problem[] = [];
  const skip = (where: string, reason: string) =>
    skipped.push({ where, reason });
  const read = (key: string): unknown => {
    const t = texts[key];
    if (t === undefined) return undefined;
    try {
      return JSON.parse(t) as unknown;
    } catch {
      skip(key, 'not valid JSON');
      return undefined;
    }
  };
  const state = emptyUserState(savedAt);

  // ---- setup: printers, sets, active ids
  const stored = read(KEYS.setup);
  const setup =
    isObj(stored) && stored.v !== SETUP_VERSION ? undefined : stored;
  const customSets: FilamentSet[] = [];
  let activePrinter: string | undefined;
  let activeSet: string | undefined;
  const printers = new Map<string, Printer>();
  printers.set(
    P3C_ID,
    printerOf(P3C_PROFILE as unknown as Record<string, unknown>)!,
  );
  if (isObj(setup)) {
    (Array.isArray(setup.printers) ? setup.printers : []).forEach((p, i) => {
      if (isObj(p) && isRetiredPrinterId(p.id)) return;
      const r = printerOf(p);
      if (r) printers.set(r.id, r);
      else skip(`${KEYS.setup} printers[${i}]`, 'not a printer profile');
    });
    (Array.isArray(setup.sets) ? setup.sets : []).forEach((s, i) => {
      const r = setOf(s);
      if (r) customSets.push(r);
      else skip(`${KEYS.setup} sets[${i}]`, 'not a filament set');
    });
    if (typeof setup.printerId === 'string')
      activePrinter = isRetiredPrinterId(setup.printerId)
        ? P3C_ID
        : setup.printerId;
    if (typeof setup.setId === 'string') activeSet = setup.setId;
  } else if (setup !== undefined) skip(KEYS.setup, 'not an object');
  const sets = withDefault(customSets);

  // ---- filaments, from every set (the old built-in set is listed first, so its published attributes win)
  const filaments = new Map<string, Filament>();
  const keyOfSetFilament = new Map<string, string>(); // `filamentId` -> filament key
  const addFilament = (f: SetFilament): string => {
    const key = filamentKey(identityOfLegacy(f));
    const alias = f.hex ? filamentId(f) : undefined;
    const have = filaments.get(key);
    if (have) {
      if (alias && !have.aliases.includes(alias)) have.aliases.push(alias);
    } else {
      const id = identityOfLegacy(f);
      filaments.set(key, {
        key,
        brand: id.brand,
        ...(id.line ? { line: id.line } : {}),
        colour: id.colour,
        material: id.material,
        ...(f.hex ? { hex: f.hex } : {}),
        ...(f.td !== undefined ? { td: f.td } : {}),
        ...(f.td !== undefined && f.tdSource ? { tdSource: f.tdSource } : {}),
        ...(f.td !== undefined && f.tdAtLeast ? { tdAtLeast: true } : {}),
        ...(f.transparency ? { transparency: f.transparency } : {}),
        aliases: alias ? [alias] : [],
      });
    }
    if (alias) keyOfSetFilament.set(alias, key);
    return key;
  };
  // two brandless filaments of a colour are one identity: the untouched default set adds its attributes last, so
  // that it never stands in for those of a set of the user's
  for (const s of [...sets].sort(
    (a, b) => Number(isUntouchedDefault(a)) - Number(isUntouchedDefault(b)),
  ))
    for (const f of s.filaments) addFilament(f);
  /** a filament key read from storage: the known filament, else one made from the key itself */
  const addKey = (key: string): string => {
    if (!filaments.has(key)) {
      const [brand, line, colour, material] = key.split('|');
      filaments.set(key, {
        key,
        brand,
        ...(line ? { line } : {}),
        colour,
        material,
        aliases: [],
      });
    }
    return key;
  };
  // a filament a stored calibration names and no set holds any more
  for (const s of sets) {
    const k = slotKeyOf(s.id);
    const j = read(k);
    if (j !== undefined) slotRecord(k, j, addFilament, skip);
  }

  // ---- loadouts
  const loadouts: Loadout[] = sets.map((s) => ({
    id: s.id,
    name: s.name,
    ...(s.id === activeSet && activePrinter
      ? { printerId: activePrinter }
      : {}),
    heads: s.filaments.map((f) => keyOfSetFilament.get(filamentId(f)) ?? null),
    ...(s.filaments.some((f) => f.calibrationOnly)
      ? {
          calibrationOnly: s.filaments.flatMap((f, i) =>
            f.calibrationOnly ? [i] : [],
          ),
        }
      : {}),
  }));

  // ---- corrections
  const corrections = new Map<string, CorrectionRecord>();
  const v2 = read(KEYS.correctionsBySet);
  if (isObj(v2) && isObj(v2.sets)) {
    for (const bucket of Object.values(v2.sets)) {
      if (!isObj(bucket)) continue;
      for (const e of Object.values(bucket)) {
        const c = correctionOf(e, addKey);
        if (c) corrections.set(c.id, c);
        else skip(KEYS.correctionsBySet, 'a correction could not be read');
      }
    }
  } else if (v2 !== undefined)
    skip(KEYS.correctionsBySet, 'not a corrections store');
  // ---- printed cards, viewer light
  const cards = read(KEYS.printedCards);
  const printedCards = (Array.isArray(cards) ? cards : []).filter((c, i) => {
    const p = isObj(c) && isObj(c.plan) ? c.plan : undefined;
    const ok =
      !!p &&
      typeof c.planId === 'string' &&
      Array.isArray(p.nubs) &&
      Array.isArray(p.strips) &&
      cardPlanId(p as never) === c.planId;
    if (!ok)
      skip(`${KEYS.printedCards}[${i}]`, 'not a card plan of its own id');
    return ok;
  });
  if (cards !== undefined && !Array.isArray(cards))
    skip(KEYS.printedCards, 'not a list');
  const swatches = read(KEYS.printedSwatches);
  const printedSwatches = (Array.isArray(swatches) ? swatches : []).filter(
    (s, i) => {
      const ok = validSwatch(s);
      if (!ok)
        skip(`${KEYS.printedSwatches}[${i}]`, 'not a swatch of its own id');
      return ok;
    },
  );
  if (swatches !== undefined && !Array.isArray(swatches))
    skip(KEYS.printedSwatches, 'not a list');
  const light = texts[KEYS.viewerLight];
  const lightPrefs =
    light === undefined ? undefined : loadLightPrefs({ getItem: () => light });

  return {
    state: {
      ...state,
      filaments: [...filaments.values()].sort(byKey((f) => f.key)),
      printers: [...printers.values()].sort(byKey((p) => p.id)),
      loadouts,
      ...(corrections.size
        ? { corrections: [...corrections.values()].sort(byKey((c) => c.id)) }
        : {}),
      ...(printedCards.length ? { printedCards } : {}),
      ...(printedSwatches.length ? { printedSwatches } : {}),
      ...(activePrinter || activeSet
        ? {
            active: {
              ...(activePrinter && printers.has(activePrinter)
                ? { printerId: activePrinter }
                : {}),
              ...(activeSet && sets.some((s) => s.id === activeSet)
                ? { loadoutId: activeSet }
                : {}),
            },
          }
        : {}),
      ...(lightPrefs ? { prefs: { viewerLight: lightPrefs } } : {}),
    },
    skipped,
  };
}

function printerOf(p: unknown): Printer | undefined {
  if (
    !isObj(p) ||
    typeof p.id !== 'string' ||
    !p.id ||
    typeof p.name !== 'string' ||
    typeof p.physicalSlots !== 'number'
  )
    return undefined;
  return {
    id: p.id,
    name: p.name,
    heads: Math.max(1, Math.floor(p.physicalSlots)),
    ...(typeof p.modelId === 'string' ? { modelId: p.modelId } : {}),
    ...(typeof p.maxMixComponents === 'number'
      ? { maxMixComponents: p.maxMixComponents }
      : {}),
    ...(p.builtin === true ? { builtin: true } : {}),
    ...(isObj(p.template) ? { template: p.template } : {}),
    ...(isObj(p.info) ? { info: p.info } : {}),
  };
}

/** A stored correction: its recipe's materials are filament keys. */
function correctionOf(
  e: unknown,
  addKey: (key: string) => string,
): CorrectionRecord | undefined {
  if (!isObj(e) || !Array.isArray(e.parts)) return undefined;
  const lin = rgbOf(e.lin);
  if (!lin) return undefined;
  const parts: { key: string; ratio: number }[] = [];
  for (const p of e.parts) {
    if (!Array.isArray(p) || typeof p[0] !== 'string') return undefined;
    const ratio = Number(p[1]);
    // a filament key is brand|line|colour|material
    if (!Number.isFinite(ratio) || p[0].split('|').length !== 4)
      return undefined;
    parts.push({ key: addKey(p[0]), ratio });
  }
  parts.sort((a, b) => (a.key + a.ratio < b.key + b.ratio ? -1 : 1));
  return {
    id: `${parts.map((p) => `${p.key}@${p.ratio}`).join('+')}`,
    lin,
    parts,
  };
}
