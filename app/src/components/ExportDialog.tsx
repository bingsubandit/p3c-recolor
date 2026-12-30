import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Checklist, ChecklistWarning } from '../lib/exportChecklist';
import type { PrintEstimate } from '../lib/printEstimate';
import { ESTIMATE_ERROR } from '../lib/printEstimate';
import {
  compareText,
  totalGramsText,
  gramsText,
  insideRange,
  timeText,
  type FilamentRow,
} from '../lib/printSummary';
import { CAL_LABEL, type FilamentCal } from '../lib/filamentStatus';
import type { AppWarning, WarningAction } from '../lib/warnings';
import { WarningList } from './Warnings';
import {
  Button,
  Dialog,
  Disclosure,
  Icon,
  Message,
  Spool,
  SplitSwatch,
  StatusSymbol,
  TextField,
} from '../ui';
import { Layers, SideUp, Walls } from './PrintSymbols';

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

function Mark({ w }: { w: ChecklistWarning }) {
  if (w.mark === 'info') return <Icon name="info" />;
  if (w.mark === 'see-through') return <Icon name="droplets" />;
  return (
    <StatusSymbol kind={w.mark} tone={w.level === 'stop' ? 'bad' : 'warn'} />
  );
}

/** One note: its few words, its colour pairs, and the whole note on demand. */
function Note({ w }: { w: ChecklistWarning }) {
  return (
    <li data-testid={`cl-${w.id}`}>
      <Disclosure
        title={
          <>
            <Mark w={w} />
            <span>{w.short}</span>
          </>
        }
      >
        <p className="xp-small">{w.text}</p>
      </Disclosure>
      {!!w.pairs?.length && (
        <div className="xp-pairs">
          {w.pairs.map((p) => (
            <SplitSwatch
              key={p.id}
              model={p.model}
              print={p.print}
              printDark={p.printDark}
              modelDark={p.modelDark}
            />
          ))}
        </div>
      )}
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
    <li data-testid={testId}>
      {picture}
      <span>
        <b>{title}</b>
        {note && (
          <small>
            {warn && <StatusSymbol kind="warn" tone="warn" size={14} />}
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
    insideRange(ours, theirs, error) ? ' (as expected)' : ' (more than usual)';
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
              {estimate ? timeText(estimate.seconds) : '–'}
            </td>
            <td data-testid="ours-grams">
              {estimate ? totalGramsText(estimate.grams) : '–'}
            </td>
          </tr>
          <tr>
            <th scope="row">Studio</th>
            <td>
              <TextField
                className="xp-input"
                aria-label="Studio print time"
                placeholder="min"
                inputMode="text"
                value={studio.time}
                onChange={(e) => setStudio({ ...studio, time: e.target.value })}
              />
            </td>
            <td>
              <TextField
                className="xp-input"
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
  warnings,
  onWarning,
  name,
  fileName,
  build,
  save,
  onClose,
  note,
  left,
  apart,
}: {
  list: Checklist;
  estimate: PrintEstimate | null;
  rows: FilamentRow[];
  /** calibration state per filament of the set, in set order (the order of `list.slots`) */
  cal: readonly FilamentCal[];
  /** the same list as the chip in the top bar (lib/warnings.ts) */
  warnings: readonly AppWarning[];
  onWarning: (action: WarningAction) => void;
  /** the model's name */
  name: string;
  fileName: string;
  /** the exporter: resolves with the file or rejects with the reason it refuses; `signal` aborts when the dialog closes */
  build: (signal: AbortSignal) => Promise<Uint8Array>;
  /** hands the file to the browser; resolves with a note to show, rejects when the user declines */
  save: (bytes: Uint8Array) => Promise<{ note?: string } | void>;
  onClose: () => void;
  /** said on the layers tile: a file's own layer heights are dropped */
  note?: string | null;
  /** what of the models' own settings the file does without, in a few words each */
  left?: string[];
  /** objects split from one file that no longer print assembled, as a sentence */
  apart?: string | null;
}) {
  const [built, setBuilt] = useState<Built>({ status: 'building' });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [saved, setSaved] = useState<{ note?: string } | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [factsOpen, setFactsOpen] = useState(false);
  const [studio, setStudio] = useState<Studio>({ time: '', grams: '' });
  const main = useRef<HTMLButtonElement>(null);
  const run = useRef(0);

  useEffect(() => {
    const id = ++run.current;
    const closed = new AbortController();
    build(closed.signal).then(
      (bytes) => id === run.current && setBuilt({ status: 'ready', bytes }),
      (e: unknown) =>
        id === run.current &&
        setBuilt({
          status: 'error',
          message: (e as { message?: string })?.message ?? String(e),
        }),
    );
    // the file is built once per opening
    return () => {
      run.current++;
      closed.abort();
    };
  }, []);
  const stage = saved ? 'done' : 'page';
  const view = settingsOpen ? 'settings' : stage;
  // the main button takes the focus from the dialog itself once it can be pressed
  useEffect(() => {
    const at = document.activeElement;
    if (at?.getAttribute('role') === 'dialog' || at === document.body)
      main.current?.focus({ preventScroll: true });
  }, [view, built.status]);

  const settingsToggle = (
    <Button
      size="lg"
      aria-expanded={settingsOpen}
      onClick={() => setSettingsOpen((o) => !o)}
    >
      Studio settings
      <Icon name="chevron-down" className="flip" />
    </Button>
  );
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

  const footer = (
    <div className={`xp-foot ${stage}`}>
      {stage === 'page' ? (
        <>
          <Button
            variant="quiet"
            className="xp-facts"
            data-testid="export-facts"
            aria-expanded={factsOpen}
            onClick={() => setFactsOpen((o) => !o)}
          >
            <span>
              <Icon name="clock" />
              <span className="vh">Print time </span>
              {estimate ? timeText(estimate.seconds) : '–'}
            </span>
            <span>
              <Icon name="weight" />
              <span className="vh">Filament </span>
              {estimate ? totalGramsText(estimate.grams) : '–'}
            </span>
            <span>
              <Icon name="repeat-2" />
              <span className="vh">Filament changes </span>
              {estimate?.switches.total.toLocaleString('en') ?? '–'}
            </span>
            <Icon name="chevron-down" className="flip" />
          </Button>
          <span className="grow" />
          {settingsToggle}
          <Button
            ref={main}
            variant="main"
            size="lg"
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
          </Button>
          {factsOpen && (
            <p className="xp-small xp-about">
              {estimate
                ? `${estimate.layers.toLocaleString('en')} layers. Against Studio: time up to 16% off, weight up to 22%.`
                : 'No estimate yet.'}
            </p>
          )}
          {saveError && (
            <p className="xp-small xp-about" role="status">
              {saveError}
            </p>
          )}
        </>
      ) : (
        <>
          {settingsToggle}
          <span className="grow" />
          <Button ref={main} variant="main" size="lg" onClick={onClose}>
            Done
          </Button>
        </>
      )}
    </div>
  );

  return (
    <Dialog
      title="Export 3MF"
      head={<h2>Export {name}</h2>}
      className="xp"
      onClose={onClose}
      footer={footer}
    >
      {view === 'page' && (
        <div>
          {built.status === 'error' && (
            <Message kind="error" testId="cl-refused">
              {built.message}
            </Message>
          )}
          <WarningList warnings={warnings} onAction={onWarning} />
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
                    {!s.usedBy && s.calibrationOnly && (
                      <Icon name="ban" size={14} />
                    )}
                    {!s.usedBy
                      ? s.calibrationOnly
                        ? 'not in mixes'
                        : 'not used'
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
                note={note ?? undefined}
                warn={!!note}
                testId="cl-layers"
              />
            )}
          </ul>
          {apart && (
            <p className="xp-left" data-testid="cl-apart">
              <StatusSymbol kind="warn" tone="warn" />
              {apart}
            </p>
          )}
          {!!left?.length && (
            <ul className="xp-notes" aria-label="Left out">
              {left.map((t) => (
                <li key={t} className="xp-left">
                  <StatusSymbol kind="warn" tone="warn" />
                  {t}
                </li>
              ))}
            </ul>
          )}
          <Notes
            list={notes.filter((w) => w.about === 'print')}
            label="About this print"
          />
        </div>
      )}

      {view === 'settings' && (
        <div>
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
            {walls?.text} {orientation?.text}
          </p>
          <h3>Check in Bambu Studio</h3>
          <ol className="xp-todo" aria-label="Checks in Bambu Studio">
            {list.studioSteps.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ol>
          <EstimateCheck
            estimate={estimate}
            studio={studio}
            setStudio={setStudio}
          />
        </div>
      )}

      {view === 'done' && (
        <div>
          <Message kind="done">
            <b data-testid="export-filename">{fileName}</b>
          </Message>
          {saved?.note && <Message kind="warn">{saved.note}</Message>}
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
            <p className="xp-line">
              <Icon name="droplets" />
              {printed.short}. Check it in Studio.
            </p>
          )}
          <Disclosure title="Compare with Studio">
            <EstimateCheck
              estimate={estimate}
              studio={studio}
              setStudio={setStudio}
            />
          </Disclosure>
        </div>
      )}
    </Dialog>
  );
}
