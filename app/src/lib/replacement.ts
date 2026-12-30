// What a recalculated calibration makes of the saved sets' tables (calibration/recalculate.ts). Planning only: sets.ts
// puts a plan in use and takes it back, as that changes the activation state.
import * as Cal from './calibration/store';
import { calibrations } from './calibration/recordStore';
import {
  replaceRecord,
  type CalibrationStore,
  type FitMeta,
} from './calibration/records';
import { prepareConversions } from './calibration/sharedTerms';
import { stamps } from './calibration/stages';
import type { CalibrationRecord, FilamentOptics } from './userState/schema';
import type { Model } from './lightmodel/model';
import { buildSetTable, quickTable, type FilamentSet } from './filaments';
import { printerKey, type PrinterProfile } from './printers';
import { identityOfSet, setKeys } from './setIdentity';
import { isMixed, termsKey, type SetStatus } from './setStatus';

/** A table of a set as the recalculated calibration gives it, with what it was composed from. */
export interface PlannedTable {
  set: string;
  calibration: Cal.Calibration;
  inputs: string;
}

/** The planning functions of the setup the arguments read. */
export function createReplacementPlanner({
  activeSet,
  activePrinter,
  allSets,
  calKey,
  estimateKey,
  status: { matchSetFits, setFamily, composeInputs, termsOfSet, roofWeightOf },
}: {
  activeSet: () => FilamentSet;
  activePrinter: () => PrinterProfile;
  allSets: () => FilamentSet[];
  calKey: (s: FilamentSet) => string;
  estimateKey: (filled: FilamentSet, p: PrinterProfile) => string;
  status: SetStatus;
}) {
  /** The calibrations whose optics the active set shows. */
  const recordsInUse = (): CalibrationRecord[] => [
    ...new Set(
      matchSetFits(activeSet(), 'v1').flatMap((m) => (m ? [m.record] : [])),
    ),
  ];

  const inputsUnder = (set: FilamentSet, store: CalibrationStore): string =>
    JSON.stringify([
      set.filaments,
      activePrinter().id,
      composeInputs(set, 'v1', store).slice(0, 3),
    ]);

  /**
   * The tables every saved set that shows record `old` needs once `meta` and `filaments` take its place. `fitted` is
   * the fit's own model and table: a set whose calibrated filaments have exactly its optics takes it, as after a new
   * calibration; another is baked from its calibrations. Nothing is stored or shown.
   */
  async function planReplacement(
    old: string,
    meta: FitMeta,
    filaments: FilamentOptics[],
    fitted: {
      keys: string[];
      model: Model;
      table: Cal.Calibration['table'];
      before: number;
      after: number;
      n: number;
    },
    opts: {
      signal?: AbortSignal;
      workers?: number;
      onProgress?: (f: number) => void;
    },
  ): Promise<PlannedTable[]> {
    const store = replaceRecord(calibrations(), old, meta, filaments).store;
    const uses = (s: FilamentSet) =>
      setFamily(s).family === 'v1' &&
      matchSetFits(s, 'v1').some((m) => m?.record.id === old);
    const affected = allSets().filter(uses);
    const out: PlannedTable[] = [];
    for (const [at, s] of affected.entries()) {
      const matches = matchSetFits(s, 'v1', store);
      const terms = termsOfSet(s, matches);
      if (isMixed(terms)) await prepareConversions(terms.fits);
      const flags = matches.map(Boolean);
      const all = flags.every(Boolean);
      const keys = setKeys(s);
      const same = (a: readonly number[], b: readonly number[]) =>
        a.every((v, i) => v === b[i]);
      const own =
        !isMixed(terms) &&
        JSON.stringify(keys) === JSON.stringify(fitted.keys) &&
        matches.every((m, i) => {
          const f = fitted.model.filaments[i];
          return (
            !m ||
            (same(m.entry.optics.mut, f.mut) && same(m.entry.optics.alb, f.alb))
          );
        });
      let calibration: Cal.Calibration;
      if (own)
        calibration = {
          model: fitted.model,
          table: fitted.table,
          meta: {
            identity: identityOfSet(s),
            printer: printerKey(activePrinter()),
            ...(all
              ? {}
              : {
                  partial: true,
                  calibratedKeys: keys.filter((_, i) => flags[i]),
                }),
            fittedAt: meta.fittedAt,
            before: fitted.before,
            after: fitted.after,
            nObservations: fitted.n,
            ...stamps('fit', 'model'),
          },
          roofWeight: roofWeightOf(s),
        };
      else {
        const [filled, modelOptions] = composeInputs(s, 'v1', store);
        const built = await buildSetTable(filled, {
          maxComponents: activePrinter().maxMixComponents,
          modelOptions,
          uncalibrated: false,
          signal: opts.signal,
          workers: opts.workers,
          onProgress: (done, total) =>
            opts.onProgress?.((at + done / total) / affected.length),
        });
        calibration = {
          model: built.model,
          table: built.table,
          meta: {
            fittedAt: meta.fittedAt,
            identity: identityOfSet(s),
            estimateKey: estimateKey(filled, activePrinter()),
            ...stamps('model'),
            ...(all ? {} : { partial: true }),
            ...(isMixed(terms) ? { sharedTerms: termsKey(terms) } : {}),
          },
          roofWeight: roofWeightOf(s),
        };
      }
      out.push({ set: s.id, calibration, inputs: inputsUnder(s, store) });
    }
    return out;
  }

  /** The table a set shows, as the base of a new bake of it (its filaments, roles and most filaments per mix). */
  async function tableBase(
    set: FilamentSet,
  ): Promise<Cal.Calibration['table']> {
    return (
      (allSets().some((s) => s.id === set.id)
        ? (await Cal.loadStored(calKey(set)))?.table
        : undefined) ?? quickTable(set, activePrinter().maxMixComponents)
    );
  }

  return { recordsInUse, inputsUnder, planReplacement, tableBase };
}
