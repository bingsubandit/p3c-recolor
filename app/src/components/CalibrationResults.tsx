// The result tables of the calibration dialog, and the saved calibration that fits no filament of the set.
import type { CardPlan } from '../lib/calibration/card';
import type { CardCoverage } from '../lib/calibration/cardCoverage';
import type { FitSummary } from '../lib/calibration/fit';
import type { MeasuredNub } from '../lib/calibration/measure';
import { deltaE00, linToLab } from '../lib/color';
import { predictedLin, slotName, toDisplayHex } from '../lib/optimizer';
import * as Sets from '../lib/sets';
import { Button } from '../ui';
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
                  style={{ background: toDisplayHex(m.lin) }}
                />{' '}
                {toDisplayHex(m.lin)}
              </td>
              <td>
                <span
                  className="sw"
                  style={{ background: toDisplayHex(pred) }}
                />{' '}
                {toDisplayHex(pred)}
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

/** A saved calibration that was made for other filaments than these, with the choice to use it. */
export function UnmatchedCalibration({
  busy,
  onMessage,
}: {
  busy: boolean;
  onMessage: (message: string) => void;
}) {
  const unmatched = Sets.unmatchedCalibration();
  if (!unmatched) return null;
  return (
    <p role="status">
      A saved calibration from{' '}
      {new Date(unmatched.fittedAt).toLocaleDateString()} doesn't match these
      filaments.{' '}
      <Button
        disabled={busy}
        onClick={() =>
          void Sets.useUnmatchedCalibration()
            .then(() => onMessage('Saved calibration applied.'))
            .catch((e) => onMessage(failureText(e)))
        }
      >
        Use it anyway
      </Button>
    </p>
  );
}
