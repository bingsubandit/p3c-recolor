import { useRef, useState } from 'react';
import { Icon, type IconName } from '../components/Icon';
import { FilePicker } from './Pickers';

/**
 * The place a file goes: a large dashed area that opens the file chooser and takes a dropped file. `label` names
 * it and the file input; `hint` is the one line under it.
 */
export function DropZone({
  label,
  hint,
  icon = 'upload',
  accept,
  onFile,
}: {
  label: string;
  hint?: string;
  icon?: IconName;
  accept: string;
  onFile: (file: File | undefined) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  return (
    <>
      <button
        type="button"
        className={`ui-drop${over ? ' over' : ''}`}
        onClick={() => input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          // the page behind takes a dropped model: this file is for this area only
          e.preventDefault();
          e.stopPropagation();
          setOver(false);
          onFile(e.dataTransfer.files[0]);
        }}
      >
        <Icon name={icon} size={20} />
        <strong>{label}</strong>
        {hint && <span>{hint}</span>}
      </button>
      <FilePicker
        ref={input}
        accept={accept}
        aria-label={label}
        onChange={(e) => {
          onFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
    </>
  );
}
