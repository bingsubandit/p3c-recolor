import { useRef, useState, useSyncExternalStore } from 'react';
import * as Cal from '../lib/calibration/store';
import {
  DEFAULT_TD,
  estimateBakeSeconds,
  photonsForTime,
  recipePlanFor,
} from '../lib/filaments';
import * as Sets from '../lib/sets';
import { saveFile } from '../lib/download';
import { CalibrationStatus } from './CalibrationStatus';
import { FilamentList } from './FilamentList';
import { PrinterCard } from './PrinterCard';

const workersNow = () =>
  Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 1));

const fmtSeconds = (s: number) =>
  s < 90 ? `${Math.max(1, Math.round(s))} s` : `${Math.round(s / 60)} min`;

/** Printer card and filament list (UI stage 3); the colour-table build and setup files sit under Advanced. */
export function PrinterSetup({ photons }: { photons?: number }) {
  return (
    <>
      <PrinterCard />
      <FilamentList advanced={<Advanced photons={photons} />} />
    </>
  );
}

/** Colour-table status and rebuild, calibration per filament, setup file save and load. */
function Advanced({ photons: bakePhotons }: { photons?: number }) {
  useSyncExternalStore(Sets.subscribeSetup, Sets.getSetupVersion);
  useSyncExternalStore(Cal.subscribe, Cal.getVersion);
  const printer = Sets.activePrinter();
  const set = Sets.activeSet();
  const [msg, setMsg] = useState<string | null>(null);
  const [progress, setProgress] = useState<{
    stage: string;
    frac: number;
  } | null>(null);
  const abort = useRef<AbortController | null>(null);
  const importIn = useRef<HTMLInputElement>(null);
  const problems = Sets.setupProblems();
  const plan = recipePlanFor(set, printer.maxMixComponents);
  const workers = workersNow();
  const photonCount = photonsForTime(plan.count, workers);
  const calibrated = Cal.currentCalibration();
  const quick = Sets.isQuickTable();
  const estimate = useSyncExternalStore(
    Sets.subscribeEstimate,
    Sets.getEstimateState,
  );

  const rebuild = async () => {
    const ac = new AbortController();
    abort.current = ac;
    setMsg(null);
    setProgress({ stage: 'Preparing optics', frac: 0 });
    try {
      const b = await Sets.rebuildActiveTable({
        workers,
        photons: bakePhotons,
        signal: ac.signal,
        onOptics: (d, t) =>
          setProgress({ stage: 'Preparing optics', frac: d / t }),
        onProgress: (d, t) => setProgress({ stage: 'Baking', frac: d / t }),
      });
      setMsg(`Built ${b.plan.count} recipes (uncalibrated optics).`);
    } catch (e) {
      const er = e as Error;
      // superseded by another set, printer or rebuild: that configuration owns the panel now
      if (er instanceof Sets.StaleResultError) return;
      setMsg(er.name === 'AbortError' ? 'Cancelled.' : `Failed: ${er.message}`);
    } finally {
      if (abort.current === ac) {
        setProgress(null);
        abort.current = null;
      }
    }
  };

  const exportJson = async () => {
    try {
      const r = await saveFile(
        'p3c_recolor_setup.json',
        Sets.exportSetup(),
        'application/json',
      );
      setMsg(r.note ?? `Saved ${r.filename}.`);
    } catch (e) {
      const er = e as { code?: string; message?: string };
      setMsg(er.code === 'declined' ? 'Cancelled.' : `Failed: ${er.message}`);
    }
  };

  return (
    <>
      <CalibrationStatus filaments={Sets.calibrationStatus(set)} />
      <p className="note" data-testid="table-status">
        {set.builtin
          ? calibrated
            ? 'Colour table: your calibration.'
            : 'Colour table: estimate from the published colours and TD (no calibration).'
          : quick
            ? estimate === 'simplified'
              ? `Colour table: simplified estimate (linear mix of the hex colours, ${plan.count} recipes). The full estimate failed (${Sets.getEstimateFailure()}); rebuild the colour table to try again.`
              : `Colour table: instant estimate (linear mix of the hex colours, ${plan.count} recipes), provisional while the full estimate from hex colours and TD is calculated.`
            : calibrated?.meta.partial
              ? `Colour table: ${plan.count} recipes from your calibrated filaments plus default optics for the rest. Open Calibrate and print the new filaments only.`
              : calibrated?.meta.uncalibrated
                ? `Colour table: ${plan.count} recipes baked from default optics (hex + TD). Uncalibrated: predictions are estimates until you calibrate.`
                : 'Colour table: from your calibration.'}
      </p>
      {!set.builtin && (
        <>
          {progress ? (
            <>
              <progress value={progress.frac} max={1} />
              <p className="note">
                {progress.stage} {Math.round(progress.frac * 100)}%
              </p>
              <button
                className="ghost small"
                onClick={() => abort.current?.abort()}
              >
                Cancel
              </button>
            </>
          ) : (
            <>
              <button
                className="ghost"
                disabled={problems.length > 0}
                onClick={() => void rebuild()}
              >
                Rebuild colour table
              </button>
              <p className="note">
                {plan.count} recipes (pairs and triples
                {plan.coarsened ? ', coarser grid to stay under the cap' : ''}
                ); about{' '}
                {fmtSeconds(
                  estimateBakeSeconds(plan.count, photonCount, workers),
                )}{' '}
                on this device. Optics are guessed from hex colour and TD
                (default {DEFAULT_TD} mm): treat predictions as uncalibrated.
              </p>
            </>
          )}
        </>
      )}
      <div className="actions wrap">
        <button className="ghost small" onClick={() => void exportJson()}>
          Save setup…
        </button>
        <button
          className="ghost small"
          onClick={() => importIn.current?.click()}
        >
          Load setup…
        </button>
        <input
          ref={importIn}
          type="file"
          accept=".json,application/json"
          hidden
          aria-label="Import setup file"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            try {
              const r = Sets.importSetup(await f.text());
              setMsg(`Imported ${r.printers} printers and ${r.sets} sets.`);
            } catch (er) {
              setMsg(`Could not import: ${(er as Error).message}`);
            }
          }}
        />
      </div>
      {msg && (
        <p className="note" role="status">
          {msg}
        </p>
      )}
    </>
  );
}
