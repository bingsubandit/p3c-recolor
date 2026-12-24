import { useCardEstimate } from '../hooks/useCardEstimate';
import { gramsRangeText, timeRangeText } from '../lib/printSummary';
import type { SetupStatus } from '../lib/setupStatus';
import { Button, Chip, Icon, Panel, StatusSymbol } from '../ui';

/** The start page's view of what is loaded: the set, the printer and how far the colours can be trusted. */
export function SetupCard({
  status,
  printerName,
  onChange,
  onCalibrate,
  onLoadSetup,
}: {
  status: SetupStatus;
  printerName: string;
  /** opens the Setup panel */
  onChange: () => void;
  onCalibrate: () => void;
  /** given while nothing of the user's is stored: a setup file brings it back */
  onLoadSetup?: () => void;
}) {
  const offer = status.kind !== 'calibrated' && status.kind !== 'updating';
  const card = useCardEstimate(offer);
  return (
    <Panel
      card
      className="setupcard"
      aria-label="Your setup"
      data-testid="set-line"
      data-state={status.kind}
    >
      <div className="who">
        <strong>{status.setName}</strong>
        <span className="ui-field-hint">{printerName}</span>
        <Chip tone={status.tone === 'mute' ? 'plain' : status.tone}>
          <StatusSymbol kind={status.symbol} tone={status.tone} />
          {status.words}
        </Chip>
      </div>
      {offer && card && (
        <p className="ui-field-hint cost" data-testid="card-cost">
          Calibration card
          <span>
            <Icon name="clock" /> {timeRangeText(card.seconds)}
          </span>
          <span>
            <Icon name="weight" /> {gramsRangeText(card.grams)}
          </span>
        </p>
      )}
      <div className="btns">
        {offer && (
          <Button onClick={onCalibrate}>
            {status.action?.kind === 'calibrate'
              ? status.action.label
              : 'Calibrate'}
          </Button>
        )}
        <Button onClick={onChange}>Change…</Button>
        {onLoadSetup && (
          <Button variant="quiet" icon="upload" onClick={onLoadSetup}>
            Load setup file…
          </Button>
        )}
      </div>
    </Panel>
  );
}
