import { useEffect, useRef } from 'react';
import type { FilamentCal } from '../lib/filamentStatus';
import { FilamentStatusList } from './FilamentStatus';
import { Icon } from './Icon';
import type { MixFilament } from './PalettePanel';
import { PrinterSetup } from './PrinterSetup';

/**
 * Printer and filaments: the printer, the filament set with the calibration state of each filament, and the
 * set editor. A panel under the toolbar (full screen on a phone); Escape or the close button dismisses it.
 */
export function PrinterPanel({
  cal,
  filaments,
  onClose,
  onCalibrate,
}: {
  cal: FilamentCal[];
  filaments: MixFilament[];
  onClose: () => void;
  onCalibrate: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [onClose]);
  const elsewhere = cal.filter((c) => c.state === 'elsewhere');
  return (
    <div
      ref={ref}
      className="printerpanel"
      role="dialog"
      aria-label="Printer and filaments"
      tabIndex={-1}
    >
      <header>
        <Icon name="printer" size={20} />
        <h2>Printer and filaments</h2>
        <button
          type="button"
          className="iconbtn"
          aria-label="Hide printer and filaments"
          onClick={onClose}
        >
          <Icon name="x" />
        </button>
      </header>
      <div className="ppbody">
        <PrinterSetup />
        <FilamentStatusList cal={cal} filaments={filaments} />
        {elsewhere.length > 0 && (
          <p className="ppnote">
            <Icon name="repeat" size={16} />
            <span>
              {elsewhere.map((c) => c.name).join(', ')}{' '}
              {elsewhere.length > 1 ? 'were' : 'was'} calibrated on another
              printer.{' '}
              {elsewhere.length > 1 ? 'They still work' : 'It still works'};
              calibration on this printer is more accurate.
            </span>
            <button type="button" className="ui-btn" onClick={onCalibrate}>
              Calibrate
            </button>
          </p>
        )}
        <p className="ppnote quiet">
          <Icon name="circle-help" size={16} />
          <span>
            Calibration is optional. Colours are predicted either way.
          </span>
          <button type="button" className="ui-btn" onClick={onCalibrate}>
            Calibrate…
          </button>
        </p>
      </div>
    </div>
  );
}
