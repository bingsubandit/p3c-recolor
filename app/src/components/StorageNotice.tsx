import { useSyncExternalStore } from 'react';
import { storageFailed, subscribeStorageFailure } from '../lib/state/storage';

/** Shown once the browser refused to store something: the session works, but nothing is kept after the tab closes. */
export function StorageNotice() {
  const failed = useSyncExternalStore(subscribeStorageFailure, storageFailed);
  if (!failed) return null;
  return (
    <div
      className="error stageerr"
      role="status"
      data-testid="storage-notice"
      style={{ top: 'auto', bottom: 'var(--s-2)' }}
    >
      Your browser is not letting this page save anything (storage is blocked or
      full). Everything still works, but your calibration, filament sets and
      model will be lost when you close or reload this tab. Use File &gt; Save
      my setup to keep your printers, filament sets and calibrations.
    </div>
  );
}
