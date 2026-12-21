import { Icon } from './Icon';

/** Toolbar under the menu bar: document and view tools at the left; printer, Calibrate and Export at the right. */
export function Toolbar({
  hasModel,
  seeThrough,
  onSeeThrough,
  onSummary,
  canUndo = false,
  canRedo = false,
  undoLabel = null,
  redoLabel = null,
  onUndo,
  onRedo,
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
  /** opens the print summary drawer (under 1024 px the inspector is a drawer and has no other way in) */
  onSummary?: () => void;
  canUndo?: boolean;
  canRedo?: boolean;
  undoLabel?: string | null;
  redoLabel?: string | null;
  onUndo?: () => void;
  onRedo?: () => void;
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
      <button
        type="button"
        className="ui-btn ui-ibtn ghost"
        aria-label="Undo"
        data-tip={`Undo${undoLabel ? ` ${undoLabel}` : ''} (Ctrl+Z)`}
        disabled={!canUndo}
        onClick={onUndo}
      >
        <Icon name="undo-2" />
      </button>
      <button
        type="button"
        className="ui-btn ui-ibtn ghost"
        aria-label="Redo"
        data-tip={`Redo${redoLabel ? ` ${redoLabel}` : ''} (Shift+Ctrl+Z)`}
        disabled={!canRedo}
        onClick={onRedo}
      >
        <Icon name="redo-2" />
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
      {onSummary && (
        <button
          type="button"
          className="ui-btn ui-ibtn ghost narrow-only"
          aria-label="Print summary"
          data-tip="Print summary"
          disabled={!hasModel}
          onClick={onSummary}
        >
          <Icon name="panel-right-open" />
        </button>
      )}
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
