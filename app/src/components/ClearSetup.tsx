import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { findPrinterModel } from '../lib/printers/catalogue';
import * as Clear from '../lib/userState/clear';
import { shortDate } from '../lib/userState/fileStatus';
import { holdRefine } from '../lib/calibration/refine';
import { stopBakes } from '../lib/sets';
import { reloadStores } from '../lib/userState/runtime';
import {
  Button,
  Dialog,
  Icon,
  StatusSymbol,
  Swatch,
  type IconName,
} from '../ui';

const count = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

interface Prepared {
  inventory: Clear.Inventory;
  anything: boolean;
  ready: Clear.Readiness;
  /** date of an earlier copy that the next one replaces */
  earlier?: string;
}

async function prepare(): Promise<Prepared> {
  const earlier = (await Clear.backup())?.at;
  const snap = await Clear.snapshot();
  const anything = Clear.hasUserData(snap);
  return {
    inventory: Clear.inventory(snap),
    anything,
    ready: anything ? await Clear.readiness() : 'ok',
    ...(anything && earlier ? { earlier } : {}),
  };
}

function Row({ mark, text }: { mark: ReactNode; text: string }) {
  return (
    <li>
      <span className="mark-col">{mark}</span>
      {text}
    </li>
  );
}
const icon = (name: IconName) => <Icon name={name} size={20} />;

const WHY_NOT: Record<Exclude<Clear.Readiness, 'ok'>, string> = {
  'no-copy': 'This browser cannot keep a copy, so nothing can be cleared.',
  tabs: 'Close the other tabs of this app to clear.',
  unsupported:
    'This browser cannot clear safely: it cannot see your other tabs.',
};

/** Exactly what a clear removes and what stays, with the file as a way to keep it. */
function ClearDialog({
  modelName,
  onClose,
  onSave,
  onClear,
}: {
  modelName: string | null;
  onClose: () => void;
  onSave: () => Promise<boolean>;
  onClear: () => void;
}) {
  const [p, setP] = useState<Prepared | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    void prepare().then(
      (x) => live && setP(x),
      () =>
        live &&
        setP({
          inventory: Clear.inventory({ at: '', ls: {}, idb: {} }),
          anything: true,
          ready: 'no-copy',
        }),
    );
    return () => {
      live = false;
    };
  }, []);
  const v = p?.inventory;
  const model = v?.printerModel && findPrinterModel(v.printerModel);
  const rows: [boolean, ReactNode, string][] = v
    ? [
        [
          v.sets > 0,
          v.spools
            .slice(0, 5)
            .map((hex) => <Swatch key={hex} color={hex} size="sm" round />),
          count(v.sets, 'filament set'),
        ],
        [
          v.calibrations > 0,
          <StatusSymbol key="s" kind="done" tone="ok" size={20} />,
          count(v.calibrations, 'calibration'),
        ],
        [v.kept, icon('clock'), 'Older calibrations kept in this browser'],
        [
          v.corrections > 0,
          icon('palette'),
          count(v.corrections, 'colour correction'),
        ],
        [
          v.readings > 0,
          icon('image'),
          count(
            v.readings,
            'set of calibration readings',
            'sets of calibration readings',
          ),
        ],
        [
          v.addedPrinters > 0,
          icon('printer'),
          count(v.addedPrinters, 'added printer'),
        ],
        [
          !!model,
          icon('printer'),
          `Printer choice: ${model ? model.name.replace(/^Bambu Lab /, '') : ''}`,
        ],
        [v.cards > 0, icon('image'), count(v.cards, 'downloaded card')],
        [
          v.swatches > 0,
          icon('image'),
          count(v.swatches, 'downloaded swatch', 'downloaded swatches'),
        ],
      ]
    : [];
  const blocked = p && p.ready !== 'ok' ? WHY_NOT[p.ready] : null;
  const run = () => {
    setBusy(true);
    onClear();
  };
  const cannot = !p || busy || !p.anything;
  return (
    <Dialog
      title="Clear this setup?"
      testId="clear-setup"
      onClose={onClose}
      footer={
        <>
          <Button className="footstart" onClick={onClose}>
            Cancel
          </Button>
          {blocked ? (
            <Button
              variant="main"
              icon="file-down"
              onClick={() => void onSave()}
            >
              Save file
            </Button>
          ) : (
            <>
              <Button variant="danger" disabled={cannot} onClick={run}>
                Clear
              </Button>
              <Button
                variant="main"
                icon="file-down"
                disabled={cannot}
                onClick={() => {
                  setBusy(true);
                  void onSave().then((saved) =>
                    saved ? run() : setBusy(false),
                  );
                }}
              >
                Save file and clear
              </Button>
            </>
          )}
        </>
      }
    >
      {p && !p.anything && <p>There is nothing to clear.</p>}
      {blocked && <p role="alert">{blocked}</p>}
      {p?.anything && (
        <>
          <h3>Removed</h3>
          <ul className="gone" aria-label="Removed">
            {rows.map(
              ([show, mark, text]) =>
                show && <Row key={text} mark={mark} text={text} />,
            )}
          </ul>
          <h3>Stays</h3>
          <ul className="gone" aria-label="Stays">
            {modelName && (
              <Row
                mark={icon('box')}
                text={`${modelName}, its mixes worked out again`}
              />
            )}
            <Row
              mark={icon('layers')}
              text="A new CMYKW set"
            />
            <Row mark={icon('sun')} text="The viewer light" />
          </ul>
          {!blocked && (
            <p>
              You can restore it from Setup.
              {p.earlier &&
                ` This replaces the copy cleared on ${shortDate(p.earlier)}.`}
            </p>
          )}
        </>
      )}
    </Dialog>
  );
}

