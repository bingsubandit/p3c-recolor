import { shortDate } from '../lib/userState/fileStatus';
import { linToHex } from '../lib/color';
import type { ConflictRow, Version } from '../lib/userState/conflicts';
import { Dialog } from './Dialog';
import { Icon } from './Icon';
import { Spool } from './Spool';

function Card({ from, v }: { from: 'This browser' | 'File'; v: Version }) {
  return (
    <div className="version" role="group" aria-label={from}>
      <span className="from">
        <Icon name={from === 'File' ? 'file-text' : 'monitor'} />
        {from}
      </span>
      {v.spools && (
        <span className="spools">
          {v.spools.map((s, i) => (
            <Spool
              key={i}
              hex={s.hex}
              ring={s.ring}
              label={`${s.name}, ${s.ring === 'solid' ? 'calibrated' : 'estimate'}`}
            />
          ))}
        </span>
      )}
      {v.lin && (
        <span className="corrected" style={{ background: linToHex(v.lin) }} />
      )}
      <b>{v.name}</b>
      {v.calibratedAt && <small>calibrated {shortDate(v.calibratedAt)}</small>}
    </div>
  );
}

/** A loaded file differs from what is here: both versions, one choice for all. */
export function LoadChoice({
  rows,
  onKeep,
  onUseFile,
  onCancel,
}: {
  rows: ConflictRow[];
  onKeep: () => void;
  onUseFile: () => void;
  onCancel: () => void;
}) {
  return (
    <Dialog
      title={
        rows.length === 1
          ? `Two versions of ${rows[0].title}`
          : `${rows.length} things differ`
      }
      testId="mysetup-prompt"
      onClose={onCancel}
      footer={
        <>
          <button type="button" className="ui-btn" onClick={onCancel}>
            Cancel
          </button>
          <span className="spacer" />
          <button type="button" className="ui-btn" onClick={onUseFile}>
            Use the file
          </button>
          <button type="button" className="ui-btn primary" onClick={onKeep}>
            Keep mine
          </button>
        </>
      }
    >
      {rows.map((r) => (
        <div className="versions" key={r.id}>
          <Card from="This browser" v={r.mine} />
          <Card from="File" v={r.file} />
        </div>
      ))}
    </Dialog>
  );
}
