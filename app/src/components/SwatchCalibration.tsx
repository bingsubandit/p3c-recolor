import { useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import {
  importSwatchPlan,
  printedSwatches,
  recordPrintedSwatch,
  type PrintedSwatch,
} from '../lib/calibration/cardPlanStore';
import type { DroppedReading } from '../lib/calibration/combine';
import type { ShotInput } from '../lib/calibration/photos';
import { saveSwatchReading } from '../lib/calibration/swatchPhotos';
import './Calibration.css';
import type { MeasuredNub } from '../lib/calibration/measure';
import type { QualityIssue } from '../lib/calibration/photoQuality';
import {
  buildSwatchPrint,
  changedSlots,
  planSwatch,
  swatchId,
  swatchInTable,
  swatchMeasurements,
  swatchOrderDoubt,
  swatchNub,
  swatchPlace,
  type SwatchPlan,
} from '../lib/calibration/swatch';
import * as Corr from '../lib/corrections';
import { saveFile } from '../lib/download';
import { getTableEpoch, slotName, subscribeTable } from '../lib/optimizer';
import * as Sets from '../lib/sets';
import { CardExample } from './CardMarker';
import {
  Button,
  Checkbox,
  Dialog,
  Disclosure,
  Field,
  FileButton,
  SelectField,
  Stepper,
  StatusSymbol,
} from '../ui';
import { PhotoGuide } from './CalibrationPanes';
import { CAL_STEPS } from './CalibrationSteps';
import { CardPhotos } from './CardPhotos';
import {
  failureText,
  SetNotes,
  StepFooter,
  useBases,
  usePhotoOverride,
} from './calibrationShared';

/**
 * Photographs of one printed swatch and the corrections read from them: the photo and result steps (remounted for
 * another swatch; the buttons go into the dialog's footer).
 */
function SwatchPhotos({
  swatch,
  recorded,
  target: swatchTarget,
  onApplied,
  step,
  setStep,
  onClose,
  foot,
}: {
  step: number;
  setStep: (i: number) => void;
  onClose: () => void;
  foot: HTMLElement | null;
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
  // what the photos behind the recorded colours are kept from (swatchPhotos.ts)
  const shots = useMemo(
    () => pieces.map(() => ({ current: [] as (ShotInput | undefined)[] })),
    [pieces],
  );
  const dropped = useRef<(readonly DroppedReading[])[]>([]);
  const bases = useBases();
  const [msg, setMsg] = useState<string | null>(null);
  // without a saved swatch the user vouches that the listed mixes are the printed ones
  const [confirmed, setConfirmed] = useState(false);

  const swatchRows = swatchMeasurements(swatch, measured);
  // readings that do not follow the swatch's order: the user says they are right before they are recorded
  const doubt = swatchOrderDoubt(swatch, measured);
  const [vouched, setVouched] = useState<string | null>(null);
  const [applied, setApplied] = useState(false);
  const [hasPhoto, setHasPhoto] = useState(false);
  const readings = swatchRows.map((r) => r.measuredHex).join();
  const doubted = doubt && vouched !== readings;
  const applySwatch = () => {
    const ok = swatchRows.map((r) =>
      Corr.setFromMeasurement(r.key, r.lin, swatchTarget),
    );
    if (ok.includes(false)) {
      setMsg(
        'Filaments changed since this swatch; nothing saved. Open it again.',
      );
      return;
    }
    void saveSwatchReading({
      swatch,
      scale: { whiteBase: bases.whiteBase, blackBase: bases.blackBase },
      shots: shots.map((r) => r.current),
      dropped: dropped.current,
      applied: swatchRows.flatMap((r) => Corr.linkOf(r.key) ?? []),
    });
    setMsg(
      `${swatchRows.length} colour${swatchRows.length === 1 ? '' : 's'} recorded; palette updated.`,
    );
    setApplied(true);
    onApplied?.();
  };
  const guide = pieces[0] && <PhotoGuide plan={pieces[0].plan} />;
  const footer = (
    <StepFooter back={() => setStep(step - 1)}>
      {step === 1 ? (
        <Button
          variant="main"
          disabled={swatchRows.length === 0 || !photoOk}
          onClick={() => setStep(2)}
        >
          Next
        </Button>
      ) : applied ? (
        <Button variant="main" onClick={onClose}>
          Done
        </Button>
      ) : (
        <Button
          variant="main"
          disabled={
            swatchRows.length === 0 ||
            doubted ||
            !photoOk ||
            !(recorded || confirmed)
          }
          onClick={applySwatch}
        >
          Apply measured colours
        </Button>
      )}
    </StepFooter>
  );

  return (
    <>
      {foot && step > 0 && createPortal(footer, foot)}
      {/* mounted on every step, so the photos survive going back and forth */}
      <div hidden={step !== 1} className="ca-photo">
        {!recorded && (
          <div data-testid="swatch-unsaved">
            <p className="note">Are these the mixes on your card?</p>
            <div className="ca-scroll">
              <table
                className="legend"
                aria-label="Mixes assumed on the swatch"
              >
                <thead>
                  <tr>
                    <th>Position</th>
                    <th>Palette colour</th>
                    <th>Mix</th>
                  </tr>
                </thead>
                <tbody>
                  {swatch.entries.map((e) => (
                    <tr key={e.nub}>
                      <td>{swatchPlace(swatch, e)}</td>
                      <td>{e.colors.map((c) => c.target).join(', ')}</td>
                      <td>{swatchNub(swatch, e.nub)!.nub.label}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
        {pieces.map((pc, k) => (
          <div key={`card-${k}`} className="ca-photo">
            {pieces.length > 1 && (
              <h5>
                Card {k + 1} of {pieces.length}: {pc.plan.cells} patches
              </h5>
            )}
            <div className="ca-card">
              <CardExample plan={pc.plan} cur={-1} />
            </div>
            <CardPhotos
              key={`card-${k}-${pc.plan.nubs.length}`}
              plan={pc.plan}
              bases={bases}
              onMeasured={setAt(setWallBy, k)}
              onSpread={setAt(setSpreadBy, k)}
              shots={shots[k]}
              onPhotos={(_, d) => {
                dropped.current[k] = d;
              }}
              onQuality={setAt(setWallIssuesBy, k)}
              intro={k === 0 ? guide : <></>}
              onHasPhoto={(has) => {
                if (has) setHasPhoto(true);
              }}
              canvasLabel={
                pieces.length > 1
                  ? `Photo of card ${k + 1}`
                  : 'Photo of the card'
              }
            />
          </div>
        ))}
        {blocked && (
          <div className="note bad" role="alert">
            <p>Photo problem: retake if you can.</p>
            <Checkbox
              checked={photoOk}
              onChange={(e) => setOverride(e.target.checked)}
            >
              Use it anyway
            </Checkbox>
          </div>
        )}
        <p className="note">
          Photos are not uploaded. A small picture of the card is saved with
          your setup.
        </p>
        {hasPhoto && <Disclosure title="Photo tips">{guide}</Disclosure>}
      </div>
      <div hidden={step !== 2} className="ca-result">
        {swatchRows.length > 0 && (
          <div className="ca-scroll">
            <table className="legend" aria-label="Swatch measurements">
              <thead>
                <tr>
                  <th>Colour</th>
                  <th>Mix</th>
                  <th>Preview</th>
                  <th>Your print</th>
                  <th>Difference</th>
                  {spread.size > 0 && <th>Between photos</th>}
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
                    {spread.size > 0 && (
                      <td>{spread.get(r.nub)?.toFixed(1) ?? ''}</td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {doubt && (
          <div className="note bad" role="alert" data-testid="swatch-doubt">
            <p>
              <StatusSymbol kind="warn" /> Colours do not match this swatch.
              Right swatch, 1 on the first patch?
            </p>
            <Checkbox
              checked={vouched === readings}
              onChange={(e) => setVouched(e.target.checked ? readings : null)}
            >
              The patches are right, use them
            </Checkbox>
          </div>
        )}
        {!recorded && (
          <Checkbox
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
          >
            These are the mixes on my card
          </Checkbox>
        )}
        <p className="note">Colours you have not kept get new mixes.</p>
        {msg && (
          <p className="note" role="status">
            {msg}
          </p>
        )}
      </div>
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
  // "Photograph a printed swatch" opens on the photo
  const [step, setStep] = useState(1);
  const [foot, setFoot] = useState<HTMLDivElement | null>(null);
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
      setMsg(r.note ?? `Saved ${r.filename}. Print it, then come back.`);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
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
      setMsg('Swatch loaded.');
    } catch (e) {
      fail(e);
    }
  };

  const choices = records.length
    ? records.length +
      (current && !records.some((r) => r.id === currentId) ? 1 : 0) +
      (shown ? 0 : 1)
    : 0;

  const go = (i: number) => {
    setMsg(null);
    setStep(i);
  };
  const photos = shown && readable;
  return (
    <Dialog
      title="Calibrate"
      head={<h2>Swatch check</h2>}
      className="ca cal"
      closeOnScrim={!busy}
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          <div className="ca-contents" ref={setFoot} />
          {step === 0 ? (
            <StepFooter>
              <Button variant="main" onClick={() => go(1)}>
                Next
              </Button>
            </StepFooter>
          ) : (
            !photos && (
              <StepFooter back={() => go(0)}>
                <Button variant="main" disabled>
                  Next
                </Button>
              </StepFooter>
            )
          )}
        </>
      }
    >
      <Stepper
        steps={CAL_STEPS}
        step={step}
        label="Calibration steps"
        onStep={busy ? undefined : go}
      />
      {step === 0 &&
        (swatch ? (
          <>
            <div data-testid="swatch-description">
              <p>
                {mixes(swatch.entries.length)} on {swatch.cards.length} upright
                card{swatch.cards.length === 1 ? '' : 's'} (
                {swatch.cards
                  .map(
                    (c) =>
                      `${c.plan.width.toFixed(0)} x ${c.plan.height.toFixed(0)} mm`,
                  )
                  .join(', ')}
                ). Same filaments, 3+ walls.
              </p>
              {swatch.dropped.length > 0 && (
                <p>
                  The {swatch.dropped.length} smallest colour
                  {swatch.dropped.length === 1 ? ' does' : 's do'} not fit.
                </p>
              )}
            </div>
            {swatch.cards.map((c, k) => (
              <div key={k} className="ca-card">
                <CardExample plan={c.plan} cur={-1} corners={false} />
              </div>
            ))}
            <div className="ca-row ca-center">
              <Button
                icon="download"
                disabled={busy}
                onClick={() => void get3mf()}
              >
                Download card
              </Button>
            </div>
            <SetNotes />
          </>
        ) : (
          <p data-testid="swatch-none">Your palette has no mixes to print.</p>
        ))}
      <div
        hidden={step !== 1}
        className="ca-source"
        data-testid="swatch-source"
      >
        {record ? (
          <p>
            Swatch with {mixes(record.plan.entries.length)}, {whenText(record)}.
          </p>
        ) : null}
        {choices > 1 && (
          <Field inline label="Printed swatch">
            <SelectField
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
                  {changedSlots(r.plan, set).length ? ' (other filaments)' : ''}
                </option>
              ))}
              {current && !records.some((r) => r.id === currentId) && (
                <option value={currentId}>
                  Another one: use my palette as it is now
                </option>
              )}
            </SelectField>
          </Field>
        )}
        <div className="ca-row ca-end">
          <FileButton
            accept=".3mf,.md,text/markdown"
            data-testid="swatch-import"
            title="Load the 3MF of the swatch you printed"
            onChange={(e) => {
              void load(e.target.files?.[0]);
              e.target.value = '';
            }}
          >
            Other card
          </FileButton>
        </div>
        {single && !record && (
          <Checkbox
            checked={oneCell}
            onChange={(e) => {
              setOneCell(e.target.checked);
              setChosen(undefined);
            }}
          >
            Older card with only one patch
          </Checkbox>
        )}
      </div>
      {step === 1 && !shown && (
        <p className="note">No swatch yet: print one first.</p>
      )}
      {step > 0 && shown && changed.length > 0 && (
        <p className="note bad" role="alert" data-testid="swatch-other-set">
          Printed with other filaments (slot
          {changed.length === 1 ? '' : 's'}{' '}
          {changed.map((s) => `${s}, now ${slotName(s)}`).join('; ')}). Load
          those, or pick another swatch.
        </p>
      )}
      {step > 0 && shown && !changed.length && !readable && (
        <p className="note bad" role="alert">
          Current settings cannot make every mix on this swatch.
        </p>
      )}
      {photos && (
        <SwatchPhotos
          key={swatchId(shown)}
          swatch={shown}
          recorded={!!record}
          target={swatchTarget}
          onApplied={onApplied}
          step={step}
          setStep={go}
          onClose={onClose}
          foot={foot}
        />
      )}
      {msg && step < 2 && (
        <p className="note" role="status">
          {msg}
        </p>
      )}
    </Dialog>
  );
}
