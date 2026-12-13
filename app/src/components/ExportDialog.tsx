import { useEffect, useRef, useState } from 'react';
import type { Checklist } from '../lib/exportChecklist';
import type { PrintEstimate } from '../lib/printEstimate';
import { ESTIMATE_ERROR } from '../lib/printEstimate';
import {
  compareText,
  durationText,
  gramsRangeText,
  gramsText,
  insideRange,
  timeRangeText,
  type FilamentRow,
} from '../lib/printSummary';
import { CAL_LABEL, type FilamentCal } from '../lib/filamentStatus';
import { CalIcon } from './FilamentStatus';
import { Icon } from './Icon';

const STEPS = ['Summary', 'Match in Studio', 'Download'] as const;

/** "89", "1h 29m", "1:29" or "1 h 29 min" as minutes; null when it is not a time. */
export function parseStudioMinutes(text: string): number | null {
  const t = text.trim().toLowerCase();
  if (!t) return null;
  let m = /^(\d+(?:\.\d+)?)$/.exec(t);
  if (m) return +m[1];
  m = /^(\d+):(\d{1,2})$/.exec(t);
  if (m) return +m[1] * 60 + +m[2];
  m = /^(?:(\d+)\s*h(?:ours?)?)?\s*(?:(\d+)\s*m(?:in(?:utes?)?)?)?$/.exec(t);
  if (m && (m[1] || m[2])) return +(m[1] ?? 0) * 60 + +(m[2] ?? 0);
  return null;
}

const num = (text: string): number | null => {
  const v = parseFloat(text.replace(',', '.'));
  return Number.isFinite(v) && v > 0 ? v : null;
};

type Built =
  | { status: 'building' }
  | { status: 'ready'; bytes: Uint8Array }
  | { status: 'error'; message: string };

/**
 * Export 3MF as three steps: what the print needs (filaments in heads, time, weight), what to keep in Bambu
 * Studio and how to check its figures against ours, and the download. The file is built when the dialog opens,
 * so a refusal of the exporter (too many mixed filaments, a material that cannot mix) shows at once and blocks
 * the first step; the download saves the bytes that were built.
 */
