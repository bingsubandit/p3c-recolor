import { LinkButton } from '../ui/Button';
import { useSyncExternalStore } from 'react';
import {
  setCalibrationsSetAside,
  storageNotice,
  subscribeStorageFailure,
} from '../lib/state/storage';
import { Message } from '../ui/Message';

const TEXT = {
  all: [
    'Not saving: closing loses your work',
    'Storage blocked or full. Calibration, filament sets and model are lost on close or reload. A setup file keeps printers, sets and calibrations.',
  ],
  'builtin-table': [
    'Calibration not fully saved: a reload may drop it',
    'Works now, but this browser could not save its colours: a reload may drop it. Save a setup file.',
  ],
  'set-table': [
    'Calibration not fully saved',
    'Works now, but this browser could not save its colours: a reload redoes them from your saved measurements. A setup file keeps a copy.',
  ],
  readings: [
    'Photo measurements not saved',
    'Calibration saved, photo measurements not. Save a setup file before closing or reloading.',
  ],
};

/** Shown once the browser refused to store something: the session works, and the text says what a reload loses. */
export function StorageNotice({ onSave }: { onSave: () => void }) {
  const what = useSyncExternalStore(subscribeStorageFailure, storageNotice);
  if (!what) return null;
  if (what === 'set-aside')
    return (
      <Message
        kind="warn"
        testId="storage-notice"
        onClose={() => setCalibrationsSetAside(false)}
      >
        Some saved calibrations could not be read.
      </Message>
    );
  const [line, detail] = TEXT[what];
  return (
    <Message
      kind="warn"
      testId="storage-notice"
      detail={detail}
      actions={<LinkButton onClick={onSave}>Save file</LinkButton>}
    >
      {line}
    </Message>
  );
}
