import { useMemo, useState, useSyncExternalStore } from 'react';
import {
  importSwatchPlan,
  printedSwatches,
  recordPrintedSwatch,
  type PrintedSwatch,
} from '../lib/calibration/cardPlanStore';
import './Calibration.css';
import type { MeasuredNub } from '../lib/calibration/measure';
import { PHOTO_PROTOCOL } from '../lib/calibration/photoText';
import type { QualityIssue } from '../lib/calibration/photoQuality';
import {
  buildSwatchPrint,
  changedSlots,
  planSwatch,
  swatchId,
  swatchInTable,
  swatchLegendMarkdown,
  swatchMeasurements,
  swatchNub,
  type SwatchPlan,
} from '../lib/calibration/swatch';
import * as Corr from '../lib/corrections';
import { saveFile } from '../lib/download';
import { getTableEpoch, slotName, subscribeTable } from '../lib/optimizer';
import * as Sets from '../lib/sets';
import { CardExample } from './CardMarker';
import { CardPhotos } from './CardPhotos';
import {
  failureText,
  SetNotes,
  useBases,
  usePhotoOverride,
} from './calibrationShared';

/** Photographs of one printed swatch and the corrections read from them (remounted for another swatch). */
function SwatchPhotos({
  swatch,
  recorded,
  target: swatchTarget,
  onApplied,
}: {
  swatch: SwatchPlan;
  /** the swatch was exported or loaded, not assumed from the palette */
  recorded: boolean;
  target: ReturnType<typeof Corr.captureTarget>;
  onApplied?: () => void;
}) {
  // the predictions depend on the active table
  useSyncExternalStore(subscribeTable, getTableEpoch);
  // a swatch is one or more cards, each photographed and marked on its own (local nub numbers, offset to global)
  const pieces = swatch.cards;
  const [spreadBy, setSpreadBy] = useState<Map<number, number>[]>([]);
  const [wallBy, setWallBy] = useState<MeasuredNub[][]>([]);
  const [wallIssuesBy, setWallIssuesBy] = useState<QualityIssue[][]>([]);
  const globalMeasured = (by: MeasuredNub[][]) =>
    pieces.flatMap((pc, k) =>
      (by[k] ?? []).map((m) => ({ ...m, index: m.index + pc.offset })),
    );
  const globalIssues = (by: QualityIssue[][]) =>
    pieces.flatMap((pc, k) =>
      (by[k] ?? []).map((i) => ({
        ...i,
        nubs: i.nubs.map((n) => n + pc.offset),
      })),
    );
  const setAt =
    <T,>(set: (f: (a: T[]) => T[]) => void, k: number) =>
    (v: T) =>
      set((a) => {
        const b = a.slice();
        b[k] = v;
        return b;
      });
  // across-photo spread per cell (dE00), global cell numbers
  const spread = useMemo(() => {
    const m = new Map<number, number>();
    pieces.forEach((pc, k) =>
      spreadBy[k]?.forEach((v, i) => m.set(i + pc.offset, v)),
    );
    return m;
  }, [spreadBy, pieces]);
  const measured = useMemo(() => globalMeasured(wallBy), [wallBy, pieces]);
  const wallIssues = useMemo(
    () => globalIssues(wallIssuesBy),
    [wallIssuesBy, pieces],
  );
  const { blocked, photoOk, setOverride } = usePhotoOverride(wallIssues);
  const bases = useBases();
  const [msg, setMsg] = useState<string | null>(null);
  // without a saved swatch the user vouches that the listed mixes are the printed ones
  const [confirmed, setConfirmed] = useState(false);

  const swatchRows = swatchMeasurements(swatch, measured);
  const applySwatch = () => {
    const ok = swatchRows.map((r) =>
      Corr.setFromMeasurement(r.key, r.lin, swatchTarget),
    );
    if (ok.includes(false)) {
      setMsg(
        'The filament set changed after this swatch was made, so the measured colours were not recorded. Open the swatch again for the current set.',
      );
      return;
    }
    setMsg(
      `${swatchRows.length} measured colour${swatchRows.length === 1 ? '' : 's'} recorded; the palette is solved again.`,
    );
    onApplied?.();
  };

  return (
    <>
      {!recorded && (
        <div data-testid="swatch-unsaved">
          <p className="note">
            The app does not know which swatch you printed: it may have been
            downloaded earlier or on another device. The photo is read as the
            mixes below, taken from your palette as it is now. Check them
            against the legend you printed, or load that legend or 3MF above.
          </p>
          <table className="legend" aria-label="Mixes assumed on the swatch">
            <thead>
              <tr>
                <th>#</th>
                <th>Card, row, col</th>
                <th>Palette colour</th>
                <th>Recipe</th>
              </tr>
            </thead>
            <tbody>
              {swatch.entries.map((e) => {
                const { nub } = swatchNub(swatch, e.nub)!;
                return (
                  <tr key={e.nub}>
                    <td>{e.nub + 1}</td>
                    <td>
                      {e.card + 1}, {nub.row + 1}, {nub.col + 1}
                    </td>
                    <td>{e.colors.map((c) => c.target).join(', ')}</td>
                    <td>{nub.label}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="note" data-testid="card-photo-help">
        {pieces.length > 1
          ? 'Take ONE photo per card (each card has its own black and white strips), '
          : 'Take ONE photo of the card '}
        straight on (the camera level with the card, square to it), the card
        filling most of the frame, in diffuse light with no lamp at the mirror
        angle. {PHOTO_PROTOCOL} The card is found automatically; drag a corner
        if the outline is off, or click the four OUTER corners of the card
        yourself: top left, top right, bottom right, bottom left (the card
        itself, not its foot).
      </p>
      {pieces.map((pc, k) => (
        <div key={`card-${k}`}>
          {pieces.length > 1 && (
            <h5>
              Card {k + 1} of {pieces.length}: cells {pc.offset + 1} to{' '}
              {pc.offset + pc.plan.cells}
            </h5>
          )}
          <CardExample plan={pc.plan} cur={-1} />
          <CardPhotos
            key={`card-${k}-${pc.plan.nubs.length}`}
            plan={pc.plan}
            bases={bases}
            onMeasured={setAt(setWallBy, k)}
            onSpread={setAt(setSpreadBy, k)}
            onQuality={setAt(setWallIssuesBy, k)}
            canvasLabel={
              pieces.length > 1 ? `Photo of card ${k + 1}` : 'Photo of the card'
            }
          />
        </div>
      ))}
      {swatchRows.length > 0 && (
        <table className="legend" aria-label="Swatch measurements">
          <thead>
            <tr>
              <th>Palette colour</th>
              <th>Recipe</th>
              <th>Predicted</th>
              <th>Measured</th>
              <th>dE00</th>
              <th>Change (L, a, b)</th>
              {spread.size > 0 && <th>Spread between photos (dE00)</th>}
            </tr>
          </thead>
          <tbody>
            {swatchRows.map((r) => (
              <tr key={r.nub}>
                <td>{r.colors}</td>
                <td>{r.label}</td>
                <td>
                  <span
                    className="sw"
                    style={{ background: r.predictedHex }}
                  />{' '}
                  {r.predictedHex}
                </td>
                <td>
                  <span
                    className="sw"
                    style={{ background: r.measuredHex }}
                  />{' '}
                  {r.measuredHex}
                </td>
                <td className={r.de > 8 ? 'bad' : ''}>{r.de.toFixed(1)}</td>
                <td>{r.delta.map((x) => x.toFixed(1)).join(', ')}</td>
                {spread.size > 0 && (
                  <td>{spread.get(r.nub)?.toFixed(1) ?? ''}</td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <h4>3. Apply to the palette</h4>
      <p className="note">
        Records each measured colour as the colour of that recipe (the
        prediction shifts by the same amount at every angle) and solves the
        unlocked palette colours again, so the optimizer picks recipes given
        what was actually printed. The filament optics are not refitted.
      </p>
      {blocked && (
        <div className="note bad" role="alert">
          <p>
            The photo checks found a problem (see the list under the photo).
            Retake the photo, or apply anyway.
          </p>
          <label>
            <input
              type="checkbox"
              checked={photoOk}
              onChange={(e) => setOverride(e.target.checked)}
            />{' '}
            Apply anyway, I know the photo has problems
          </label>
        </div>
      )}
      {!recorded && (
        <label>
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
          />{' '}
          The list of mixes above matches the legend of the swatch I printed
        </label>
      )}
      <div className="actions wrap">
        <button
          disabled={
            swatchRows.length === 0 || !photoOk || !(recorded || confirmed)
          }
          onClick={applySwatch}
        >
          Apply measured colours
        </button>
      </div>
      {msg && <p className="note">{msg}</p>}
    </>
  );
}

const whenText = (r: PrintedSwatch): string =>
  `${r.imported ? 'loaded from a file' : 'downloaded'} ${new Date(r.savedAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}`;
const mixes = (n: number): string => `${n} mix${n === 1 ? '' : 'es'}`;

/**
 * Print the model's palette mixes as cards, photograph them and record the measured colours as corrections.
 * The filament optics are not refitted. A photo is read against a swatch that was exported or loaded
 * (cardPlanStore.ts); the palette's own swatch is only assumed when the user confirms it.
 */
export function SwatchCalibration({
  onClose,
  swatch,
  onApplied,
}: {
  onClose: () => void;
  /** After measured swatch colors were recorded as corrections: the app solves the palette again. */
  onApplied?: () => void;
  /** The palette's swatch when the dialog opened (null: the palette yields none). */
  swatch: SwatchPlan | null;
}) {
  useSyncExternalStore(subscribeTable, getTableEpoch);
  // the set the dialog was opened for: measured colours are recorded only while it is still the active one
  const [swatchTarget] = useState(() => Corr.captureTarget());
  const set = Sets.activeSet();
  const [records, setRecords] = useState(printedSwatches);
  // the saved swatch shown; undefined: the palette's
  const [chosen, setChosen] = useState(
    () => records.find((r) => !changedSlots(r.plan, set).length)?.id,
  );
  const [oneCell, setOneCell] = useState(false);
  const single = swatch?.entries.length === 1 ? swatch : null;
  const current = useMemo(
    () =>
      oneCell && single ? planSwatch(single.entries[0].colors, 1) : swatch,
    [oneCell, single, swatch],
  );
  const currentId = current ? swatchId(current) : undefined;
  const shownId = chosen ?? currentId;
  const record = records.find((r) => r.id === shownId);
  const shown = record?.plan ?? current;
  const changed = shown ? changedSlots(shown, set) : [];
  const readable = !!shown && !changed.length && swatchInTable(shown);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fail = (e: unknown) => setMsg(failureText(e));
  const get3mf = async () => {
    if (!swatch) return;
    setBusy(true);
    setMsg(null);
    try {
      const { bytes } = await buildSwatchPrint(swatch);
      const r = await saveFile('p3c_swatch.3mf', bytes, 'model/3mf');
      recordPrintedSwatch(swatch);
      setRecords(printedSwatches());
      setMsg(r.note ?? `Saved ${r.filename}.`);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  const getMd = async () => {
    if (!swatch) return;
    try {
      const r = await saveFile(
        'p3c_swatch_legend.md',
        swatchLegendMarkdown(swatch),
        'text/markdown',
      );
      setMsg(r.note ?? `Saved ${r.filename}.`);
    } catch (e) {
      fail(e);
    }
  };

  const load = async (file: File | undefined) => {
    if (!file) return;
    try {
      const data = /\.3mf$/i.test(file.name)
        ? new Uint8Array(await file.arrayBuffer())
        : await file.text();
      setChosen(await importSwatchPlan(file.name, data));
      setRecords(printedSwatches());
      setMsg('Loaded the printed swatch from the file.');
    } catch (e) {
      fail(e);
    }
  };

  return (
    <div className="overlay" onClick={busy ? undefined : onClose}>
      <div
        className="dialog cal"
        role="dialog"
        aria-label="Calibrate"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="dhead">
          <h3>Check and refine with a swatch</h3>
          <button className="ghost small" disabled={busy} onClick={onClose}>
            Close
          </button>
        </div>
        <h4>1. Print the swatch of this model's colours</h4>
        <SetNotes />
        {swatch ? (
          <>
            <p className="note" data-testid="swatch-description">
              {mixes(swatch.entries.length)} from your palette, one cell each,
              on {swatch.cards.length} upright card
              {swatch.cards.length === 1 ? '' : 's'} (
              {swatch.cards
                .map(
                  (c) =>
                    `${c.plan.width.toFixed(0)} x ${c.plan.height.toFixed(0)} mm, ${c.plan.cells} cells`,
                )
                .join('; ')}
              ), each on its own black foot, like the calibration card: black
              and white strips between the cells give every cell its own
              references. Print it standing up with your usual filaments and 3+
              walls, then photograph each card below; the measured colours are
              compared with the predictions and can refine the model.
              {swatch.dropped.length > 0 &&
                ` The plate holds ${swatch.capacity} mixes, so ${swatch.dropped.length} smaller colour(s) are not on it.`}{' '}
              Any number of measured mixes is enough: each becomes a correction
              for that exact recipe, and the palette is solved again with it.
            </p>
            <div className="actions wrap">
              <button disabled={busy} onClick={() => void get3mf()}>
                Download card .3mf
              </button>
              <button className="ghost" onClick={() => void getMd()}>
                Download legend .md
              </button>
            </div>
          </>
        ) : (
          <p className="note" data-testid="swatch-none">
            Your palette has no mixes to print right now.
          </p>
        )}
        <h4>2. Photograph and mark</h4>
        <div className="note" data-testid="swatch-source">
          {record ? (
            <p>
              The photo is read as the swatch with{' '}
              {mixes(record.plan.entries.length)}, {whenText(record)}.
            </p>
          ) : null}
          {records.length > 0 && (
            <label>
              Printed swatch{' '}
              <select
                value={shownId ?? ''}
                onChange={(e) =>
                  setChosen(
                    e.target.value === currentId ? undefined : e.target.value,
                  )
                }
              >
                {!shown && <option value="">Choose one</option>}
                {records.map((r) => (
                  <option key={r.id} value={r.id}>
                    {mixes(r.plan.entries.length)}, {whenText(r)}
                    {changedSlots(r.plan, set).length
                      ? ' (other filaments)'
                      : ''}
                  </option>
                ))}
                {current && !records.some((r) => r.id === currentId) && (
                  <option value={currentId}>
                    Another one: assume the palette as it is now
                  </option>
                )}
              </select>
            </label>
          )}
          <div className="actions wrap">
            <label className="ui-btn">
              Load a legend or 3MF
              <input
                type="file"
                accept=".md,.3mf,text/markdown"
                data-testid="swatch-import"
                hidden
                onChange={(e) => {
                  void load(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </label>
          </div>
          {single && !record && (
            <label>
              <input
                type="checkbox"
                checked={oneCell}
                onChange={(e) => {
                  setOneCell(e.target.checked);
                  setChosen(undefined);
                }}
              />{' '}
              My printed card has a single cell between two strips (an older
              download)
            </label>
          )}
        </div>
        {msg && <p className="note">{msg}</p>}
        {shown && changed.length > 0 && (
          <p className="note bad" role="alert" data-testid="swatch-other-set">
            This swatch was printed with other filaments than your slots hold
            now (slot{changed.length === 1 ? '' : 's'}{' '}
            {changed.map((s) => `${s}, now ${slotName(s)}`).join('; ')}), so
            nothing can be recorded from it. Set up the filaments it was printed
            with, or pick another swatch.
          </p>
        )}
        {shown && !changed.length && !readable && (
          <p className="note bad" role="alert">
            Your printer and filament settings cannot make every mix on this
            swatch, so it cannot be read now.
          </p>
        )}
        {shown && readable && (
          <SwatchPhotos
            key={swatchId(shown)}
            swatch={shown}
            recorded={!!record}
            target={swatchTarget}
            onApplied={onApplied}
          />
        )}
      </div>
    </div>
  );
}