export function ExportDialog({
  list,
  estimate,
  rows,
  cal,
  fileName,
  build,
  save,
  onClose,
}: {
  list: Checklist;
  estimate: PrintEstimate | null;
  rows: FilamentRow[];
  /** calibration state per filament of the set, in set order (the order of `list.slots`) */
  cal: readonly FilamentCal[];
  fileName: string;
  /** the exporter: resolves with the file or rejects with the reason it refuses */
  build: () => Promise<Uint8Array>;
  /** hands the file to the browser; resolves with a note to show, rejects when the user declines */
  save: (bytes: Uint8Array) => Promise<{ note?: string } | void>;
  onClose: () => void;
}) {
  const [step, setStep] = useState(0);
  const [built, setBuilt] = useState<Built>({ status: 'building' });
  const [saved, setSaved] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [studioMin, setStudioMin] = useState('');
  const [studioG, setStudioG] = useState('');
  const dlg = useRef<HTMLDivElement>(null);
  const run = useRef(0);

  useEffect(() => {
    const id = ++run.current;
    build().then(
      (bytes) => id === run.current && setBuilt({ status: 'ready', bytes }),
      (e: unknown) =>
        id === run.current &&
        setBuilt({
          status: 'error',
          message: (e as { message?: string })?.message ?? String(e),
        }),
    );
    // the file is built once per opening
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);
  useEffect(() => {
    dlg.current
      ?.querySelector<HTMLElement>('[data-primary]')
      ?.focus({ preventScroll: true });
  }, [step]);

  const stop =
    list.warnings.some((w) => w.level === 'stop') || built.status === 'error';
  const rowOf = (head: number) => rows.find((r) => r.head === head);
  const filaments = rows.length;

  const doSave = async () => {
    if (built.status !== 'ready') return;
    setSaveError(null);
    try {
      const r = await save(built.bytes);
      // a plain save is done (the browser shows its download); a note (rename it, ...) must be read first
      if (r?.note) setSaved(r.note);
      else onClose();
    } catch (e) {
      const er = e as { message?: string; code?: string };
      setSaveError(
        er.code === 'declined'
          ? 'Cancelled. Nothing was saved.'
          : `Export failed: ${er.message ?? String(e)}`,
      );
    }
  };

  const settings = (() => {
    const out: { label: string; value: string }[] = [];
    const top = list.settings.find((s) => s.label === 'Top layers');
    const bottom = list.settings.find((s) => s.label === 'Bottom layers');
    for (const s of list.settings) {
      if (s === top) {
        out.push({
          label: bottom ? 'Top / bottom shell' : 'Top layers',
          value: bottom ? `${top.value} / ${bottom.value} layers` : top.value,
        });
      } else if (s !== bottom) out.push(s);
    }
    return out;
  })();

  const minutes = parseStudioMinutes(studioMin);
  const grams = num(studioG);
  const timeCmp =
    estimate && minutes ? compareText(estimate.seconds, minutes * 60) : null;
  const gramsCmp =
    estimate && grams ? compareText(estimate.grams, grams) : null;

  return (
    <div
      className="overlay xd-overlay"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        ref={dlg}
        className="dialog xd"
        role="dialog"
        aria-modal="true"
        aria-label="Export 3MF"
      >
        <header className="xd-head">
          <Icon name="download" size={20} />
          <h2>Export 3MF</h2>
          <button
            className="ui-btn ghost ui-ibtn"
            aria-label="Close"
            onClick={onClose}
          >
            <Icon name="x" />
          </button>
        </header>
        <ol className="xd-steps" aria-label="Export steps">
          {STEPS.map((label, i) => (
            <li
              key={label}
              className={i < step ? 'done' : i === step ? 'now' : ''}
              aria-current={i === step ? 'step' : undefined}
            >
              <span className="xd-no">
                {i < step ? <Icon name="check" size={14} /> : i + 1}
              </span>
              {label}
            </li>
          ))}
        </ol>

        <div className="xd-body">
          {step === 0 && (
            <>
              {list.warnings.length > 0 || built.status === 'error' ? (
                <ul className="cl-warn" aria-label="Warnings">
                  {built.status === 'error' && (
                    <li className="stop" data-testid="cl-refused">
                      {built.message}
                    </li>
                  )}
                  {list.warnings.map((w) => (
                    <li
                      key={w.id}
                      className={w.level}
                      data-testid={`cl-${w.id}`}
                    >
                      {w.text}
                    </li>
                  ))}
                </ul>
              ) : null}
              <div className="xd-tiles" data-testid="export-tiles">
                <div className="tile">
                  <span className="tl">
                    <Icon name="clock" size={14} />
                    Print time
                  </span>
                  <span className="tv">
                    {estimate ? timeRangeText(estimate.seconds) : '–'}
                  </span>
                </div>
                <div className="tile">
                  <span className="tl">
                    <Icon name="weight" size={14} />
                    Filament
                  </span>
                  <span className="tv">
                    {estimate ? gramsRangeText(estimate.grams) : '–'}
                  </span>
                </div>
                <div className="tile">
                  <span className="tl">
                    <Icon name="layers" size={14} />
                    Layers
                  </span>
                  <span className="tv">
                    {estimate ? estimate.layers.toLocaleString('en') : '–'}
                  </span>
                </div>
                <div className="tile">
                  <span className="tl">
                    <Icon name="repeat" size={14} />
                    Switches
                  </span>
                  <span className="tv">
                    {estimate
                      ? estimate.switches.total.toLocaleString('en')
                      : '–'}
                  </span>
                </div>
              </div>
              <h3 className="caps">Load these filaments</h3>
              <ol className="xd-heads" aria-label="Filaments to load">
                {list.slots.map((s, i) => {
                  const r = rowOf(s.slot);
                  const c = cal[i];
                  return (
                    <li key={s.slot} className={s.usedBy ? '' : 'unused'}>
                      <span className="xd-head-no">{s.slot}</span>
                      <span
                        className="dot"
                        style={{ background: s.hex }}
                        aria-hidden="true"
                      />
                      <span className="xd-fname">
                        <b>{s.name}</b>
                        {s.brand && <small>{s.brand}</small>}
                      </span>
                      {c && (
                        <span className={`calbadge ${c.state}`}>
                          <CalIcon state={c.state} />
                          {CAL_LABEL[c.state]}
                        </span>
                      )}
                      <span className="xd-grams">
                        {r ? gramsText(r.grams) : ''}
                      </span>
                      <span className="xd-uses">
                        {s.usedBy
                          ? `${s.usedBy} ${s.usedBy === 1 ? 'colour' : 'colours'}`
                          : 'not used'}
                      </span>
                    </li>
                  );
                })}
              </ol>
              <p className="xd-note">
                <Icon name="info" size={14} />
                {`Times and weights are estimates (about ${Math.round(ESTIMATE_ERROR.time * 100)}% either way against Bambu Studio's own slices). Slice in Bambu Studio and compare its figures.`}
              </p>
            </>
          )}

          {step === 1 && (
            <div className="xd-cols">
              <section>
                <h3 className="caps">Keep these settings in Studio</h3>
                <ul className="xd-settings" aria-label="Print settings">
                  {settings.map((s) => (
                    <li key={s.label}>
                      <span>{s.label}</span>
                      <b>{s.value}</b>
                      <Icon name="check" size={16} className="ok" />
                    </li>
                  ))}
                </ul>
                <p className="xd-note">
                  <Icon name="info" size={14} />
                  The colours were worked out for these. Changing the layer
                  height or the walls changes how they look.
                </p>
              </section>
              <section>
                <h3 className="caps">Then in Bambu Studio</h3>
                <ol className="xd-todo" aria-label="Checks in Bambu Studio">
                  {list.studioSteps.map((t, i) => (
                    <li key={t}>
                      <span className="xd-no">{i + 1}</span>
                      {t}
                    </li>
                  ))}
                  <li>
                    <span className="xd-no">{list.studioSteps.length + 1}</span>
                    Slice the plate and compare time and weight with ours.
                  </li>
                </ol>
                <div className="xd-check" data-testid="estimate-check">
                  <h4 className="caps">Estimate check</h4>
                  <table>
                    <thead>
                      <tr>
                        <td />
                        <th scope="col">Time</th>
                        <th scope="col">Weight</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <th scope="row">Ours</th>
                        <td data-testid="ours-time">
                          {estimate ? timeRangeText(estimate.seconds) : '–'}
                        </td>
                        <td data-testid="ours-grams">
                          {estimate ? gramsRangeText(estimate.grams) : '–'}
                        </td>
                      </tr>
                      <tr>
                        <th scope="row">Studio</th>
                        <td>
                          <input
                            aria-label="Studio print time"
                            placeholder="min"
                            inputMode="text"
                            value={studioMin}
                            onChange={(e) => setStudioMin(e.target.value)}
                          />
                        </td>
                        <td>
                          <input
                            aria-label="Studio weight in grams"
                            placeholder="g"
                            inputMode="decimal"
                            value={studioG}
                            onChange={(e) => setStudioG(e.target.value)}
                          />
                        </td>
                      </tr>
                      {(timeCmp || gramsCmp) && estimate && (
                        <tr data-testid="estimate-diff">
                          <th scope="row">Difference</th>
                          <td>
                            {timeCmp && minutes
                              ? `${timeCmp}${
                                  insideRange(
                                    estimate.seconds,
                                    minutes * 60,
                                    ESTIMATE_ERROR.time,
                                  )
                                    ? ' (inside our range)'
                                    : ' (outside our range)'
                                }`
                              : ''}
                          </td>
                          <td>
                            {gramsCmp && grams
                              ? `${gramsCmp}${
                                  insideRange(
                                    estimate.grams,
                                    grams,
                                    ESTIMATE_ERROR.grams,
                                  )
                                    ? ' (inside our range)'
                                    : ' (outside our range)'
                                }`
                              : ''}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                  {estimate && (
                    <p className="xd-note">
                      {`Our time without the range: ${durationText(estimate.seconds)}, ${estimate.grams.toFixed(1)} g.`}
                    </p>
                  )}
                </div>
              </section>
            </div>
          )}

          {step === 2 && (
            <div className="xd-dl">
              <span className="xd-file">
                <Icon name="file-down" size={28} />
              </span>
              <p className="xd-fname-big" data-testid="export-filename">
                {fileName}
              </p>
              <p className="xd-meta">
                {`${filaments || list.slots.filter((s) => s.usedBy).length} filaments`}
                {estimate ? ` · ${estimate.layers} layers` : ''}
                {built.status === 'ready'
                  ? ` · ${(built.bytes.byteLength / 1e6).toFixed(1)} MB`
                  : ''}
              </p>
              <button
                className="ui-btn primary xd-download"
                data-primary
                aria-label={`Download ${fileName}`}
                disabled={built.status !== 'ready'}
                onClick={() => void doSave()}
              >
                <Icon name="download" />
                Download
              </button>
              <p className="xd-status" role="status">
                {built.status === 'building' && 'Preparing the file…'}
                {built.status === 'error' && built.message}
                {saved}
                {saveError}
              </p>
            </div>
          )}
        </div>

        <footer className="xd-foot">
          {step === 0 ? (
            <button className="ui-btn ghost" onClick={onClose}>
              Cancel
            </button>
          ) : (
            <button className="ui-btn" onClick={() => setStep(step - 1)}>
              <Icon name="arrow-left" />
              Back
            </button>
          )}
          {step === 0 && (
            <button
              className="ui-btn primary"
              data-primary
              disabled={stop}
              onClick={() => setStep(1)}
            >
              Next: settings
              <Icon name="arrow-right" />
            </button>
          )}
          {step === 1 && (
            <button
              className="ui-btn primary"
              data-primary
              onClick={() => setStep(2)}
            >
              Next: download
              <Icon name="arrow-right" />
            </button>
          )}
          {step === 2 && (
            <button className="ui-btn" onClick={onClose}>
              Done
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}