const TEXT: Record<Clear.ClearFailure, string> = {
  'no-copy': 'Nothing was changed: this browser cannot keep a copy',
  tabs: 'Nothing was changed: close the other tabs of this app first',
  changed: 'Nothing was changed: the setup changed meanwhile. Try again',
  failed: 'Nothing was changed',
  kept: 'The setup changed meanwhile. The earlier one is kept: restore it from Setup',
  unfinished: 'Not finished: reload the page to put the setup back',
};

/**
 * Clearing the setup and putting it back, with their questions. `onReloaded` runs once the app holds the new
 * records; `undo` is true when the clear just made was taken back.
 */
export function useClearSetup({
  modelName,
  onSave,
  onStart,
  onCleared,
  onRestored,
  onError,
}: {
  modelName: string | null;
  onSave: () => Promise<boolean>;
  /** before the records change */
  onStart: () => void;
  onCleared: () => void;
  onRestored: (undo: boolean) => void;
  onError: (text: string, detail?: string) => void;
}) {
  const [asking, setAsking] = useState<'clear' | 'restore' | null>(null);
  const failed = useCallback(
    async (e: Error) => {
      // the records may have been taken apart and put back: read them again
      await reloadStores();
      onError(
        TEXT[e instanceof Clear.ClearError ? e.reason : 'failed'],
        e.message,
      );
    },
    [onError],
  );
  const clear = async () => {
    const release = holdRefine();
    try {
      onStart();
      stopBakes();
      // the dialog stays until the app can take the clear back: while it is open Ctrl+Z is not the history's
      if (await Clear.clearSetup()) {
        await reloadStores();
        onCleared();
      }
      setAsking(null);
    } catch (e) {
      setAsking(null);
      await failed(e as Error);
    } finally {
      release();
    }
  };
  const putBack = async (undo: boolean) => {
    setAsking(null);
    const release = holdRefine();
    try {
      stopBakes();
      if (!(await Clear.restoreCleared())) return;
      await reloadStores();
      onRestored(undo);
    } catch (e) {
      await failed(e as Error);
    } finally {
      release();
    }
  };
  /** restore at once unless something made since would be replaced */
  const restore = async () => {
    try {
      if (Clear.hasUserData(await Clear.snapshot())) setAsking('restore');
      else await putBack(false);
    } catch (e) {
      await failed(e as Error);
    }
  };
  return {
    ask: () => setAsking('clear'),
    restore: () => void restore(),
    undo: () => void putBack(true),
    dialogs:
      asking === 'clear' ? (
        <ClearDialog
          modelName={modelName}
          onClose={() => setAsking(null)}
          onSave={onSave}
          onClear={() => void clear()}
        />
      ) : asking === 'restore' ? (
        <Dialog
          title="Restore the cleared setup?"
          onClose={() => setAsking(null)}
          footer={
            <>
              <Button className="footstart" onClick={() => setAsking(null)}>
                Cancel
              </Button>
              <Button variant="main" onClick={() => void putBack(false)}>
                Restore
              </Button>
            </>
          }
        >
          <p>
            It takes the place of what is here now. That is kept: Restore brings
            it back.
          </p>
        </Dialog>
      ) : null,
  };
}
