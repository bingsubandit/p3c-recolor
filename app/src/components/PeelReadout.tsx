import { type Ref, useImperativeHandle, useState } from 'react';
import { Button } from '../ui';

/** ?peel only: what drawing a picture costs on this device. */
export interface PeelReport {
  /** ms per picture over the last movement; null before one was timed */
  moving: number | null;
  /** ms per picture of the last picture at rest */
  rest: number | null;
  /** layers, triangles, size */
  drawn: string;
  /** graphics card */
  gpu: string;
}

export interface PeelReadoutHandle {
  show: (report: PeelReport) => void;
}

const ms = (v: number | null) => (v === null ? '-' : `${v.toFixed(0)} ms`);

/** One short line at the bottom of the view; a tap opens the whole text, to be copied and sent. */
export function PeelReadout({ ref }: { ref?: Ref<PeelReadoutHandle> }) {
  const [report, setReport] = useState<PeelReport | null>(null);
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  useImperativeHandle(ref, () => ({ show: setReport }), []);
  if (!report) return null;
  const line = `moving ${ms(report.moving)} · rest ${ms(report.rest)}`;
  const text = `${line} (per picture)\n${report.drawn}\n${report.gpu}`;
  return (
    <div className="peelreadout">
      {open && (
        <div className="peelfull">
          <output>{text}</output>
          <Button
            size="sm"
            onClick={() =>
              void navigator.clipboard
                ?.writeText(text)
                .then(() => setCopied(text))
            }
          >
            {copied === text ? 'Copied' : 'Copy'}
          </Button>
        </div>
      )}
      <Button
        size="sm"
        variant="float"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {line}
      </Button>
    </div>
  );
}
