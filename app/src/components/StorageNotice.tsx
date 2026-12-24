import { useSyncExternalStore } from 'react';
import { storageNotice, subscribeStorageFailure } from '../lib/state/storage';
import { Message } from '../ui/Message';

const TEXT = {
  all: [
    'This browser cannot save: closing loses your work',
    'Storage is blocked or full. Everything still works, but your calibration, filament sets and model are lost when you close or reload this tab. The setup file keeps your printers, filament sets and calibrations.',
  ],
  'builtin-table': [
    'Calibration not fully saved: a reload may drop it',
    'Your calibration works now, but this browser could not save its colours. After a reload it may not be in use. The setup file keeps it.',
  ],
  'set-table': [
    'Calibration not fully saved',
    'Your calibration works now, but this browser could not save its colours. After a reload they are worked out again from your saved measurements. The setup file keeps a copy.',
  ],
  readings: [
    'Calibration photo measurements not saved',
    'Your calibration is saved, but this browser could not save the photo measurements behind it. Save the setup file before you close or reload this tab to keep them.',
  ],
};

/** Shown once the browser refused to store something: the session works, and the text says what a reload loses. */
export function StorageNotice({ onSave }: { onSave: () => void }) {
  const what = useSyncExternalStore(subscribeStorageFailure, storageNotice);
  if (!what) return null;
  const [line, detail] = TEXT[what];
  return (
    <Message
      kind="warn"
      testId="storage-notice"
      detail={detail}
      actions={
        <button type="button" className="linkbtn" onClick={onSave}>
          Save file
        </button>
      }
    >
      {line}
    </Message>
  );
}
