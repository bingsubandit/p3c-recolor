// The result tables of the calibration dialog and its handling of saved calibration files.
import { useRef } from 'react';
import type { CardPlan } from '../lib/calibration/card';
import type { CardCoverage } from '../lib/calibration/cardCoverage';
import type { FitSummary } from '../lib/calibration/fit';
import type { MeasuredNub } from '../lib/calibration/measure';
import {
  currentCalibration,
  parseCalibration,
  toFile,
} from '../lib/calibration/store';
import { deltaE00, linToHex, linToLab } from '../lib/color';
import { isDebug } from '../lib/debug';
import { saveFile } from '../lib/download';
import { predictedLin, slotName } from '../lib/optimizer';
import * as Sets from '../lib/sets';
import { CheckRow } from './CalibrationSteps';
import { failureText } from './calibrationShared';

export function CoverageList({ coverage }: { coverage: CardCoverage }) {
  return (
    <ul
      className="cal-checks"
      aria-label="Coverage"
      data-testid="coverage-report"
    >
      {coverage.materials.map((m) => (
        <CheckRow
          key={m.slot}
          state={m.state === 'calibrated' ? 'ok' : 'warn'}
          detail={m.reshoot}
        >
          {m.name}:{' '}
          {m.state === 'calibrated'
            ? 'determined by the card'
            : 'estimated (the card does not determine it)'}
          {` (${m.pure} solo, ${m.mixtures} mixture patch${m.mixtures === 1 ? '' : 'es'})`}
        </CheckRow>
      ))}
    </ul>
  );
}

export function FitSummaryTable({
  summary,
  nMeasured,
}: {
  summary: FitSummary;
  nMeasured: number;
}) {
  return (
    <table className="legend">
      <thead>
        <tr>
          <th>Filament</th>
          <th>Patches</th>
          <th>Median dE00 before</th>
          <th>after</th>
        </tr>
      </thead>
      <tbody>
        {summary.perFilament.map((f) => (
          <tr key={f.filament}>
            <td>{slotName(f.filament + 1)}</td>
            <td>{f.n}</td>
            <td>{f.before.toFixed(1)}</td>
            <td className={f.after <= f.before ? 'good' : 'bad'}>
              {f.after.toFixed(1)}
            </td>
          </tr>
        ))}
        <tr>
          <td>
            <b>All</b>
          </td>
          <td>{nMeasured}</td>
          <td>{summary.before.toFixed(1)}</td>
          <td>{summary.after.toFixed(1)}</td>
        </tr>
      </tbody>
    </table>
  );
}

