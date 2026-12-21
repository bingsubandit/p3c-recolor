import { useState, type DragEvent } from 'react';
import { Icon } from './Icon';

/** Empty state: drop zone, optional calibration card, one line naming the filament set. */
export function EmptyState({
  status,
  setName,
  calibration,
  onChangeSet,
  onOpen,
  onExample,
  onCalibrate,
  onFiles,
}: {
  /** "Processing…" / "Loading…" while a file is read; null otherwise */
  status: string | null;
  setName: string;
  /** "estimated colours", "calibrated" or "N of M calibrated" */
  calibration: string;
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
      <div className="calcard">
        <span className="ico">
          <Icon name="aperture" size={20} />
        </span>
        <div>
          <strong>Calibrate for accurate colours</strong>
          New printer or filaments? Print a small card and photograph it.
          Optional, you can do it later.
        </div>
        <button type="button" className="ui-btn" onClick={onCalibrate}>
          Calibrate
        </button>
      </div>
      <p className="setline" data-testid="set-line">
        Filaments: {setName} · {calibration} ·{' '}
        <button type="button" className="linkbtn" onClick={onChangeSet}>
          Change…
        </button>
      </p>
    </div>
  );
}
