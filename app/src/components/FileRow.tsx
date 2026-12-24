import {
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import * as Cal from '../lib/calibration/store';
import * as Corr from '../lib/corrections';
import * as Sets from '../lib/sets';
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

/** The setup file: whether what is here is in it, and saving and loading it. */
export function FileRow({
  onSave,
  onLoad,
  children,
}: {
  onSave: () => void;
  onLoad: () => void;
  /** more actions of the row */
  children?: ReactNode;
}) {
  const line = useFileLine();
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
        {children}
      </span>
    </footer>
  );
}
