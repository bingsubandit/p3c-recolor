import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Checklist, ChecklistWarning } from '../lib/exportChecklist';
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
import { Icon } from './Icon';
import { Layers, SideUp, Walls } from './PrintSymbols';
import { Spool } from './Spool';
import { StatusSymbol } from './StatusSymbol';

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

const plain = (s: string) => s.replace('≈ ', '');

type Built =
  | { status: 'building' }
  | { status: 'ready'; bytes: Uint8Array }
  | { status: 'error'; message: string };

type Studio = { time: string; grams: string };

function Mark({ mark }: { mark: ChecklistWarning['mark'] }) {
  if (mark === 'info') return <Icon name="info" />;
  if (mark === 'see-through') return <Icon name="droplets" />;
  return <StatusSymbol kind={mark} />;
}

/** One note: its few words, and the whole note on demand. */
function Note({ w }: { w: ChecklistWarning }) {
  return (
    <li>
      <details className={`xp-note ${w.level}`} data-testid={`cl-${w.id}`}>
        <summary>
          <Mark mark={w.mark} />
          <span className="xp-short">{w.short}</span>
          {!!w.pairs?.length && (
            <span className="xp-pairs">
              {w.pairs.map((p) => (
                <span
                  key={p.id}
                  className="xp-pair"
                  role="img"
                  aria-label={`Colour ${p.id}: model ${p.model}, print ${p.print}`}
                >
                  <i style={{ background: p.model }} />
                  <i style={{ background: p.print }} />
                </span>
              ))}
            </span>
          )}
          <Icon name="chevron-down" className="xp-more" />
        </summary>
        <p>{w.text}</p>
      </details>
    </li>
  );
}

const Notes = ({
  list,
  label,
}: {
  list: ChecklistWarning[];
  label: string;
}) =>
  list.length ? (
    <ul className="xp-notes" aria-label={label}>
      {list.map((w) => (
        <Note key={w.id} w={w} />
      ))}
    </ul>
  ) : null;

function Keep({
  picture,
  title,
  note,
  testId,
  warn,
}: {
  picture: ReactNode;
  title: string;
  note?: string;
  testId?: string;
  warn?: boolean;
}) {
  return (
    <li className={warn ? 'warn' : ''} data-testid={testId}>
      {picture}
      <span>
        <b>{title}</b>
        {note && (
          <small>
            {warn && <StatusSymbol kind="warn" size={14} />}
            {note}
          </small>
        )}
      </span>
    </li>
  );
}

/** Time and weight typed from Bambu Studio, against ours. */
function EstimateCheck({
  estimate,
  studio,
  setStudio,
}: {
  estimate: PrintEstimate | null;
  studio: Studio;
  setStudio: (s: Studio) => void;
}) {
  const minutes = parseStudioMinutes(studio.time);
  const grams = num(studio.grams);
  const timeCmp =
    estimate && minutes ? compareText(estimate.seconds, minutes * 60) : null;
  const gramsCmp =
    estimate && grams ? compareText(estimate.grams, grams) : null;
  const range = (ours: number, theirs: number, error: number) =>
    insideRange(ours, theirs, error)
      ? ' (inside our range)'
      : ' (outside our range)';
  return (
    <div className="xp-check" data-testid="estimate-check">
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
                value={studio.time}
                onChange={(e) => setStudio({ ...studio, time: e.target.value })}
              />
            </td>
            <td>
              <input
                aria-label="Studio weight in grams"
                placeholder="g"
                inputMode="decimal"
                value={studio.grams}
                onChange={(e) =>
                  setStudio({ ...studio, grams: e.target.value })
                }
              />
            </td>
          </tr>
          {(timeCmp || gramsCmp) && estimate && (
            <tr data-testid="estimate-diff">
              <th scope="row">Difference</th>
              <td>
                {timeCmp && minutes
                  ? timeCmp +
                    range(estimate.seconds, minutes * 60, ESTIMATE_ERROR.time)
                  : ''}
              </td>
              <td>
                {gramsCmp && grams
                  ? gramsCmp +
                    range(estimate.grams, grams, ESTIMATE_ERROR.grams)
                  : ''}
              </td>
            </tr>
          )}
        </tbody>
      </table>
      {estimate && (
        <p className="xp-small">
          {`Our time without the range: ${durationText(estimate.seconds)}, ${estimate.grams.toFixed(1)} g.`}
        </p>
      )}
    </div>
  );
}

/**
 * Export on one page: the spools to load, what to keep, what will look different, and the download; after it,
 * three pictures for Bambu Studio. The detailed settings and checks sit behind "Studio settings". The file is
 * built when the dialog opens, so a refusal of the exporter (too many mixed filaments, a material that cannot
 * mix) shows at once; the download saves the bytes that were built.
 */
