// One to three photos of the same card (see lib/calibration/combine.ts): each has its own CardMarker.
import { useEffect, useMemo, useRef, useState } from 'react';
import { combineMeasurements, MAX_PHOTOS } from '../lib/calibration/combine';
import type { MeasuredNub } from '../lib/calibration/measure';
import type { QualityIssue } from '../lib/calibration/photoQuality';
import { CardMarker, type CardMarkerProps } from './CardMarker';

export interface CardPhotosProps extends CardMarkerProps {
  /** the combined cells (see lib/calibration/combine.ts) */
  onMeasured: (nubs: MeasuredNub[]) => void;
  /** per cell: spread in dE00 across the photos (cells with two or more) */
  onSpread?: (spread: Map<number, number>) => void;
}

/**
 * One to three photos of the same card, each marked and measured on its own (CardMarker); the cells are combined
 * after normalisation (mean of 2, per-channel median of 3).
 */
export function CardPhotos({
  plan,
  bases,
  onMeasured,
  onQuality,
  onSpread,
  canvasLabel = 'Photo of the card',
}: CardPhotosProps) {
  const [count, setCount] = useState(1);
  const [nubsBy, setNubsBy] = useState<MeasuredNub[][]>([]);
  const [issuesBy, setIssuesBy] = useState<QualityIssue[][]>([]);
  const combined = useMemo(() => combineMeasurements(nubsBy), [nubsBy]);
  const issues = useMemo(() => issuesBy.flat(), [issuesBy]);
  const refs = useRef({ onMeasured, onQuality, onSpread });
  refs.current = { onMeasured, onQuality, onSpread };
  useEffect(() => {
    refs.current.onMeasured(combined.nubs);
  }, [combined]);
  useEffect(() => {
    refs.current.onSpread?.(combined.spread);
  }, [combined]);
  useEffect(() => {
    refs.current.onQuality?.(issues);
  }, [issues]);
  const setAt =
    <T,>(set: (f: (a: T[]) => T[]) => void, k: number) =>
    (v: T) =>
      set((a) => {
        const b = a.slice();
        b[k] = v;
        return b;
      });
  return (
    <>
      {Array.from({ length: count }, (_, k) => (
        <div key={k} data-testid={`card-photo-${k + 1}`}>
          {count > 1 && <h5>Photo {k + 1} of the same card</h5>}
          <CardMarker
            plan={plan}
            bases={bases}
            onMeasured={setAt(setNubsBy, k)}
            onQuality={setAt(setIssuesBy, k)}
            canvasLabel={
              k === 0 ? canvasLabel : `Extra photo ${k + 1}, ${canvasLabel}`
            }
          />
        </div>
      ))}
      {count < MAX_PHOTOS && (
        <div className="actions wrap">
          <button
            className="ghost small"
            onClick={() => setCount((c) => c + 1)}
          >
            Add another photo of this card
          </button>
        </div>
      )}
    </>
  );
}
