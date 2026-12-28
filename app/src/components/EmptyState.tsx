import { useState, type DragEvent, type ReactNode } from 'react';
import { useMediaQuery } from '../hooks/useMediaQuery';
import type { ExampleModel } from '../lib/examples';
import { droppedFiles, type Given } from '../lib/files/intake';
import { ExampleTiles } from './ExamplePicker';
import { Button, Icon } from '../ui';
import { LinkButton } from '../ui/Button';

/** Empty state: the drop zone with the examples, then what is loaded. */
export function EmptyState({
  status,
  onCancel,
  setup,
  onOpen,
  onGuide,
  onExample,
  onFiles,
}: {
  /** "Processing…" / "Loading…" while a file is read; null otherwise */
  status: string | null;
  /** present while the file being read can be given up */
  onCancel?: () => void;
  setup: ReactNode;
  onOpen: () => void;
  /** Help > Getting started */
  onGuide: () => void;
  onExample: (example: ExampleModel) => void;
  onFiles: (files: Given) => void;
}) {
  const [drag, setDrag] = useState(false);
  // a touch screen has nothing to drag a file from
  const touch = useMediaQuery('(pointer: coarse)');
  const drop = (e: DragEvent) => {
    e.preventDefault();
    setDrag(false);
    const fs = droppedFiles(e.dataTransfer);
    if (!Array.isArray(fs) || fs.length) onFiles(fs);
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
        <h2>{status ?? (touch ? 'Open a model' : 'Drop a model to start')}</h2>
        {onCancel && <Button onClick={onCancel}>Cancel</Button>}
        <p>3MF · GLB · glTF · OBJ · PLY · FBX · ZIP</p>
        <div className="btns">
          <Button variant="main" icon="folder-open" onClick={onOpen}>
            Open model…
          </Button>
        </div>
        <ExampleTiles onPick={onExample} />
        <LinkButton onClick={onGuide}>New here? Getting started</LinkButton>
      </div>
      {setup}
    </div>
  );
}