export function ExportDialog({
  list,
  estimate,
  rows,
  cal,
  name,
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
  /** the model's name */
  name: string;
  fileName: string;
  /** the exporter: resolves with the file or rejects with the reason it refuses */
  build: () => Promise<Uint8Array>;
  /** hands the file to the browser; resolves with a note to show, rejects when the user declines */
  save: (bytes: Uint8Array) => Promise<{ note?: string } | void>;
  onClose: () => void;
}) {
  const [built, setBuilt] = useState<Built>({ status: 'building' });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [saved, setSaved] = useState<{ note?: string } | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [factsOpen, setFactsOpen] = useState(false);
  const [studio, setStudio] = useState<Studio>({ time: '', grams: '' });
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
  }, []);
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);

  const view = settingsOpen ? 'settings' : saved ? 'done' : 'page';
  // the main control of the view takes the focus, unless the user has moved it elsewhere in the dialog
  useEffect(() => {
    const d = dlg.current;
    if (!d) return;
    const at = document.activeElement;
    if (at && at !== d && d.contains(at)) return;
    const main = d.querySelector<HTMLButtonElement>('[data-primary]');
    (main && !main.disabled ? main : d).focus({ preventScroll: true });
  }, [view, built.status]);

  const stopped = list.warnings.some((w) => w.level === 'stop');
  const doSave = async () => {
    if (built.status !== 'ready') return;
    setSaveError(null);
    try {
      const r = await save(built.bytes);
      setSaved({ note: r?.note });
    } catch (e) {
      const er = e as { message?: string; code?: string };
      setSaveError(
        er.code === 'declined'
          ? 'Cancelled. Nothing was saved.'
          : `Export failed: ${er.message ?? String(e)}`,
      );
    }
  };

  const orientation = list.warnings.find((w) => w.id === 'orientation');
  const walls = list.warnings.find((w) => w.id === 'walls');
  const notes = list.warnings.filter(
    (w) => w.id !== 'orientation' && w.id !== 'walls',
  );
  const layerHeight = list.settings.find((s) => s.label === 'Layer height');
  const printed = list.warnings.find((w) => w.id === 'see-through');
  const printer = list.studioSteps[0];
  const gramsOf = (slot: number) => rows.find((r) => r.head === slot)?.grams;
  const spools = list.slots.map((s, i) => ({ ...s, cal: cal[i] }));
  const unused = list.unusedNumbers;
  const places = spools.length + (unused.length ? 1 : 0);

  return (
    <div
      className="overlay xd-overlay"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        ref={dlg}
        tabIndex={-1}
        className="dialog xd xp"
        role="dialog"
        aria-modal="true"
        aria-label="Export 3MF"
      >
        <header className="xp-head">
          <h2>{settingsOpen ? 'Studio settings' : `Export ${name}`}</h2>
          <button
            type="button"
            className="ui-btn ghost ui-ibtn"
            aria-label="Close"
            onClick={onClose}
          >
            <Icon name="x" />
          </button>
        </header>

        {view === 'page' && (
          <div className="xp-body">
            {built.status === 'error' && (
              <p className="xp-refused" data-testid="cl-refused" role="alert">
                <StatusSymbol kind="stop" />
                {built.message}
              </p>
            )}
            <h3>Load</h3>
            <ol
              className={`xp-spools${places > 5 ? ' many' : ''}`}
              style={{ '--n': places } as React.CSSProperties}
              aria-label="Filaments to load"
            >
              {spools.map((s) => {
                const grams = gramsOf(s.slot);
                const state = s.cal?.state ?? 'uncalibrated';
                return (
                  <li key={s.slot}>
                    <b className="xp-no">{s.slot}</b>
                    <Spool
                      hex={s.hex}
                      ring={state === 'uncalibrated' ? 'dashed' : 'solid'}
                      size={56}
                      label={`${s.name}, ${CAL_LABEL[state].toLowerCase()}`}
                    />
                    <b>{s.name}</b>
                    {s.brand && <small>{s.brand}</small>}
                    <small>
                      {!s.usedBy
                        ? 'not used'
                        : grams === undefined
                          ? ''
                          : plain(gramsText(grams))}
                    </small>
                  </li>
                );
              })}
              {!!unused.length && (
                <li className="unused">
                  <b className="xp-no">
                    {unused.length === 1
                      ? unused[0]
                      : `${unused[0]}–${unused[unused.length - 1]}`}
                  </b>
                  <span className="xp-empty" aria-hidden="true" />
                  <small>not used, leave as is</small>
                </li>
              )}
            </ol>
            <Notes
              list={notes.filter((w) => w.about === 'load')}
              label="About these filaments"
            />

            <h3>Keep</h3>
            <ul className="xp-keep" aria-label="Keep in Bambu Studio">
              <Keep
                picture={<SideUp />}
                title="This side up"
                note={orientation?.short}
                testId="cl-orientation"
              />
              <Keep
                picture={<Walls />}
                title="3+ walls"
                note={walls?.short}
                testId="cl-walls"
                warn={walls?.level === 'warn'}
              />
              {layerHeight && (
                <Keep
                  picture={<Layers />}
                  title={`${layerHeight.value} layers`}
                />
              )}
            </ul>
            <Notes
              list={notes.filter((w) => w.about === 'print')}
              label="About this print"
            />
          </div>
        )}

        {view === 'settings' && (
          <div className="xp-body">
            <h3>Keep these</h3>
            <ul className="xp-settings" aria-label="Print settings">
              {list.settings.map((s) => (
                <li key={s.label}>
                  <span>{s.label}</span>
                  <b>{s.value}</b>
                </li>
              ))}
            </ul>
            <p className="xp-small">
              The colours were worked out for these. {walls?.text}{' '}
              {orientation?.text}
            </p>
            <h3>Check in Bambu Studio</h3>
            <ol className="xp-todo" aria-label="Checks in Bambu Studio">
              {list.studioSteps.map((t) => (
                <li key={t}>{t}</li>
              ))}
              <li>Slice the plate and compare time and weight with ours.</li>
            </ol>
            <EstimateCheck
              estimate={estimate}
              studio={studio}
              setStudio={setStudio}
            />
          </div>
        )}

        {view === 'done' && (
          <div className="xp-body">
            <p className="xp-file" role="status">
              <StatusSymbol kind="done" tone="ok" size={24} />
              <b data-testid="export-filename">{fileName}</b>
            </p>
            {saved?.note && (
              <p className="xp-savenote" role="status">
                <StatusSymbol kind="warn" />
                {saved.note}
              </p>
            )}
            <h3>In Bambu Studio</h3>
            <ol className="xp-steps" aria-label="In Bambu Studio">
              <li title={printer}>
                <span className="xp-pic">
                  <Icon name="folder-open" size={28} />
                </span>
                <b>Open the file</b>
              </li>
              <li>
                <span className="xp-pic">
                  {spools.map((s) => (
                    <Spool key={s.slot} hex={s.hex} ring="solid" size={24} />
                  ))}
                </span>
                <b>Same spools, same order</b>
              </li>
              <li>
                <span className="xp-pic">
                  <Walls />
                </span>
                <b>Leave the settings</b>
              </li>
            </ol>
            {printed && (
              <p className="xp-savenote">
                <Icon name="droplets" />
                {printed.short}. Check it in Studio.
              </p>
            )}
            <details className="xp-compare">
              <summary>
                Compare Studio&apos;s time and weight
                <Icon name="chevron-down" />
              </summary>
              <EstimateCheck
                estimate={estimate}
                studio={studio}
                setStudio={setStudio}
              />
            </details>
          </div>
        )}

        <footer className={`xp-foot ${view}`}>
          {view === 'page' && (
            <>
              <button
                type="button"
                className="xp-facts"
                data-testid="export-facts"
                aria-expanded={factsOpen}
                title="Estimates; Bambu Studio shows its own"
                onClick={() => setFactsOpen((o) => !o)}
              >
                <span>
                  <Icon name="clock" />
                  <span className="vh">Print time </span>
                  {estimate ? plain(timeRangeText(estimate.seconds)) : '–'}
                </span>
                <span>
                  <Icon name="weight" />
                  <span className="vh">Filament </span>
                  {estimate ? plain(gramsRangeText(estimate.grams)) : '–'}
                </span>
                <span>
                  <Icon name="repeat-2" />
                  <span className="vh">Filament changes </span>
                  {estimate?.switches.total.toLocaleString('en') ?? '–'}
                </span>
                <Icon name="chevron-down" />
              </button>
              <span className="grow" />
              <button
                type="button"
                className="ui-btn"
                onClick={() => setSettingsOpen(true)}
              >
                Studio settings
              </button>
              <button
                type="button"
                className="ui-btn primary"
                data-primary
                aria-label={
                  built.status === 'building'
                    ? undefined
                    : `Download 3MF: ${fileName}`
                }
                disabled={built.status !== 'ready' || stopped}
                onClick={() => void doSave()}
              >
                {built.status === 'building' ? (
                  <>
                    <StatusSymbol kind="working" />
                    Preparing the file…
                  </>
                ) : (
                  <>
                    <Icon name="download" />
                    Download 3MF
                  </>
                )}
              </button>
              {factsOpen && (
                <p className="xp-small xp-about">
                  {estimate
                    ? `${estimate.layers.toLocaleString('en')} layers. Estimates, about ${Math.round(ESTIMATE_ERROR.time * 100)}% either way against Bambu Studio's own slices.`
                    : 'No estimate yet.'}
                </p>
              )}
              {saveError && (
                <p className="xp-small xp-about" role="status">
                  {saveError}
                </p>
              )}
            </>
          )}
          {view === 'settings' && (
            <>
              <span className="grow" />
              <button
                type="button"
                className="ui-btn primary"
                data-primary
                onClick={() => setSettingsOpen(false)}
              >
                <Icon name="arrow-left" />
                Back
              </button>
            </>
          )}
          {view === 'done' && (
            <>
              <button
                type="button"
                className="ui-btn ghost"
                onClick={() => setSettingsOpen(true)}
              >
                Studio settings
              </button>
              <span className="grow" />
              <button
                type="button"
                className="ui-btn primary"
                data-primary
                onClick={onClose}
              >
                Done
              </button>
            </>
          )}
        </footer>
      </div>
    </div>
  );
}
