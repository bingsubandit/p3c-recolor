import { shortDate } from '../lib/userState/fileStatus';
import { toDisplayHex } from '../lib/optimizer';
import type { ConflictRow, Version } from '../lib/userState/conflicts';
import { Button, Dialog, Panel, Swatch } from '../ui';
import { Spool } from '../ui/Spool';

function Card({ from, v }: { from: 'This browser' | 'File'; v: Version }) {
  return (
    <Panel floating role="group" title={from} className="version">
      <div className="vbody">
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
        {v.lin && <Swatch color={toDisplayHex(v.lin)} size="lg" />}
        <b>{v.name}</b>
        {v.calibratedAt && (
          <small>calibrated {shortDate(v.calibratedAt)}</small>
        )}
      </div>
    </Panel>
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
      question
      title={
        rows.length === 1
          ? `Two versions of ${rows[0].title}`
          : `${rows.length} things differ`
      }
      testId="mysetup-prompt"
      onClose={onCancel}
      footer={
        <>
          <Button className="footstart" onClick={onCancel}>
            Cancel
          </Button>
          <Button onClick={onUseFile}>Use the file</Button>
          <Button variant="main" onClick={onKeep}>
            Keep mine
          </Button>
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