export function MeasuredTable({
  plan,
  measured,
  spread,
}: {
  plan: CardPlan;
  measured: readonly MeasuredNub[];
  spread: ReadonlyMap<number, number>;
}) {
  return (
    <table className="legend">
      <thead>
        <tr>
          <th>#</th>
          <th>Recipe</th>
          <th>Measured</th>
          <th>Predicted</th>
          <th>dE00</th>
          {spread.size > 0 && <th>Spread between photos (dE00)</th>}
        </tr>
      </thead>
      <tbody>
        {measured.map((m) => {
          const n = plan.nubs[m.index];
          const pred = predictedLin(n.recipe, 90);
          const de = deltaE00(linToLab(m.lin), linToLab(pred));
          return (
            <tr key={m.index}>
              <td>{m.index + 1}</td>
              <td>{n.label}</td>
              <td>
                <span
                  className="sw"
                  style={{ background: linToHex(m.lin) }}
                />{' '}
                {linToHex(m.lin)}
              </td>
              <td>
                <span
                  className="sw"
                  style={{ background: linToHex(pred) }}
                />{' '}
                {linToHex(pred)}
              </td>
              <td className={de > 8 ? 'bad' : ''}>{de.toFixed(1)}</td>
              {spread.size > 0 && (
                <td>{spread.get(m.index)?.toFixed(1) ?? ''}</td>
              )}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

interface FileProps {
  busy: boolean;
  onMessage: (message: string) => void;
}

/**
 * Reading a calibration file into the active set. `input` is rendered by the dialog on every step, `choose` opens it.
 */
export function useCalibrationImport(onMessage: (message: string) => void) {
  const importIn = useRef<HTMLInputElement>(null);
  const importCal = async (f: File | undefined) => {
    if (!f) return;
    try {
      const c = parseCalibration(await f.text());
      const r = await Sets.importCalibration(c);
      onMessage(
        `${
          r.tableApplied
            ? 'Calibration imported and applied.'
            : `Calibration imported: ${r.matched} of ${Sets.activeSet().filaments.length} filaments of this set are in the file. The recipe table is baked again for this set from their calibration.`
        }${r.unknownFits ? ' The file is a partial calibration that does not say which filaments it measured, so none of its filaments were marked calibrated.' : ''}`,
      );
    } catch (e) {
      onMessage(`Could not import: ${(e as Error).message}`);
    }
  };
  const input = (
    <input
      ref={importIn}
      type="file"
      accept=".json,application/json"
      hidden
      onChange={(e) => {
        void importCal(e.target.files?.[0]);
        e.target.value = '';
      }}
    />
  );
  return { input, choose: () => importIn.current?.click() };
}

/** The calibration in effect: export it, import one, or reset to the default. */
export function ActiveCalibration({
  busy,
  onMessage,
  onImport,
}: FileProps & { onImport: () => void }) {
  const cal = currentCalibration();
  const exportCal = async () => {
    if (!cal) return;
    try {
      const r = await saveFile(
        'p3c_calibration.json',
        JSON.stringify(toFile(cal)),
        'application/json',
      );
      onMessage(r.note ?? `Saved ${r.filename}.`);
    } catch (e) {
      onMessage(failureText(e));
    }
  };
  return (
    <>
      <h4>Active calibration</h4>
      <p className="note">
        {cal
          ? `${isDebug() && cal.roofWeight ? `Roof weight ${cal.roofWeight.toFixed(2)}. ` : ''}Custom calibration from ${cal.meta.fittedAt.slice(0, 10)}${cal.meta.after !== undefined ? ` (median dE00 ${cal.meta.before?.toFixed(1)} → ${cal.meta.after.toFixed(1)})` : ''}.`
          : 'Using the default calibration.'}
      </p>
      <div className="actions wrap">
        <button
          className="ui-btn"
          disabled={!cal || busy}
          onClick={() => void exportCal()}
        >
          Export calibration
        </button>
        <button
          className="ui-btn"
          disabled={busy}
          onClick={onImport}
        >
          Import calibration
        </button>
        <button
          className="ui-btn"
          disabled={!cal || busy}
          onClick={() =>
            void Sets.resetActiveCalibration().then((others) =>
              onMessage(
                others.length
                  ? `Reset to the default calibration. These filaments are in ${others.join(', ')} too, so those sets lost their calibration as well.`
                  : 'Reset to the default calibration.',
              ),
            )
          }
        >
          Reset to default calibration
        </button>
      </div>
    </>
  );
}

/** A saved calibration that was made for other filaments than these, with the choice to use it. */
export function UnmatchedCalibration({ busy, onMessage }: FileProps) {
  const unmatched = Sets.unmatchedCalibration();
  if (!unmatched) return null;
  return (
    <p className="note" role="status">
      A saved calibration from{' '}
      {new Date(unmatched.fittedAt).toLocaleDateString()} doesn't match these
      filaments.{' '}
      <button
        className="ui-btn"
        disabled={busy}
        onClick={() =>
          void Sets.useUnmatchedCalibration()
            .then(() => onMessage('Saved calibration applied.'))
            .catch((e) => onMessage(failureText(e)))
        }
      >
        Use it anyway
      </button>
    </p>
  );
}
