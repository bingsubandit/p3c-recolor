// Which calibration each filament of a set has: family, status, shared terms and the light model composed from
// them. The setup is sets.ts's: what is read from it comes in through `createSetStatus`.
import {
  APP_TRANSPARENT_INIT,
  measuredBases,
  modelFromSet,
  type BuildTableOptions,
  type FilamentSet,
} from './filaments';
import {
  fitKey,
  type Family,
  type OpticsSource,
  type SharedTermsV2,
} from './calibration/library';
import { lookupSetFits, type CalibrationStore } from './calibration/records';
import { calibrations } from './calibration/recordStore';
import {
  chooseTerms,
  convertsInWorker,
  missingConversions,
  prepareConversions,
  type TermsFit,
} from './calibration/sharedTerms';
import { sameTerms, type Terms } from './calibration/sharedTermsConvert';
import type { CalibrationRecord, FilamentOptics } from './userState/schema';
import type { Model } from './lightmodel/model';
import type { ModelV2 } from './lightmodel/v2/types';
import { DEFAULT_DEPOSIT } from './lightmodel/v2/model';
import type { RGB } from './color';
import { genericShared } from './genericOptics';
import { printerKey, type PrinterProfile } from './printers';
import { filamentKey, identityOfLegacy } from './userState/identity';
import { hashText } from './setIdentity';

/** A filament's fit in use (calibration/records.ts). */
export interface FitEntry {
  optics: { mut: RGB; alb: RGB };
  base?: RGB;
  g?: number;
  fittedAt: string;
  source: OpticsSource;
  printer: string;
  reference?: true;
}
export interface FitMatch {
  entry: FitEntry;
  record: CalibrationRecord;
}

const entryOf = (r: CalibrationRecord, f: FilamentOptics): FitEntry => ({
  optics: { mut: f.mut, alb: f.alb },
  ...(f.base ? { base: f.base } : {}),
  ...(f.g !== undefined ? { g: f.g } : {}),
  fittedAt: r.fittedAt,
  source: r.source,
  printer: r.printerModel,
  ...(f.asReference ? { reference: true as const } : {}),
});

export interface FilamentStatus {
  slot: number;
  name: string;
  calibrated: boolean;
  /** black or white held at its estimate beside the fitted filaments: not fitted itself */
  reference?: true;
  /** ISO date of the fit ('built-in' for the shipped CMYKW optics) */
  fittedAt?: string;
  source?: string;
  /** family of the stored optics that the set's model uses for this filament (the set's family) */
  family?: Family;
  /** printer the stored optics were fitted on (catalogue model id; the P3C for the shipped and older ones) */
  printer?: string;
  /** why the filament's stored optics are not used, e.g. a v1 filament in a set that has v2 ones */
  note?: string;
}

/** Shown for a v1 filament in a set that has v2 ones: the set falls back to v1 until it is recalibrated. */
export const RECALIBRATE_V3 = 'recalibrate with plate v3';

export interface SetFamily {
  family: Family;
  /** calibrated filaments (any family) without a v2 record; non-empty when a v2 filament is held back */
  blockedBy: number[];
  /** a v2 record exists for at least one filament */
  anyV2: boolean;
}

/**
 * The record whose v2 shared terms go with the matched fits: the one that supplies most of them, then the newest.
 * v1 fits are converted to one set of terms instead (calibration/sharedTerms.ts).
 */
export function sharedSource(
  matches: readonly (FitMatch | undefined)[],
): CalibrationRecord | undefined {
  const votes = new Map<CalibrationRecord, { n: number; at: number }>();
  for (const m of matches) {
    if (!m) continue;
    const at = Date.parse(m.entry.fittedAt);
    votes.set(m.record, {
      n: (votes.get(m.record)?.n ?? 0) + 1,
      at: Number.isFinite(at) ? at : -Infinity,
    });
  }
  return [...votes.entries()].sort(
    ([, a], [, b]) => b.n - a.n || b.at - a.at,
  )[0]?.[0];
}

