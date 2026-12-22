import { useEffect, useState } from 'react';
import { estimateCard } from '../lib/calibration/cardEstimate';
import { buildCardPrint, planCard } from '../lib/calibration/card';
import type { PrintEstimate } from '../lib/printEstimate';
import { gramsRangeText, timeRangeText } from '../lib/printSummary';
import * as Sets from '../lib/sets';
import { Icon } from './Icon';

/** Let the page paint before the card is built for its estimate. */
const BUILD_AFTER_PAINT_MS = 250;

/** Print time and filament of the calibration card for the active printer and filaments; null until known. */
function useCardEstimate(): PrintEstimate | null {
  const [estimate, setEstimate] = useState<PrintEstimate | null>(null);
  const version = Sets.getSetupVersion();
  useEffect(() => {
    let live = true;
    const h = setTimeout(() => {
      const plan = planCard();
      buildCardPrint(plan)
        .then(
          (p) =>
            live &&
            setEstimate(estimateCard(p.model, plan, Sets.activePrinter())),
        )
        .catch(() => live && setEstimate(null));
    }, BUILD_AFTER_PAINT_MS);
    return () => {
      live = false;
      clearTimeout(h);
    };
  }, [version]);
  return estimate;
}

/**
 * The first-time guide on the landing page: printer, filaments, calibration. It sits beside the drop zone and never
 * stands in the way of opening a model.
 */
export function SetupGuide({
  printerName,
  setName,
  filaments,
  onChange,
  onCalibrate,
  onUseEstimates,
  onLoadSetup,
}: {
  printerName: string;
  setName: string;
  /** the filaments of the set in one line, grouped by brand */
  filaments: string;
  /** opens the printer and filament panel */
  onChange: () => void;
  onCalibrate: () => void;
  /** leave the guide and carry on with estimated colours */
  onUseEstimates: () => void;
  onLoadSetup: () => void;
}) {
  const estimate = useCardEstimate();
  const [filamentsOk, setFilamentsOk] = useState(false);
  return (
    <section className="guide" aria-labelledby="guide-title">
      <h3 id="guide-title">First time here? Three quick steps</h3>
      <ol>
        <li>
          <div className="gtext">
            <strong>1. Your printer</strong>
            <span>{printerName}</span>
          </div>
          <button type="button" className="ui-btn" onClick={onChange}>
            Change…
          </button>
        </li>
        <li>
          <div className="gtext">
            <strong>2. Your filaments</strong>
            <span>{setName}</span>
            <span data-testid="guide-filaments">{filaments}</span>
            <span>Is this what you have?</span>
          </div>
          <div className="gbtns">
            <button
              type="button"
              className="ui-btn"
              aria-pressed={filamentsOk}
              onClick={() => setFilamentsOk(true)}
            >
              {filamentsOk && <Icon name="check" />}
              Yes
            </button>
            <button type="button" className="ui-btn" onClick={onChange}>
              Change…
            </button>
          </div>
        </li>
        <li>
          <div className="gtext">
            <strong>3. Calibrate</strong>
            <span>
              Print a small card and photograph it, so the colours match your
              printer and filaments.{' '}
              <span data-testid="guide-card-cost">
                {estimate
                  ? `It takes ${timeRangeText(estimate.seconds)} and uses ${gramsRangeText(estimate.grams)} of filament.`
                  : 'Working out the print time…'}
              </span>
            </span>
          </div>
          <div className="gbtns">
            <button
              type="button"
              className="ui-btn primary"
              onClick={onCalibrate}
            >
              Calibrate
            </button>
            <button type="button" className="ui-btn" onClick={onUseEstimates}>
              Use estimates for now
            </button>
          </div>
        </li>
      </ol>
      <p className="gload">
        Saved your setup before?{' '}
        <button type="button" className="linkbtn" onClick={onLoadSetup}>
          Load my setup…
        </button>
      </p>
    </section>
  );
}
