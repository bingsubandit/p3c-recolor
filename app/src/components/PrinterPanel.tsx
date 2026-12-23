import { useEffect, useRef } from 'react';
import type { FilamentCal } from '../lib/filamentStatus';
import type { SetupAction, SetupStatus } from '../lib/setupStatus';
import { BLACK_MIX_MESSAGE, type SetNote } from '../lib/setNotes';
import { routeNote, type Trust } from '../lib/trust';
import { Icon } from './Icon';
import { PrinterSetup } from './PrinterSetup';
import { StatusSymbol } from './StatusSymbol';

/**
 * Setup: what is loaded and how far it can be trusted, the printer, the filament set with the calibration state of
 * each filament, and the setup file. A panel under the top bar (full screen on a phone); Escape or the close button
 * dismisses it.
 */
export function PrinterPanel({
  cal,
  status,
  trust,
  notes = [],
  blackMix = false,
  onClose,
  onCalibrate,
  onAction,
  onSave,
  onLoad,
}: {
  cal: FilamentCal[];
  status: SetupStatus;
  trust: Trust;
  notes?: SetNote[];
  /** a recipe in the palette mixes black with a colour */
  blackMix?: boolean;
  onClose: () => void;
  onCalibrate: () => void;
  /** the state's action other than calibrating */
  onAction: (kind: Exclude<SetupAction['kind'], 'calibrate'>) => void;
  onSave: () => void;
  onLoad: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) onClose();
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [onClose]);
  const elsewhere = cal.filter((c) => c.state === 'elsewhere');
  const action = status.action;
  return (
    <div
      ref={ref}
      className="printerpanel"
      role="dialog"
      aria-label="Setup"
      tabIndex={-1}
    >
      <header>
        <h2>Setup</h2>
        <button
          type="button"
          className="ui-btn ui-ibtn ghost"
          aria-label="Close setup"
          onClick={onClose}
        >
          <Icon name="x" size={20} />
        </button>
      </header>
      <div className="ppbody">
        <div className="setupstate">
          <span className={`state ${status.tone}`}>
            <StatusSymbol kind={status.symbol} size={20} />
            {status.words}
          </span>
          {action && action.kind !== 'calibrate' && (
            <button
              type="button"
              className="ui-btn primary"
              onClick={() => onAction(action.kind as 'stop')}
            >
              {action.label}
            </button>
          )}
          <button
            type="button"
            className={`ui-btn${action && action.kind !== 'calibrate' ? '' : ' primary'}`}
            data-testid="setup-calibrate"
            onClick={onCalibrate}
          >
            {action?.kind === 'calibrate' ? action.label : 'Calibrate'}
          </button>
        </div>
        {notes
          .filter((n) => n.id !== 'printer')
          .map((n) => (
            <p key={n.id} className="ppnote" data-testid={`trust-note-${n.id}`}>
              <StatusSymbol kind="warn" tone={n.bad ? 'bad' : 'warn'} />
              <span>{n.text}</span>
            </p>
          ))}
        {blackMix && (
          <p className="ppnote" data-testid="trust-note-black-mix">
            <StatusSymbol kind="warn" tone="warn" />
            <span>{BLACK_MIX_MESSAGE}</span>
          </p>
        )}
        {elsewhere.length > 0 && (
          <p className="ppnote">
            <StatusSymbol kind="elsewhere" tone="warn" />
            <span>
              {elsewhere.map((c) => c.name).join(', ')}{' '}
              {elsewhere.length > 1 ? 'were' : 'was'} calibrated on another
              printer.{' '}
              {elsewhere.length > 1 ? 'They still work' : 'It still works'};
              calibration on this printer is more accurate.
            </span>
          </p>
        )}
        <details className="about">
          <summary>About this status</summary>
          <p data-testid="trust-detail">
            <b>{trust.label}.</b> {trust.detail}
          </p>
          <p data-testid="trust-routes">
            {routeNote(trust.kind, trust.detail).join(' ')}
          </p>
        </details>
        <PrinterSetup onCalibrate={onCalibrate} />
      </div>
      <footer className="filerow">
        <span>Setup file</span>
        <button type="button" className="ui-btn" onClick={onSave}>
          <Icon name="file-down" />
          Save
        </button>
        <button type="button" className="ui-btn" onClick={onLoad}>
          <Icon name="upload" />
          Load
        </button>
      </footer>
    </div>
  );
}
