import { type Ref, useImperativeHandle, useState } from 'react';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { TRACE_PER_CHORD } from '../lib/peelTrace';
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

const SAMPLE_CHOICES = [6, 12, 24];

const ms = (v: number | null) => (v === null ? '-' : `${v.toFixed(0)} ms`);

/**
 * One short line at the bottom of the view, on a phone only "ms"; a tap opens the whole text, to be copied and sent.
 */
export function PeelReadout({
  ref,
  trace,
  onTrace,
  samples,
  onSamples,
}: {
  ref?: Ref<PeelReadoutHandle>;
  /** follow the refracted ways while moving too */
  trace: boolean;
  onTrace: (trace: boolean) => void;
  /** samples of one search per mean chord at rest: chosen by timing them on real devices, then this goes */
  samples: number;
  onSamples: (samples: number) => void;
}) {
  const [report, setReport] = useState<PeelReport | null>(null);
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const phone = useMediaQuery('(max-width: 719px)');
  useImperativeHandle(ref, () => ({ show: setReport }), []);
  if (!report) return null;
  const moving = trace ? report.traced : report.straight;
  const line = `moving ${ms(moving)} · rest ${ms(report.rest)}`;
  const text = `moving traced ${ms(report.traced)} · moving straight ${ms(report.straight)} · rest ${ms(report.rest)} (per picture)\n${samples} samples per chord at rest, ${TRACE_PER_CHORD} moving · ${report.drawn}\n${report.gpu}`;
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
          <Toggle
            name="Samples per chord at rest"
            value={String(samples)}
            options={SAMPLE_CHOICES.map((n) => ({
              value: String(n),
              label: `${n} samples`,
            }))}
            onChange={(v) => onSamples(Number(v))}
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
        {phone ? 'ms' : line}
      </Button>
    </div>
  );
}
