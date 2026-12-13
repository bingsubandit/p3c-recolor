import { Icon } from './Icon';
import type { ReactNode } from 'react';

/** Status bar: calibration trust chip, set summary, layer height and walls, credits. */
export function StatusBar({
  trust,
  cal,
  summary,
  layerHeight,
  walls,
  credits,
}: {
  trust: ReactNode;
  /** "N of M filaments calibrated" with its dots */
  cal?: ReactNode;
  summary: ReactNode;
  layerHeight?: number;
  walls?: number;
  credits: ReactNode;
}) {
  return (
    <footer className="ui-status" aria-label="Status">
      {trust}
      {cal}
      <span className="grow note-line">{summary}</span>
      {layerHeight !== undefined && walls !== undefined && (
        <span className="facts" data-testid="print-facts">
          <Icon name="box" size={14} />
          {layerHeight.toFixed(2)} mm · {walls} walls
        </span>
      )}
      {credits}
    </footer>
  );
}
