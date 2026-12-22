import { useState, type DragEvent, type ReactNode } from 'react';
import type { LandingStatus } from '../lib/landingStatus';
import { Icon } from './Icon';

/**
 * Empty state: the drop zone, then either the first-time guide or one status line (printer, filament set, how far
 * it is calibrated) with its actions.
 */
export function EmptyState({
  status,
  landing,
  guide,
  onChangeSet,
  onOpen,
  onExample,
  onCalibrate,
  onFiles,
}: {
  /** "Processing…" / "Loading…" while a file is read; null otherwise */
  status: string | null;
  /** the status line of a returning visitor */
  landing: LandingStatus;
  /** the first-time guide; it replaces the status line */
  guide?: ReactNode;
  onChangeSet: () => void;
  onOpen: () => void;
  onExample: () => void;
  onCalibrate: () => void;
  onFiles: (files: File[]) => void;
}) {
  const [drag, setDrag] = useState(false);
  const drop = (e: DragEvent) => {
    e.preventDefault();
    setDrag(false);
    const fs = [...e.dataTransfer.files];
    if (fs.length) onFiles(fs);
  };
  return (
    <div className="ui-empty">
      <div
        className={`zone drop ${drag ? 'drag' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={drop}
      >
        <span className="badge-ic">
          <Icon name="upload" size={28} />
        </span>
        <h2>{status ?? 'Drop a model to start'}</h2>
        <p>Painted 3MF, or a textured GLB, glTF, OBJ, PLY or FBX</p>
        <div className="btns">
          <button type="button" className="ui-btn primary" onClick={onOpen}>
            <Icon name="folder-open" />
            Open model…
          </button>
          <button type="button" className="ui-btn" onClick={onExample}>
            <Icon name="box" />
            Try the example
          </button>
        </div>
      </div>
      {guide}
      {!guide && (
        <p className="setline" data-testid="set-line" data-state={landing.kind}>
          <span>{landing.text}</span>{' '}
          <span className="setactions">
            {landing.canCalibrate && (
              <button type="button" className="linkbtn" onClick={onCalibrate}>
                Calibrate
              </button>
            )}{' '}
            <button type="button" className="linkbtn" onClick={onChangeSet}>
              Change…
            </button>
          </span>
        </p>
      )}
    </div>
  );
}
