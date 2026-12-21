import { useState } from 'react';
import { Icon } from './Icon';

/**
 * Print orientation, floating under the view toggle: lay a clicked face on the bed, tip by quarter turns about the
 * two bed axes, turn about the vertical one, reset. What the preview shows is what the export carries.
 */
export function OrientBar({
  laying,
  rotated,
  onLay,
  onTip,
  onTurn,
  onReset,
}: {
  laying: boolean;
  rotated: boolean;
  onLay: () => void;
  onTip: (axis: 'x' | 'y', deg: number) => void;
  onTurn: (deg: number) => void;
  onReset: () => void;
}) {
  const [step, setStep] = useState('15');
  const deg = Math.min(180, Math.max(0, Number(step) || 0));
  const tip = (axis: 'x' | 'y', deg: number, label: string) => (
    <button
      type="button"
      className="ui-btn ghost"
      aria-label={`Tip ${label} 90°`}
      data-tip={`Tip the model ${deg > 0 ? '+' : '-'}90° about the ${axis.toUpperCase()} axis. This changes which faces are walls and which are tops.`}
      onClick={() => onTip(axis, deg)}
    >
      {axis.toUpperCase()}
      {deg > 0 ? '+' : '−'}
    </button>
  );
  return (
    <div
      className="ui-float orient"
      role="group"
      aria-label="Print orientation"
    >
      <button
        type="button"
        className="ui-btn"
        aria-pressed={laying}
        data-tip="Click a face of the model to lay it flat on the bed. The colours are planned for the orientation you print in."
        data-tip-pos="start"
        onClick={onLay}
      >
        <Icon name="arrow-down-to-line" />
        Lay on face
      </button>
      <span className="sep" aria-hidden="true" />
      {tip('x', 90, 'about X +')}
      {tip('x', -90, 'about X −')}
      {tip('y', 90, 'about Y +')}
      {tip('y', -90, 'about Y −')}
      <span className="sep" aria-hidden="true" />
      <button
        type="button"
        className="ui-btn ui-ibtn ghost"
        aria-label="Turn left"
        data-tip="Turn about the vertical axis (counter-clockwise from above). Turning on the bed does not change any colour."
        onClick={() => onTurn(deg)}
      >
        <Icon name="rotate-ccw" />
      </button>
      <input
        className="orient-deg"
        type="number"
        min={0}
        max={180}
        step={5}
        aria-label="Turn by degrees"
        value={step}
        onChange={(e) => setStep(e.target.value)}
      />
      <button
        type="button"
        className="ui-btn ui-ibtn ghost"
        aria-label="Turn right"
        data-tip="Turn about the vertical axis (clockwise from above). Turning on the bed does not change any colour."
        onClick={() => onTurn(-deg)}
      >
        <Icon name="rotate-cw" />
      </button>
      <span className="sep" aria-hidden="true" />
      <button
        type="button"
        className="ui-btn ghost"
        aria-label="Reset orientation"
        data-tip="Back to the orientation of the file"
        disabled={!rotated}
        onClick={onReset}
      >
        Reset
      </button>
    </div>
  );
}
