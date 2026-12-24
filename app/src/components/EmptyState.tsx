import { useState, type DragEvent, type ReactNode } from 'react';
import { Button, Icon } from '../ui';

/** Empty state: the drop zone with the example, then what is loaded. */
export function EmptyState({
  status,
  setup,
  onOpen,
  onExample,
  onFiles,
}: {
  /** "Processing…" / "Loading…" while a file is read; null otherwise */
  status: string | null;
  setup: ReactNode;
  onOpen: () => void;
  onExample: () => void;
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
        <p>3MF · GLB · glTF · OBJ · PLY · FBX</p>
        <div className="btns">
          <Button variant="main" icon="folder-open" onClick={onOpen}>
            Open model…
          </Button>
          <Button icon="box" onClick={onExample}>
            Try the lighthouse
          </Button>
        </div>
      </div>
      {setup}
    </div>
  );
}
