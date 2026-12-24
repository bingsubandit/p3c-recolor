import { joinNames } from '../lib/joinNames';
import * as Sets from '../lib/sets';
import { Button, Dialog } from '../ui';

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
          <Button className="footstart" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={onSave}>Save file first</Button>
          <Button
            variant="danger"
            onClick={() => {
              onClose();
              Sets.resetActiveCalibration().then(onForgot, (e: Error) =>
                onError(e.message),
              );
            }}
          >
            Forget
          </Button>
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
