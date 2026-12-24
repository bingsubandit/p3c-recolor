// One or more photos of the same card (see lib/calibration/combine.ts): each has its own CardMarker. A list of the
// photos (thumbnail, name, state) sits beside the one shown; the others stay mounted (hidden) so nothing is lost.
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  combineMeasurements,
  UNREADABLE_NOTE,
  type DroppedReading,
} from '../lib/calibration/combine';
import type { MeasuredNub } from '../lib/calibration/measure';
import { photoCountWarning } from '../lib/calibration/photoBudget';
import type { QualityIssue } from '../lib/calibration/photoQuality';
import {
  CardMarker,
  type CardMarkerProps,
  type MarkerInfo,
} from './CardMarker';
import { Button, Icon } from '../ui';

export interface CardPhotosProps extends CardMarkerProps {
  /** the combined cells (see lib/calibration/combine.ts) */
  onMeasured: (nubs: MeasuredNub[]) => void;
  /** per cell: spread in dE00 across the photos (cells with two or more) */
  onSpread?: (spread: Map<number, number>) => void;
  /** every photo's own measurement and the readings the combination set aside */
  onPhotos?: (
    photos: MeasuredNub[][],
    dropped: readonly DroppedReading[],
  ) => void;
  /** cells of the combined measurement, to draw as "what the app read" next to the list (dialog layout) */
  aside?: React.ReactNode;
  /** shown while there is no photo yet; the photo list then waits for the first one */
  intro?: React.ReactNode;
  onHasPhoto?: (has: boolean) => void;
}

const STATE_TEXT: Record<MarkerInfo['state'], string> = {
  empty: 'No photo yet',
  finding: 'Finding the card…',
  found: 'Outline found',
  manual: 'Corners by hand',
};

/**
 * One or more photos of the same card, each marked and measured on its own (CardMarker); the cells are combined
 * after normalisation (robust centre per channel in log light; readings hit by back light or glare are set aside cell by cell).
 */
export function CardPhotos({
  plan,
  bases,
  onMeasured,
  onQuality,
  onSpread,
  onPhotos,
  aside,
  intro,
  onHasPhoto,
  canvasLabel = 'Photo of the card',
}: CardPhotosProps) {
  const [count, setCount] = useState(1);
  const [shown, setShown] = useState(0);
  const [nubsBy, setNubsBy] = useState<MeasuredNub[][]>([]);
  const [issuesBy, setIssuesBy] = useState<QualityIssue[][]>([]);
  const [infoBy, setInfoBy] = useState<MarkerInfo[]>([]);
  const asked = useMemo(
    () => plan.nubs.filter((n) => n.kind === 'recipe').map((n) => n.index),
    [plan],
  );
  const combined = useMemo(
    () => combineMeasurements(nubsBy, asked),
    [nubsBy, asked],
  );
  const issues = useMemo(() => issuesBy.flat(), [issuesBy]);
  // the refused photo says so itself
  const refused = issuesBy[shown]?.some((i) => i.severity === 'block');
  const refs = useRef({ onMeasured, onQuality, onSpread, onPhotos });
  refs.current = { onMeasured, onQuality, onSpread, onPhotos };
  useEffect(() => {
    refs.current.onMeasured(combined.nubs);
  }, [combined]);
  useEffect(() => {
    refs.current.onPhotos?.(nubsBy, combined.dropped);
  }, [nubsBy, combined]);
  useEffect(() => {
    refs.current.onSpread?.(combined.spread);
  }, [combined]);
  useEffect(() => {
    refs.current.onQuality?.(issues);
  }, [issues]);
  const hasPhoto = infoBy.some((i) => i && i.state !== 'empty');
  const told = useRef(onHasPhoto);
  told.current = onHasPhoto;
  useEffect(() => told.current?.(hasPhoto), [hasPhoto]);
  const waiting = !!intro && !hasPhoto;
  const setAt =
    <T,>(set: (f: (a: T[]) => T[]) => void, k: number) =>
    (v: T) =>
      set((a) => {
        const b = a.slice();
        b[k] = v;
        return b;
      });
  return (
    <div className={`cal-photos${waiting ? ' waiting' : ''}`}>
      <div className="cal-photo-main">
        {waiting && intro}
        {Array.from({ length: count }, (_, k) => (
          <div key={k} data-testid={`card-photo-${k + 1}`} hidden={k !== shown}>
            {count > 1 && <h5>Photo {k + 1} of the same card</h5>}
            <CardMarker
              primary={waiting}
              plan={plan}
              bases={bases}
              onMeasured={setAt(setNubsBy, k)}
              onQuality={setAt(setIssuesBy, k)}
              onInfo={setAt(setInfoBy, k)}
              canvasLabel={
                k === 0 ? canvasLabel : `Extra photo ${k + 1}, ${canvasLabel}`
              }
            />
          </div>
        ))}
      </div>
      <div className="cal-photo-side" hidden={waiting}>
        <h4>Photos</h4>
        <ul className="cal-photo-list" aria-label="Photos">
          {Array.from({ length: count }, (_, k) => {
            const i = infoBy[k];
            const st = i?.state ?? 'empty';
            return (
              <li key={k}>
                <Button
                  row
                  selected={k === shown}
                  aria-current={k === shown ? 'true' : undefined}
                  onClick={() => setShown(k)}
                >
                  <span className="thumb">
                    {i?.thumb ? (
                      <img src={i.thumb} alt="" />
                    ) : (
                      <Icon name="image" />
                    )}
                  </span>
                  <span className="meta">
                    <b>Photo {k + 1}</b>
                    <small>
                      {k === shown && st !== 'empty'
                        ? 'Showing now'
                        : STATE_TEXT[st]}
                    </small>
                  </span>
                  {st !== 'empty' && st !== 'finding' && i && i.cells > 0 && (
                    <span className="ok" aria-label="patches read">
                      <Icon name="circle-check" />
                    </span>
                  )}
                </Button>
              </li>
            );
          })}
        </ul>
        <Button
          block
          icon="camera"
          onClick={() => {
            setCount((c) => c + 1);
            setShown(count);
          }}
        >
          Add another photo
        </Button>
        {photoCountWarning(count) && (
          <p className="note" role="status" data-testid="photo-count-warning">
            {photoCountWarning(count)}
          </p>
        )}
        {combined.notes.map((t) => (
          <p key={t} className="note" role="status">
            {t}
          </p>
        ))}
        {combined.unreadable.length > 0 && !refused && (
          <p className="note bad" role="status">
            {combined.unreadable.length} patch
            {combined.unreadable.length === 1 ? '' : 'es'} could not be read.{' '}
            {UNREADABLE_NOTE}
          </p>
        )}
        {aside}
      </div>
    </div>
  );
}
