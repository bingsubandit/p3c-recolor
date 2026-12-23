import { useSyncExternalStore } from 'react';
import { storageNotice, subscribeStorageFailure } from '../lib/state/storage';

const TEXT = {
  all: 'Your browser is not letting this page save anything (storage is blocked or full). Everything still works, but your calibration, filament sets and model will be lost when you close or reload this tab. Use File > Save my setup to keep your printers, filament sets and calibrations.',
  'builtin-table':
    'Your calibration works now, but this browser could not save its colour table. After a reload it may not be in use. To keep it, use File > Save my setup.',
  'set-table':
    'Your calibration works now, but this browser could not save its colour table. After a reload the table is worked out again from your saved measurements. To keep a copy, use File > Save my setup.',
  readings:
    'Your calibration is saved, but this browser could not save the photo measurements behind it. To keep them, use File > Save my setup before you close or reload this tab.',
};
/** Shown once the browser refused to store something: the session works, and the text says what a reload loses. */
export function StorageNotice() {
  const what = useSyncExternalStore(subscribeStorageFailure, storageNotice);
  if (!what) return null;
  return (
    <div
      className="error stageerr"
      role="status"
      data-testid="storage-notice"
      style={{ top: 'auto', bottom: 'var(--s-2)' }}
    >
      {TEXT[what]}
    </div>
  );
}
