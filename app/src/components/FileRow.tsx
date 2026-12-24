import { useEffect, useState, useSyncExternalStore } from 'react';
import * as Cal from '../lib/calibration/store';
import * as Corr from '../lib/corrections';
import * as Sets from '../lib/sets';
import * as Clear from '../lib/userState/clear';
import * as File from '../lib/userState/fileStatus';
import { Icon } from './Icon';

/** "Saved 20 Dec", "Changed since 20 Dec" or "Not saved to a file"; empty while it is being worked out. */
function useFileLine(): string {
  const setup = useSyncExternalStore(Sets.subscribeSetup, Sets.getSetupVersion);
  const cal = useSyncExternalStore(Cal.subscribe, Cal.getVersion);
  const corr = useSyncExternalStore(Corr.subscribe, Corr.getVersion);
  const saved = useSyncExternalStore(File.subscribe, File.getVersion);
  const [line, setLine] = useState('');
  useEffect(() => {
    let live = true;
    const mark = File.savedMark();
    if (!mark) return setLine(File.fileLine(null, ''));
    void File.currentFingerprint().then(
      (now) => live && setLine(File.fileLine(mark, now)),
    );
    return () => {
      live = false;
    };
  }, [setup, cal, corr, saved]);
  return line;
}

/** The date of a stored copy of a cleared setup that differs from what is here. */
function useCleared(line: string): string | null {
  const saved = useSyncExternalStore(File.subscribe, File.getVersion);
  const [at, setAt] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void (async () => {
      const copy = await Clear.backup();
      const differs =
        !!copy && !Clear.sameRecords(copy, await Clear.snapshot());
      if (live) setAt(differs ? copy.at : null);
    })().catch(() => {});
    return () => {
      live = false;
    };
  }, [line, saved]);
  return at;
}

/** The setup file: whether what is here is in it, and saving and loading it. */
export function FileRow({
  onSave,
  onLoad,
  onClear,
  onRestore,
}: {
  onSave: () => void;
  onLoad: () => void;
  onClear: () => void;
  onRestore: () => void;
}) {
  const line = useFileLine();
  const cleared = useCleared(line);
  return (
    <footer className="filerow">
      <Icon name="file-text" size={20} />
      <span className="filename">
        <b>Setup file</b>
        <small data-testid="file-line">{line}</small>
      </span>
      <span className="fileactions">
        <button type="button" className="ui-btn" onClick={onSave}>
          <Icon name="file-down" />
          Save
        </button>
        <button type="button" className="ui-btn" onClick={onLoad}>
          <Icon name="upload" />
          Load
        </button>
        <button type="button" className="ui-btn" onClick={onClear}>
          <Icon name="trash" />
          Clear…
        </button>
      </span>
      {cleared && (
        <button
          type="button"
          className="ui-btn ghost restore"
          onClick={onRestore}
        >
          <Icon name="undo-2" />
          Restore cleared setup ({File.shortDate(cleared)})
        </button>
      )}
    </footer>
  );
}
