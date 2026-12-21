import { Icon } from './Icon';
import { RefineStatus } from './RefineStatus';
import { BUILD_ID } from '../lib/buildId';
import { PREDICTION_CONFIG_SHA } from '../lib/predictionConfigId';
import type { ReactNode } from 'react';

/** Status bar: the trust chip, an optional note, layer height and walls, credits. */
export function StatusBar({
  trust,
  note,
  noteTip,
  layerHeight,
  walls,
  credits,
}: {
  trust: ReactNode;
  /** optional short chip text (debug info); the full sentence is its tooltip */
  note?: ReactNode;
  noteTip?: string;
  layerHeight?: number;
  walls?: number;
  credits: ReactNode;
}) {
  return (
    <footer className="ui-status" aria-label="Status">
      {trust}
      {note !== undefined && (
        <span
          className="statnote"
          tabIndex={0}
          role="note"
          aria-label={noteTip}
          data-tip={noteTip}
          data-tip-pos="up"
        >
          <Icon name="info" size={14} />
          {note}
        </span>
      )}
      <RefineStatus />
      <span className="grow" />
      {layerHeight !== undefined && walls !== undefined && (
        <span className="facts" data-testid="print-facts">
          <Icon name="box" size={14} />
          {layerHeight.toFixed(2)} mm · {walls} walls
        </span>
      )}
      <span
        className="facts"
        data-testid="build-id"
        data-prediction-config={PREDICTION_CONFIG_SHA}
        title="Build id: short commit and date of this build"
      >
        Build {BUILD_ID}
      </span>
      {credits}
    </footer>
  );
}
