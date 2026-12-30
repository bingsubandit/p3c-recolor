// One or more photos of the same card (see lib/calibration/combine.ts): each has its own CardMarker. Their
// thumbnails stand above the one shown; the others stay mounted (hidden) so nothing is lost.
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  combineMeasurements,
  disagreeNote,
  type DroppedReading,
} from '../lib/calibration/combine';
import { photoMisses, type PhotoMisses } from '../lib/calibration/misses';
import type { MeasuredNub } from '../lib/calibration/measure';
import { photoCountWarning } from '../lib/calibration/photoBudget';
import type { QualityIssue } from '../lib/calibration/photoQuality';
import { shotFacts, type ShotInput } from '../lib/calibration/photos';
import {
  CardMarker,
  PHOTO_TYPES,
  type CardMarkerProps,
  type MarkerInfo,
} from './CardMarker';
import { MissMap } from './MissMap';
import { FilePicker, Thumbs } from '../ui';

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
  /** filled with every photo as its marker holds it, by position */
  shots?: React.RefObject<(ShotInput | undefined)[]>;
  /** cells of the combined measurement, to draw as "what the app read" next to the list (dialog layout) */
  aside?: React.ReactNode;
  /** shown under the drop area while there is no photo yet */
  intro?: React.ReactNode;
  onHasPhoto?: (has: boolean) => void;
  /** what each photo that has a reading did not read */
  onMisses?: (misses: PhotoMisses[]) => void;
  /** the cells the calibration uses (default: the combined cells) */
  used?: ReadonlySet<number>;
  /** filled with "choose one more photo" (the earlier ones stay) */
  addRef?: React.RefObject<(() => void) | null>;
  /** a photo's card was not found (its corners are placed by hand) */
  onNotFound?: (notFound: boolean) => void;
  /** a photo's search or reading has not finished */
  onRunning?: (running: boolean) => void;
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
  shots,
  aside,
  intro,
  onHasPhoto,
  onNotFound,
  onRunning,
  onMisses,
  used,
  addRef,
  canvasLabel = 'Photo of the card',
}: CardPhotosProps) {
  const [count, setCount] = useState(1);
  const [shown, setShown] = useState(0);
  const [nubsBy, setNubsBy] = useState<MeasuredNub[][]>([]);
  const [issuesBy, setIssuesBy] = useState<QualityIssue[][]>([]);
  const [infoBy, setInfoBy] = useState<MarkerInfo[]>([]);
  const [shotBy, setShotBy] = useState<(ShotInput | undefined)[]>([]);
  const [fileBy, setFileBy] = useState<(File | undefined)[]>([]);
  const picker = useRef<HTMLInputElement>(null);
  if (addRef) addRef.current = () => picker.current?.click();
  /** one more photo: into the last place if that is still empty */
  const addFile = (file: File | undefined) => {
    if (!file) return;
    const last = count - 1;
    const at = (infoBy[last]?.state ?? 'empty') === 'empty' ? last : count;
    setFileBy((a) => {
      const b = a.slice();
      b[at] = file;
      return b;
    });
    setCount(at + 1);
    setShown(at);
  };
  const asked = useMemo(
    () => plan.nubs.filter((n) => n.kind === 'recipe').map((n) => n.index),
    [plan],
  );
  const combined = useMemo(
    () => combineMeasurements(nubsBy, asked),
    [nubsBy, asked],
  );
  const issues = useMemo(() => issuesBy.flat(), [issuesBy]);
  const misses = useMemo(
    () =>
      shotBy.flatMap((s, k) =>
        s
          ? [photoMisses(plan, shotFacts(s, k + 1, plan), combined.dropped)]
          : [],
      ),
    [shotBy, plan, combined],
  );
  const combinedCells = useMemo(
    () => new Set(combined.nubs.map((n) => n.index)),
    [combined],
  );
  const refs = useRef({ onMeasured, onQuality, onSpread, onPhotos, onMisses });
  refs.current = { onMeasured, onQuality, onSpread, onPhotos, onMisses };
  useEffect(() => {
    refs.current.onMisses?.(misses);
  }, [misses]);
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
  useEffect(() => {
    told.current?.(hasPhoto);
  }, [hasPhoto]);
  const notFound = infoBy.some((i) => i?.state === 'manual');
  const toldFound = useRef(onNotFound);
  toldFound.current = onNotFound;
  useEffect(() => {
    toldFound.current?.(notFound);
  }, [notFound]);
  const running = infoBy.some((i) => i?.running);
  const toldRunning = useRef(onRunning);
  toldRunning.current = onRunning;
  useEffect(() => {
    toldRunning.current?.(running);
  }, [running]);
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
    <div className="cal-photos">
      {!waiting && (
        <Thumbs
          name="Photos"
          selected={shown}
          onSelect={setShown}
          addLabel="Add another photo"
          onAdd={() => {
            setCount((c) => c + 1);
            setShown(count);
          }}
          items={Array.from({ length: count }, (_, k) => {
            const i = infoBy[k];
            const st = i?.state ?? 'empty';
            return {
              label: `Photo ${k + 1}`,
              note: STATE_TEXT[st],
              src: i?.thumb,
              done: st !== 'empty' && st !== 'finding' && !!i && i.cells > 0,
            };
          })}
        />
      )}
      {Array.from({ length: count }, (_, k) => (
        <div
          key={k}
          className="cal-photo-main"
          data-testid={`card-photo-${k + 1}`}
          hidden={k !== shown}
        >
          <CardMarker
            plan={plan}
            bases={bases}
            onMeasured={setAt(setNubsBy, k)}
            onQuality={setAt(setIssuesBy, k)}
            onInfo={setAt(setInfoBy, k)}
            onShot={(s) => {
              if (shots?.current) shots.current[k] = s ?? undefined;
              setAt(setShotBy, k)(s ?? undefined);
            }}
            file={fileBy[k]}
            canvasLabel={
              k === 0 ? canvasLabel : `Extra photo ${k + 1}, ${canvasLabel}`
            }
          />
        </div>
      ))}
      {waiting && intro}
      {photoCountWarning(count) && (
        <p className="note" role="status" data-testid="photo-count-warning">
          {photoCountWarning(count)}
        </p>
      )}
      {disagreeNote(combined.disagree).map((t) => (
        <p key={t} className="note" role="status">
          {t}
        </p>
      ))}
      <MissMap plan={plan} photos={misses} used={used ?? combinedCells} />
      {addRef && (
        <FilePicker
          ref={picker}
          accept={PHOTO_TYPES}
          aria-label="Take another photo"
          onChange={(e) => {
            addFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
      )}
      <div hidden={waiting}>{aside}</div>
    </div>
  );
}
