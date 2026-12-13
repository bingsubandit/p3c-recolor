import { Icon } from './Icon';

/** Toolbar under the menu bar: document and view tools at the left; printer, Calibrate and Export at the right. */
export function Toolbar({
  hasModel,
  seeThrough,
  onSeeThrough,
  printerLabel,
  onOpen,
  onPrinter,
  onCalibrate,
  onExport,
  exportDisabled,
  exportTip,
}: {
  hasModel: boolean;
  seeThrough: boolean;
  onSeeThrough: (on: boolean) => void;
  printerLabel: string;
  onOpen: () => void;
  onPrinter: () => void;
  onCalibrate: () => void;
  onExport: () => void;
  exportDisabled: boolean;
  exportTip: string;
}) {
  return (
    <div className="ui-toolbar" role="group" aria-label="Toolbar">
      <button
        type="button"
        className="ui-btn ui-ibtn ghost"
        aria-label="Open model"
        data-tip="Open model…"
        data-tip-pos="start"
        onClick={onOpen}
      >
        <Icon name="folder-open" />
      </button>
      <span className="sep" aria-hidden="true" />
      <button
        type="button"
        className="ui-btn ui-ibtn ghost"
        aria-label="Show transparency"
        aria-pressed={seeThrough}
        data-tip="Show see-through parts"
        disabled={!hasModel}
        onClick={() => onSeeThrough(!seeThrough)}
      >
        <Icon name="droplets" />
      </button>
      <span className="grow" />
      <div className="right">
        <button
          type="button"
          className="ui-btn ui-printer-btn"
          aria-label={`Printer: ${printerLabel}`}
          data-tip="Printer and filaments"
          onClick={onPrinter}
        >
          <Icon name="printer" />
          <span className="lbl">{printerLabel}</span>
          <Icon name="chevron-down" size={14} />
        </button>
        <button
          type="button"
          className="ui-btn calibrate-btn"
          aria-label="Calibrate"
          onClick={onCalibrate}
        >
          <Icon name="aperture" />
          <span className="lbl">Calibrate</span>
        </button>
        <button
          type="button"
          className="ui-btn primary"
          data-tip={exportTip}
          data-tip-pos="end"
          disabled={exportDisabled}
          onClick={onExport}
        >
          <Icon name="download" />
          Export 3MF
        </button>
      </div>
    </div>
  );
}
