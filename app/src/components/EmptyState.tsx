import { useState, type DragEvent } from 'react';
import { CAL_LABEL, type FilamentCal } from '../lib/filamentStatus';
import { CalIcon } from './FilamentStatus';
import { Icon } from './Icon';

export interface EmptyChip {
  slot: number;
  name: string;
  hex: string;
  /** calibration state of the filament */
  cal?: FilamentCal;
}

/** Empty state: drop zone, optional calibration card, the filament set as chips. */
export function EmptyState({
  status,
  chips,
  onOpen,
  onExample,
  onCalibrate,
  onFiles,
}: {
  /** "Processing…" / "Loading…" while a file is read; null otherwise */
  status: string | null;
  chips: EmptyChip[];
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
      <ul
        className="chips"
        aria-label="Filament set"
        style={{ padding: 0, margin: 0, listStyle: 'none' }}
      >
        {chips.map((c) => (
          <li
            key={c.slot}
            className="ui-chip"
            data-state={c.cal?.state}
            aria-label={
              c.cal
                ? `${c.name}: ${CAL_LABEL[c.cal.state].toLowerCase()}`
                : undefined
            }
          >
            <b>{c.slot}</b>
            <span className="dot" style={{ background: c.hex }} />
            {c.name}
            {c.cal && <CalIcon state={c.cal.state} />}
          </li>
        ))}
      </ul>
    </div>
  );
}