/** The v1 terms a matched fit was made under. */
function fitTerms(m: FitMatch): Terms {
  const s = m.record.shared as Partial<Terms> | undefined;
  const t =
    [s?.rback, s?.ri, s?.layer, s?.depth].every((x) => typeof x === 'number') &&
    (s as Terms);
  const { rback, ri, layer, depth } = t || genericShared();
  return { rback, ri, layer, depth };
}

/** A set's v1 fits with their terms; `slots` gives the filament of each. */
export interface SetTerms {
  fits: TermsFit[];
  slots: number[];
}
export const isMixed = ({ fits }: SetTerms): boolean =>
  fits.some((f) => !sameTerms(f.terms, fits[0].terms));

/** Which fits and terms a table of a mixed set holds. */
export const termsKey = (t: SetTerms): string => hashText(JSON.stringify(t));
export const conversionsPending = (t: SetTerms): boolean =>
  convertsInWorker() && missingConversions(t.fits).length > 0;

/** The status functions of the setup that `activeSet` and `activePrinter` read; `changed` tells its listeners. */
export function createSetStatus({
  activeSet,
  activePrinter,
  changed: notify,
}: {
  activeSet: () => FilamentSet;
  activePrinter: () => PrinterProfile;
  changed: () => void;
}) {
  /**
   * The one matcher of fits to a set's filaments (userState/match.ts). A fit belongs to a filament, wherever it was made:
   * per filament the newest fit on the active printer's model, else the newest on any printer, else none (the estimate
   * from hex and TD). Every status, optics, family and export path goes through here.
   */
  function matchSetFits(
    set: FilamentSet,
    family: Family,
    store: CalibrationStore = calibrations(),
  ): (FitMatch | undefined)[] {
    return lookupSetFits(
      store,
      set.filaments.map(fitKey),
      printerKey(activePrinter()),
      family,
    ).map((m) =>
      m.record && m.optics
        ? { entry: entryOf(m.record, m.optics), record: m.record }
        : undefined,
    );
  }
  function setCalibrationOf(
    set: FilamentSet,
    family: Family,
    store?: CalibrationStore,
  ): (FitEntry | undefined)[] {
    return matchSetFits(set, family, store).map((m) => m?.entry);
  }

  /**
   * The model family of a set (plan 2.6): v2 only when every calibrated filament has a v2 record (and at
   * least one exists); otherwise v1. Uncalibrated filaments do not count: they come from the hex + TD prior.
   */
  function setFamily(
    set: FilamentSet = activeSet(),
    store: CalibrationStore = calibrations(),
  ): SetFamily {
    const e1 = setCalibrationOf(set, 'v1', store);
    const e2 = setCalibrationOf(set, 'v2', store);
    const blockedBy: number[] = [];
    let anyV2 = false;
    set.filaments.forEach((_, i) => {
      if (e2[i]) anyV2 = true;
      else if (e1[i]) blockedBy.push(i);
    });
    return {
      family: anyV2 && blockedBy.length === 0 ? 'v2' : 'v1',
      blockedBy,
      anyV2,
    };
  }

  /** Which filaments of a set (default: the active one) have stored optics, in the family the set uses. */
  function calibrationStatus(set: FilamentSet = activeSet()): FilamentStatus[] {
    const fam = setFamily(set);
    const entries = setCalibrationOf(set, fam.family);
    const unused = fam.family === 'v1' ? unconvertible(set) : undefined;
    return set.filaments.map((f, i) => {
      const e = unused?.has(i) ? undefined : entries[i];
      const held = fam.anyV2 && fam.blockedBy.includes(i);
      return {
        slot: i + 1,
        name: f.name,
        calibrated: !!e,
        ...(e
          ? {
              fittedAt: e.fittedAt,
              source: e.source,
              printer: e.printer,
              ...(e.reference ? { reference: true as const } : {}),
            }
          : {}),
        family: fam.family,
        ...(held ? { note: RECALIBRATE_V3 } : {}),
      };
    });
  }

  /** Filament keys of the set's calibrated filaments (what a partial calibration file says it measured). */
  const calibratedKeys = (set: FilamentSet = activeSet()): string[] =>
    calibrationStatus(set).flatMap((st, i) =>
      st.calibrated && !st.reference
        ? [filamentKey(identityOfLegacy(set.filaments[i]))]
        : [],
    );

  /**
   * Whether "new filaments only" can run with plate v3 for `free` (0-based filaments being calibrated): the
   * filaments kept fixed that have optics must have v2 records, since v1 and v2 optics are never mixed.
   */
  function newOnlyV3Check(
    free: number[],
    set: FilamentSet = activeSet(),
  ): { ok: true } | { ok: false; reason: string } {
    const e1 = setCalibrationOf(set, 'v1');
    const e2 = setCalibrationOf(set, 'v2');
    const bad = set.filaments
      .map((f, i) => (!free.includes(i) && !e2[i] && e1[i] ? f.name : null))
      .filter((x): x is string => x !== null);
    return bad.length === 0
      ? { ok: true }
      : {
          ok: false,
          reason: `${bad.join(', ')} ${bad.length > 1 ? 'have' : 'has'} only plate v1 optics, which cannot be combined with a v3 fit; calibrate the full v3 plate instead`,
        };
  }

  /** The slope weight a computed table takes over from the calibration that gives the set most of its fits. */
  function roofWeightOf(set: FilamentSet): number | undefined {
    const r = sharedSource(matchSetFits(set, 'v1'));
    return (r?.shared?.roofWeight as number | undefined) ?? r?.roofWeight;
  }

  function termsOfSet(
    set: FilamentSet,
    matches = matchSetFits(set, 'v1'),
  ): SetTerms {
    const out: SetTerms = { fits: [], slots: [] };
    matches.forEach((m, i) => {
      if (!m) return;
      const at = Date.parse(m.entry.fittedAt);
      out.slots.push(i);
      out.fits.push({
        optics: m.entry.optics,
        terms: fitTerms(m),
        // a calibration belongs to filaments, not to a set
        own: false,
        at: Number.isFinite(at) ? at : Number.NEGATIVE_INFINITY,
      });
    });
    return out;
  }
  /** The set's fits when they were made under different shared terms and its model is v1; else undefined. */
  function mixedOf(set: FilamentSet): SetTerms | undefined {
    const t = termsOfSet(set);
    return isMixed(t) && setFamily(set).family === 'v1' ? t : undefined;
  }

  const sharedTermsKey = (
    set: FilamentSet = activeSet(),
  ): string | undefined => {
    const mixed = mixedOf(set);
    return mixed && termsKey(mixed);
  };

  const preparing = new Set<string>();
  /**
   * The filaments (0-based) whose fit cannot be converted to the set's terms: they are estimates. While a worker is
   * still computing none is named; the listeners are told when it has finished.
   */
  function unconvertible(set: FilamentSet): Set<number> {
    const t = termsOfSet(set);
    if (!isMixed(t)) return new Set();
    if (conversionsPending(t)) {
      const key = termsKey(t);
      if (!preparing.has(key)) {
        preparing.add(key);
        void prepareConversions(t.fits).then(() => {
          preparing.delete(key);
          notify();
        });
      }
      return new Set();
    }
    const { alb } = chooseTerms(t.fits);
    return new Set(t.slots.filter((_, k) => !alb[k]));
  }

  /**
   * Inputs for a set's model: the set with stored optics (of one family) filled in, the shared terms and
   * measured bases to use, and which filaments were calibrated.
   */
  function composeInputs(
    set: FilamentSet,
    family: Family = 'v1',
    store?: CalibrationStore,
  ): [
    FilamentSet,
    Pick<BuildTableOptions, 'modelOptions'>['modelOptions'] & object,
    boolean[],
    (FitEntry | undefined)[],
  ] {
    const matches = matchSetFits(set, family, store);
    const entries = matches.map((m) => m?.entry);
    let shared:
      { rback?: number; ri: number; layer: number; depth: number } | undefined;
    if (family === 'v1') {
      const t = termsOfSet(set, matches);
      if (isMixed(t)) {
        const choice = chooseTerms(t.fits);
        shared = choice.terms;
        t.slots.forEach((i, k) => {
          const alb = choice.alb[k];
          const e = entries[i]!;
          entries[i] = alb
            ? { ...e, optics: { mut: e.optics.mut, alb } }
            : undefined;
        });
      } else shared = t.fits[0]?.terms;
    }
    const filled: FilamentSet = {
      ...set,
      filaments: set.filaments.map((f, i) => {
        const e = entries[i];
        return e ? { ...f, optics: e.optics } : f;
      }),
    };
    const bases = entries.map((e) => e?.base);
    if (family === 'v2') {
      // only used to invert the prior of uncalibrated filaments; a cavity interior has no rback
      const sh = sharedSource(matches)?.shared as SharedTermsV2 | undefined;
      if (sh)
        shared = {
          ...(sh.interior.kind === 'mirror'
            ? { rback: sh.interior.rback }
            : {}),
          ri: sh.ri,
          layer: sh.layer,
          depth: sh.depth,
        };
    }
    return [
      filled,
      { bases, ...(shared ? { shared: shared as never } : {}) },
      entries.map(Boolean),
      entries,
    ];
  }

  /**
   * The v1 light model of a set from the stored calibrations (v1 optics where known, hex/TD defaults elsewhere). "v1" is the model
   * family (use composeModelFor to get the family the set calls for), not the kernel: the estimated filaments are inverted
   * on the engine at BAKE_TARGET_DE00 and ESTIMATE_SEED, exactly as `buildSetTable` inverts them, so the current model
   * and the table of a partly calibrated set agree (stage 2 S1).
   */
  function composeModel(set: FilamentSet): Model {
    const [filled, opts] = composeInputs(set, 'v1');
    return modelFromSet(filled, {
      ...opts,
      transparentInit: APP_TRANSPARENT_INIT,
    });
  }

  /** `composeModel(set).measuredBase`, without the inversion. */
  function composeBases(set: FilamentSet): RGB[] {
    const [filled, opts] = composeInputs(set, 'v1');
    return measuredBases(filled.filaments, opts.bases);
  }

  /** The v2 model of a set whose calibrated filaments all have v2 records (see setFamily). */
  function composeModelV2(set: FilamentSet): ModelV2 {
    const [filled, opts, , entries] = composeInputs(set, 'v2');
    const m1 = modelFromSet(filled, {
      ...opts,
      transparentInit: APP_TRANSPARENT_INIT,
    });
    const sh = sharedSource(matchSetFits(set, 'v2'))?.shared as
      SharedTermsV2 | undefined;
    const hasG = entries.some((e) => e?.g !== undefined);
    const physical = sh?.blackModel === 'physical' && !!sh.black;
    return {
      family: 'v2',
      filaments: m1.filaments.map((f, i) => ({
        mut: [...f.mut] as RGB,
        alb: [...f.alb] as RGB,
        ...(hasG ? { g: entries[i]?.g ?? 0 } : {}),
      })),
      ri: m1.ri,
      interior: sh ? { ...sh.interior } : { kind: 'mirror', rback: m1.rback },
      layer: m1.layer,
      depth: m1.depth,
      blackModel: physical ? 'physical' : 'patch',
      deposit: sh?.deposit ?? DEFAULT_DEPOSIT,
      ...(physical && sh?.black ? { black: { ...sh.black } } : {}),
      ...(m1.measuredBase ? { measuredBase: m1.measuredBase } : {}),
      ...(m1.dark ? { dark: m1.dark } : {}),
      ...(m1.white ? { white: m1.white } : {}),
    };
  }

  /** The model a set calls for: ModelV2 when every calibrated filament has v2 optics, else the v1 model. */
  function composeModelFor(set: FilamentSet): Model | ModelV2 {
    return setFamily(set).family === 'v2'
      ? composeModelV2(set)
      : composeModel(set);
  }

  return {
    matchSetFits,
    setCalibrationOf,
    setFamily,
    calibrationStatus,
    calibratedKeys,
    newOnlyV3Check,
    roofWeightOf,
    termsOfSet,
    mixedOf,
    sharedTermsKey,
    unconvertible,
    composeInputs,
    composeModel,
    composeBases,
    composeModelV2,
    composeModelFor,
  };
}
export type SetStatus = ReturnType<typeof createSetStatus>;
