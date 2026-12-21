import type { LightId } from '../lib/viewerLighting';
import { Icon } from './Icon';
import { LightMenu } from './LightPicker';

export type ViewKind = 'painted' | 'predicted';

/** Painted / Predicted print segmented control and Reset view, floating at the top left of the viewport. */
export function ViewToggle({
  mode,
  onMode,
  paintedLabel = 'Painted',
  onResetView,
  light,
  onLight,
}: {
  mode: ViewKind;
  onMode: (m: ViewKind) => void;
  paintedLabel?: string;
  onResetView: () => void;
  light?: LightId;
  onLight?: (id: LightId) => void;
}) {
  return (
    <div className="ui-float view-bar" role="group" aria-label="View">
      <div className="ui-seg">
        <button
          type="button"
          className="ui-btn"
          aria-pressed={mode === 'painted'}
          data-tip="The colours painted on the model"
          data-tip-pos="start"
          onClick={() => onMode('painted')}
        >
          <Icon name="palette" />
          {paintedLabel}
        </button>
        <button
          type="button"
          className="ui-btn"
          aria-pressed={mode === 'predicted'}
          data-tip="How the print will look with your filaments"
          onClick={() => onMode('predicted')}
        >
          <Icon name="sparkles" />
          Predicted print
        </button>
      </div>
      <span className="sep" aria-hidden="true" />
      <button
        type="button"
        className="ui-btn ui-ibtn ghost"
        aria-label="Reset view"
        data-tip="Reset view"
        onClick={onResetView}
      >
        <Icon name="maximize" />
      </button>
      {light && onLight && <LightMenu value={light} onChange={onLight} />}
    </div>
  );
}
