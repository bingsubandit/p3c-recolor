import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { findPrinterModel } from '../lib/printers/catalogue';
import * as Clear from '../lib/userState/clear';
import { shortDate } from '../lib/userState/fileStatus';
import { reloadStores } from '../lib/userState/runtime';
import { Dialog } from './Dialog';
import { Icon, type IconName } from './Icon';
import { Spool } from './Spool';
import { StatusSymbol } from './StatusSymbol';

const count = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

interface Prepared {
  inventory: Clear.Inventory;
  anything: boolean;
  copy: boolean;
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
    copy: anything && (await Clear.canCopy()),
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
  onClear: (unsaved: boolean) => void;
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
          copy: false,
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
            .map((hex) => <Spool key={hex} hex={hex} ring="solid" size={20} />),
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
  const run = (unsaved: boolean) => {
    setBusy(true);
    onClear(unsaved);
  };
  return (
    <Dialog
      title="Clear this setup?"
      testId="clear-setup"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="ui-btn" onClick={onClose}>
            Cancel
          </button>
          <span className="spacer" />
          <button
            type="button"
            className="ui-btn danger"
            disabled={busy || !p?.copy}
            onClick={() => run(false)}
          >
            Clear
          </button>
          <button
            type="button"
            className="ui-btn primary"
            disabled={busy || !p?.anything}
            onClick={() => {
              setBusy(true);
              void onSave().then((saved) =>
                saved ? run(true) : setBusy(false),
              );
            }}
          >
            <Icon name="file-down" />
            Save file and clear
          </button>
        </>
      }
    >
      {p && !p.anything && <p>There is nothing to clear.</p>}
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
            {modelName && <Row mark={icon('box')} text={modelName} />}
            <Row mark={icon('sun')} text="The viewer light" />
          </ul>
          {!p.copy && (
            <p role="alert">
              This browser cannot keep a copy. Save a file first.
            </p>
          )}
          {p.copy && p.earlier && (
            <p>Replaces the copy cleared on {shortDate(p.earlier)}.</p>
          )}
        </>
      )}
    </Dialog>
  );
}

const TEXT: Record<Clear.ClearError['reason'], string> = {
  'no-copy': 'Nothing was changed: save a file first',
  changed: 'Nothing was changed: the setup changed in another tab. Try again',
  failed: 'Nothing was changed',
};

/**
 * Clearing the setup and putting it back, with their questions. `onReloaded` runs once the app holds the new
 * records; `undo` is true when the clear just made was taken back.
 */
export function useClearSetup({
  modelName,
  onSave,
  onCleared,
  onRestored,
  onError,
}: {
  modelName: string | null;
  onSave: () => Promise<boolean>;
  onCleared: () => void;
  onRestored: (undo: boolean) => void;
  onError: (text: string, detail?: string) => void;
}) {
  const [asking, setAsking] = useState<'clear' | 'restore' | null>(null);
  const failed = useCallback(
    (e: Error) =>
      onError(
        TEXT[e instanceof Clear.ClearError ? e.reason : 'failed'],
        e.message,
      ),
    [onError],
  );
  const clear = async (unsaved: boolean) => {
    try {
      const done = await Clear.clearSetup({ unsaved });
      setAsking(null);
      if (!done) return;
      await reloadStores(true);
      onCleared();
    } catch (e) {
      setAsking(null);
      failed(e as Error);
    }
  };
  const putBack = async (undo: boolean) => {
    setAsking(null);
    try {
      if (!(await Clear.restoreCleared())) return;
      await reloadStores(true);
      onRestored(undo);
    } catch (e) {
      failed(e as Error);
    }
  };
  /** restore at once unless something made since would be replaced */
  const restore = async () => {
    try {
      if (Clear.hasUserData(await Clear.snapshot())) setAsking('restore');
      else await putBack(false);
    } catch (e) {
      failed(e as Error);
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
          onClear={(unsaved) => void clear(unsaved)}
        />
      ) : asking === 'restore' ? (
        <Dialog
          title="Restore the cleared setup?"
          onClose={() => setAsking(null)}
          footer={
            <>
              <button
                type="button"
                className="ui-btn"
                onClick={() => setAsking(null)}
              >
                Cancel
              </button>
              <span className="spacer" />
              <button
                type="button"
                className="ui-btn primary"
                onClick={() => void putBack(false)}
              >
                Restore
              </button>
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
