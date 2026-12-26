import { useState, type DragEvent } from 'react';
import { Icon, type IconName } from '../components/Icon';

export interface DropTarget {
  id: string;
  label: string;
  icon: IconName;
  onFiles: (files: File[]) => void;
}

/** Areas side by side over a region while files are dragged: the one dropped on decides what happens. */
export function DropTargets({
  targets,
  onDone,
}: {
  targets: readonly DropTarget[];
  /** files were dropped here */
  onDone: () => void;
}) {
  const [over, setOver] = useState<string | null>(null);
  return (
    <div className="ui-droptargets">
      {targets.map((t) => (
        <div
          key={t.id}
          className={`ui-droptarget${over === t.id ? ' over' : ''}`}
          data-target={t.id}
          onDragOver={(e: DragEvent) => {
            e.preventDefault();
            setOver(t.id);
          }}
          onDragLeave={() => setOver((o) => (o === t.id ? null : o))}
          onDrop={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setOver(null);
            onDone();
            const files = [...e.dataTransfer.files];
            if (files.length) t.onFiles(files);
          }}
        >
          <span className="ui-droptarget-ic">
            <Icon name={t.icon} size={28} />
          </span>
          <b>{t.label}</b>
        </div>
      ))}
    </div>
  );
}
