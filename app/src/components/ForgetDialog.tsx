import { joinNames } from '../lib/joinNames';
import * as Sets from '../lib/sets';
import { Dialog } from './Dialog';

/** Before the calibration of the loaded spools is forgotten: what goes, and the file that keeps it. */
export function ForgetDialog({
  onClose,
  onSave,
  onForgot,
  onError,
}: {
  onClose: () => void;
  onSave: () => void;
  onForgot: () => void;
  onError: (text: string) => void;
}) {
  const shared = Sets.setsSharingCalibration();
  return (
    <Dialog
      title="Forget calibration?"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="ui-btn" onClick={onClose}>
            Cancel
          </button>
          <span className="spacer" />
          <button type="button" className="ui-btn" onClick={onSave}>
            Save file first
          </button>
          <button
            type="button"
            className="ui-btn danger"
            onClick={() => {
              onClose();
              Sets.resetActiveCalibration().then(onForgot, (e: Error) =>
                onError(e.message),
              );
            }}
          >
            Forget
          </button>
        </>
      }
    >
      <p>
        The spools of{' '}
        {Sets.activeSet().builtin ? 'the starter set' : Sets.activeSet().name}{' '}
        go back to estimates. It cannot be undone here; a saved file keeps it.
      </p>
      {shared.length > 0 && (
        <p data-testid="forget-shared">Also used in {joinNames(shared)}.</p>
      )}
    </Dialog>
  );
}
