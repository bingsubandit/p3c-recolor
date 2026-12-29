import { type Ref, useImperativeHandle, useState } from 'react';
import { Button, Toggle } from '../ui';

/** ?peel only: what drawing a picture costs on this device. */
export interface PeelReport {
  /** ms per picture over the last movement with and without the traced ways; null before one was timed */
  traced: number | null;
  straight: number | null;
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
export function PeelReadout({
  ref,
  trace,
  onTrace,
}: {
  ref?: Ref<PeelReadoutHandle>;
  /** follow the refracted ways while moving too */
  trace: boolean;
  onTrace: (trace: boolean) => void;
}) {
  const [report, setReport] = useState<PeelReport | null>(null);
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  useImperativeHandle(ref, () => ({ show: setReport }), []);
  if (!report) return null;
  const moving = trace ? report.traced : report.straight;
  const line = `moving ${ms(moving)} · rest ${ms(report.rest)}`;
  const text = `moving traced ${ms(report.traced)} · moving straight ${ms(report.straight)} · rest ${ms(report.rest)} (per picture)\n${report.drawn}\n${report.gpu}`;
  return (
    <div className="peelreadout">
      {open && (
        <div className="peelfull">
          <output>{text}</output>
          <Toggle
            name="Light while moving"
            value={trace ? 'traced' : 'straight'}
            options={[
              { value: 'traced', label: 'Traced' },
              { value: 'straight', label: 'Straight' },
            ]}
            onChange={(v) => onTrace(v === 'traced')}
          />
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
