import { calPhotonsOverride, isDebug } from '../lib/debug';
import { defaultWorkerCount } from '../lib/workers';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import './Calibration.css';
import { deltaE00, linToHex, linToLab } from '../lib/color';
import { saveFile } from '../lib/download';
import { CALIBRATED_PHOTONS } from '../lib/lightmodel/bake';
import {
  getTableEpoch,
  predictedLin,
  subscribeTable,
  slotName,
} from '../lib/optimizer';
import {
  buildCardPrint,
  cardLegendMarkdown,
  planCard,
  CARD,
} from '../lib/calibration/card';
import {
  cleanEstimate,
  readingSes,
  runCoverage,
} from '../lib/calibration/cardCoverageRun';
import type { CardCoverage } from '../lib/calibration/cardCoverage';
import {
  recordPrintedCard,
  importCardPlan,
  resolveCardPlan,
} from '../lib/calibration/cardPlanStore';
import {
  acceptedRecipeCells,
  acceptedSet,
  minRecipeCells,
} from '../lib/calibration/cardCells';
import type { MeasuredNub } from '../lib/calibration/measure';
import {
  buildSwatchPrint,
  swatchLegendMarkdown,
  swatchMeasurements,
  type SwatchPlan,
} from '../lib/calibration/swatch';
import * as Corr from '../lib/corrections';
import * as Sets from '../lib/sets';
import {
  LOW_CONTRAST_MESSAGE,
  REQUIRE_PAPER_WHEN_LOW_CONTRAST,
  setNeedsPaper,
} from '../lib/calibration/referenceContrast';
import { PHOTO_PROTOCOL } from '../lib/calibration/photoText';
import {
  calibratedElsewhere,
  setNotes,
  SINGLE_FILAMENT_MESSAGE,
} from '../lib/setNotes';
import { printerComparable, printerKey } from '../lib/printers';
import { CalibrationStatus } from './CalibrationStatus';
import { FilamentChip } from './FilamentStatus';
import { Icon } from './Icon';
import { Stepper } from './Stepper';
import {
  AgreementBar,
  CAL_STEPS,
  CameraPositions,
  CheckRow,
  PHOTO_TIPS,
  PHOTO_WIDE,
  TipTile,
} from './CalibrationSteps';
import { estimateCard } from '../lib/calibration/cardEstimate';
import { filamentCalStates } from '../lib/filamentStatus';
import { PRINT_TOLERANCE_DE } from '../lib/matchLevel';
import { gramsRangeText, timeRangeText } from '../lib/printSummary';
import type { PrintEstimate } from '../lib/printEstimate';
import { CardExample } from './CardMarker';
import { CardPhotos } from './CardPhotos';
import { PlatePhotos } from './PlatePhotos';
import {
  hasBlocking,
  type QualityIssue,
} from '../lib/calibration/photoQuality';
import { buildObservations } from '../lib/calibration/observations';
import { draftReadings } from '../lib/calibration/readings';
import type { DroppedReading } from '../lib/calibration/combine';
import { fitAndBake, type FitSummary } from '../lib/calibration/fit';
import { calibrationInputs, cleanStartModel } from '../lib/calibration/inputs';
import {
  applyCalibration,
  currentCalibration,
  currentModel,
  currentTable,
  getVersion,
  parseCalibration,
  subscribe,
  toFile,
} from '../lib/calibration/store';

function CalibrationDialogInner({
  onClose,
  swatch: swatchProp,
  onApplied,
}: {
  onClose: () => void;
  /** After measured swatch colors were recorded as corrections: the app solves the palette again. */
  onApplied?: () => void;
  /** Project swatch plate (a calibration plate whose nubs are the model's palette mixes). */
  swatch?: SwatchPlan | null;
}) {
  // the printed swatch is fixed for this dialog: solving again after applying must not renumber its nubs
  const [swatch] = useState(swatchProp);
  // the set the swatch was printed for: measured colours are recorded only while it is still the active one
  const [swatchTarget] = useState(() => Corr.captureTarget());
  // the plate depends on the active filament set (table swaps change it)
  const epoch = useSyncExternalStore(subscribeTable, getTableEpoch);
  useSyncExternalStore(Sets.subscribeSetup, Sets.getSetupVersion);
  const statuses = Sets.calibrationStatus();
  // the user calibration is the card (Dec 12); a project swatch is one or more cards of the same kind
  // the card to PRINT is always the current design; a PHOTO is read against the plan of the card that was printed
  // (the newest exported card for these filaments, or the Dec 13 design when the user says the card is older)
  const printPlan = useMemo(
    () => planCard(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [epoch],
  );
  const [earlierDesign, setEarlierDesign] = useState(false);
  const [printedVersion, setPrintedVersion] = useState(0);
  // a plan picked by importing a legend or 3MF from another device, and the user's answer to "which design?"
  const [chosenPlanId, setChosenPlanId] = useState<string>();
  const [designAnswered, setDesignAnswered] = useState(false);
  const resolved = useMemo(
    () => resolveCardPlan(undefined, earlierDesign, undefined, chosenPlanId),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [epoch, earlierDesign, printedVersion, chosenPlanId],
  );
  // never read a photo against a design picked silently when the two designs differ
  const mustChoose =
    !swatch &&
    resolved.source === 'current' &&
    !!resolved.alternative &&
    !designAnswered;
  const importPlan = async (file: File | undefined) => {
    if (!file) return;
    try {
      const data = /\.3mf$/i.test(file.name)
        ? new Uint8Array(await file.arrayBuffer())
        : await file.text();
      const p = await importCardPlan(file.name, data);
      setChosenPlanId(p.planId);
      setEarlierDesign(false);
      setPrintedVersion((v) => v + 1);
      setMsg(`Loaded the card plan ${p.planId} (${p.design}).`);
    } catch (e) {
      fail(e);
    }
  };
  const cardPlan = resolved.plan;
  const plan = cardPlan;
  const [coverage, setCoverage] = useState<CardCoverage | null>(null);
  // plain notes about the set; the low-contrast text has its own paragraph below
  const notes = setNotes(Sets.activeSet(), {
    calibratedOn: printerComparable(Sets.activePrinter())
      ? calibratedElsewhere(statuses, printerKey(Sets.activePrinter()))
      : undefined,
  }).filter((n) => n.id !== 'paper');
  const needsPaper = REQUIRE_PAPER_WHEN_LOW_CONTRAST
    ? setNeedsPaper(Sets.activeSet())
    : false;
  // a swatch is one or more cards, each photographed and marked on its own (local nub numbers, offset to global)
  const pieces = useMemo(() => swatch?.cards ?? [], [swatch]);
  const [cardNubs, setCardNubs] = useState<MeasuredNub[]>([]);
  const cardPhotos = useRef<{
    photos: MeasuredNub[][];
    dropped: readonly DroppedReading[];
  }>({ photos: [], dropped: [] });
  const [cardIssues, setCardIssues] = useState<QualityIssue[]>([]);
  const [spreadBy, setSpreadBy] = useState<Map<number, number>[]>([]);
  const [cardSpread, setCardSpread] = useState<Map<number, number>>(new Map());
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
    if (!swatch) return cardSpread;
    const m = new Map<number, number>();
    pieces.forEach((pc, k) =>
      spreadBy[k]?.forEach((v, i) => m.set(i + pc.offset, v)),
    );
    return m;
  }, [swatch, cardSpread, spreadBy, pieces]);
  const measured = useMemo(
    () => (swatch ? globalMeasured(wallBy) : cardNubs),
    [swatch, wallBy, cardNubs, pieces],
  );
  const wallIssues = useMemo(
    () => (swatch ? globalIssues(wallIssuesBy) : cardIssues),
    [swatch, wallIssuesBy, cardIssues, pieces],
  );
  // photo quality: a blocking issue stops fitting until the user overrides it for exactly these issues
  const [overrideKey, setOverrideKey] = useState('');
  const blockKey = wallIssues
    .filter((i) => i.severity === 'block')
    .map((i) => `${i.code}:${i.nubs.join(',')}`)
    .join(';');
  const blocked = hasBlocking(wallIssues);
  const photoOk = !blocked || overrideKey === blockKey;
  const ver = useSyncExternalStore(subscribe, getVersion);
  // stable reference: a new object each render would re-run the measurements
  const bases = useMemo(() => {
    return calibrationInputs(currentModel(), Sets.activeSet()).bases;
  }, [ver]);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState<'coverage' | 'fit' | 'bake' | null>(null);
  const [frac, setFrac] = useState(0);
  const [summary, setSummary] = useState<FitSummary | null>(null);
  const abort = useRef<AbortController | null>(null);
  const importIn = useRef<HTMLInputElement>(null);

  const fail = (e: unknown) => {
    const er = e as { code?: string; message?: string };
    setMsg(
      er.code === 'declined'
        ? 'Download cancelled.'
        : `Failed: ${er.message ?? String(e)}`,
    );
  };

  // ---- print downloads -----------------------------------------------------------------------
  const get3mf = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const { bytes } = swatch
        ? await buildSwatchPrint(swatch)
        : await buildCardPrint(printPlan);
      if (!swatch) {
        recordPrintedCard(printPlan);
        setPrintedVersion((v) => v + 1);
      }
      const r = await saveFile(
        swatch ? 'p3c_swatch.3mf' : 'p3c_calibration_card.3mf',
        bytes,
        'model/3mf',
      );
      setMsg(r.note ?? `Saved ${r.filename}.`);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };
  const getMd = async () => {
    try {
      // a legend is not a print: only the exported 3MF records the plan as printed
      const r = await saveFile(
        swatch ? 'p3c_swatch_legend.md' : 'p3c_calibration_card_legend.md',
        swatch ? swatchLegendMarkdown(swatch) : cardLegendMarkdown(printPlan),
        'text/markdown',
      );
      setMsg(r.note ?? `Saved ${r.filename}.`);
    } catch (e) {
      fail(e);
    }
  };

  // ---- fit + bake ----------------------------------------------------------------------------
  const workers = defaultWorkerCount();
  const run = useCallback(async () => {
    const fitted = measured.filter((m) => accepted.has(m.index));
    const obs = buildObservations(plan, fitted);
    const lowPhotons = calPhotonsOverride();
    const ac = new AbortController();
    abort.current = ac;
    const ticket = Sets.captureTicket();
    setBusy(true);
    setMsg(null);
    setSummary(null);
    setFrac(0);
    try {
      // coverage first (cardCoverage.ts): only the filaments whose optics the accepted cells determine are fitted
      // and marked calibrated; the others keep their estimate
      setStage('coverage');
      const cov = (
        await runCoverage(
          await cleanEstimate(Sets.activeSet(), ac.signal),
          plan,
          accepted,
          ['limited', 'accepted'],
          ac.signal,
          { relSe: readingSes(measured.filter((m) => accepted.has(m.index))) },
        )
      ).accepted!;
      setCoverage(cov);
      // rule 's5' (research, off by default) frees pair by pair; the legacy rule whole filaments
      const pairs = cov.rule === 's5' ? cov.free : undefined;
      const free = pairs ? [...new Set(pairs.map(([f]) => f))] : cov.calibrated;
      if (!free.length) {
        setMsg(
          'The accepted cells do not determine any filament on their own, so nothing was changed. Photograph the card again.',
        );
        return;
      }
      // the clean estimate, not the last fit (stage 2 plan section 1, R1): a second calibration is path independent
      const start = await cleanStartModel(
        currentModel(),
        Sets.activeSet(),
        free,
        {
          photons: lowPhotons ?? undefined,
          signal: ac.signal,
        },
      );
      // `?calphotons` fixes the photons of every run (a code-path test); otherwise they are planned from the noise target
      const fit = calibrationInputs(start, Sets.activeSet()).fitOptions(
        free,
        lowPhotons,
        pairs,
      );
      const readings = draftReadings({
        plan,
        measured: fitted,
        ...cardPhotos.current,
        start,
        options: fit,
      });
      const res = await fitAndBake(start, obs, currentTable(), {
        fit,
        photons: lowPhotons ?? CALIBRATED_PHOTONS,
        engine90: lowPhotons ? { photons: lowPhotons } : {},
        workers,
        signal: ac.signal,
        onStage: (s) => {
          setStage(s);
          setFrac(0);
        },
        onFit: setFrac,
        onBake: (d, t) => setFrac(d / t),
      });
      setSummary(res.summary);
      // the filaments this fit moved become calibrated in the filament library
      const moved = [...new Set(obs.flatMap((o) => o.slots))].filter((f) =>
        free.includes(f),
      );
      // the fit belongs to the set and printer it started in: a late result is dropped, not applied elsewhere
      const fittedAt = new Date().toISOString();
      await Sets.recordFit(
        res.fit.model,
        moved,
        undefined,
        ticket,
        { fittedAt },
        readings,
      );
      const allDone = Sets.calibrationStatus().every((f) => f.calibrated);
      const applied = await applyCalibration(
        {
          model: res.fit.model,
          table: res.table,
          meta: {
            identity: Sets.setIdentity(),
            printer: printerKey(Sets.activePrinter()),
            ...(allDone
              ? {}
              : {
                  partial: true,
                  calibratedKeys: Sets.calibratedKeys(),
                }),
            fittedAt,
            before: res.summary.before,
            after: res.summary.after,
            nObservations: obs.length,
          },
          roofWeight: currentCalibration()?.roofWeight,
        },
        true,
        ticket.cal,
      );
      if (!applied) throw new Sets.StaleResultError();
      setMsg(
        'Calibration applied. Predictions and previews now use the new table.',
      );
    } catch (e) {
      if ((e as Error).name === 'AbortError')
        setMsg('Cancelled. Nothing was changed.');
      else if (e instanceof Sets.StaleResultError)
        setMsg(
          'The filament set or printer changed during the fit, so its result was discarded. Nothing was changed.',
        );
      else fail(e);
    } finally {
      setBusy(false);
      setStage(null);
      if (abort.current === ac) abort.current = null;
    }
  }, [plan, measured, workers]);

  useEffect(() => () => abort.current?.abort(), []);

  const cal = currentCalibration();
  const unmatched = Sets.unmatchedCalibration();
  const exportCal = async () => {
    if (!cal) return;
    try {
      const r = await saveFile(
        'p3c_calibration.json',
        JSON.stringify(toFile(cal)),
        'application/json',
      );
      setMsg(r.note ?? `Saved ${r.filename}.`);
    } catch (e) {
      fail(e);
    }
  };
  const importCal = async (f: File | undefined) => {
    if (!f) return;
    try {
      const c = parseCalibration(await f.text());
      const r = await Sets.importCalibration(c);
      setMsg(
        `${
          r.tableApplied
            ? 'Calibration imported and applied.'
            : `Calibration imported: ${r.matched} of ${Sets.activeSet().filaments.length} filaments of this set are in the file. The recipe table is baked again for this set from their calibration.`
        }${r.unknownFits ? ' The file is a partial calibration that does not say which filaments it measured, so none of its filaments were marked calibrated.' : ''}`,
      );
    } catch (e) {
      setMsg(`Could not import: ${(e as Error).message}`);
    }
  };

  const swatchRows = swatch ? swatchMeasurements(swatch, measured) : [];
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
  // accepted readings; only the accepted COLOUR cells count toward the minimum (the K and W strips are measured too
  // and are used in the fit, but they are not colour cells)
  const accepted = useMemo(
    () => acceptedSet(measured, wallIssues, overrideKey === blockKey),
    [measured, wallIssues, overrideKey, blockKey],
  );
  const nMeasured = measured.length;
  const nRecipe = acceptedRecipeCells(cardPlan, accepted);
  const minCells = minRecipeCells(cardPlan);
  const enough = nRecipe >= minCells;
  const canFit = enough && !busy && photoOk;
  // the colour cells (the reference strips are measured too, but are not shown as colours read)
  const readCells = measured.filter((m) => m.index < cardPlan.cells);

  // ---- the card flow: four steps (the swatch keeps one page, below) --------------------------
  const [step, setStep] = useState(0);
  const [helpOpen, setHelpOpen] = useState(false);
  const printer = Sets.activePrinter();
  const calStates = filamentCalStates(
    statuses,
    printerComparable(printer) ? printerKey(printer) : undefined,
  );
  // the card print is built once per filament set (the download saves these bytes); its estimate fills the tiles
  const printP = useRef<ReturnType<typeof buildCardPrint> | null>(null);
  const getPrint = () => (printP.current ??= buildCardPrint(printPlan));
  const [estimate, setEstimate] = useState<PrintEstimate | null>(null);
  useEffect(() => {
    printP.current = null;
    if (swatch) return;
    let live = true;
    setEstimate(null);
    getPrint()
      .then(
        (p) => live && setEstimate(estimateCard(p.model, printPlan, printer)),
      )
      .catch(() => live && setEstimate(null));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [printPlan, swatch]);
  const downloadCard = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const { bytes } = await getPrint();
      recordPrintedCard(printPlan);
      setPrintedVersion((v) => v + 1);
      const r = await saveFile('p3c_calibration_card.3mf', bytes, 'model/3mf');
      setMsg(r.note ?? `Saved ${r.filename}.`);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  // agreement of the current predictions with the measured cells, before any fit (median dE00)
  const agreement = useMemo(() => {
    if (swatch || !measured.length) return null;
    const des = measured.map((m) =>
      deltaE00(
        linToLab(m.lin),
        linToLab(predictedLin(plan.nubs[m.index].recipe, 90)),
      ),
    );
    des.sort((a, b) => a - b);
    const k = des.length >> 1;
    return des.length % 2 ? des[k] : (des[k - 1] + des[k]) / 2;
    // the table epoch: a fit changes the predictions
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [swatch, measured, plan, epoch]);
  const spreadMedian = useMemo(() => {
    const v = [...spread.values()].sort((a, b) => a - b);
    return v.length ? v[v.length >> 1] : null;
  }, [spread]);

  const title = swatch
    ? 'Check and refine with a swatch'
    : 'Calibrate for my filaments';
  const filamentHex = (slot: number) =>
    Sets.activeSet().filaments.find((f) => f.slot === slot)?.hex;

  if (swatch)
    return (
      <div className="overlay" onClick={busy ? undefined : onClose}>
        <div
          className="dialog cal"
          role="dialog"
          aria-label="Calibrate"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="dhead">
            <h3>{title}</h3>
            <button className="ghost small" disabled={busy} onClick={onClose}>
              Close
            </button>
          </div>
          <h4>1. Print the swatch of this model's colours</h4>
          <p className="note" data-testid="swatch-description">
            {swatch.entries.length} mixes from your palette, one cell each, on{' '}
            {swatch.cards.length} upright card
            {swatch.cards.length === 1 ? '' : 's'} (
            {swatch.cards
              .map(
                (c) =>
                  `${c.plan.width.toFixed(0)} x ${c.plan.height.toFixed(0)} mm, ${c.plan.cells} cells`,
              )
              .join('; ')}
            ), each on its own black foot, like the calibration card: black and
            white strips between the cells give every cell its own references.
            Print it standing up with your usual filaments and 3+ walls, then
            photograph each card below; the measured colours are compared with
            the predictions and can refine the model.
            {swatch.dropped.length > 0 &&
              ` The plate holds ${swatch.capacity} mixes, so ${swatch.dropped.length} smaller colour(s) are not on it.`}{' '}
            Any number of measured mixes is enough: each becomes a correction
            for that exact recipe, and the palette is solved again with it.
          </p>
          {needsPaper && (
            <p className="note bad" data-testid="low-contrast-note">
              {LOW_CONTRAST_MESSAGE}
            </p>
          )}
          {notes.length > 0 && (
            <div data-testid="set-notes">
              {notes.map((n) => (
                <p
                  key={n.id}
                  className={n.bad ? 'note bad' : 'note'}
                  data-testid={`set-note-${n.id}`}
                >
                  {n.text}
                </p>
              ))}
            </div>
          )}
          <div className="actions wrap">
            <button disabled={busy} onClick={() => void get3mf()}>
              Download card .3mf
            </button>
            <button className="ghost" onClick={() => void getMd()}>
              Download legend .md
            </button>
          </div>
          <h4>2. Photograph and mark</h4>
          <p className="note" data-testid="card-photo-help">
            {pieces.length > 1
              ? 'Take ONE photo per card (each card has its own black and white strips), '
              : 'Take ONE photo of the card '}
            straight on (the camera level with the card, square to it), the card
            filling most of the frame, in diffuse light with no lamp at the
            mirror angle. {PHOTO_PROTOCOL} The card is found automatically; drag
            a corner if the outline is off, or click the four OUTER corners of
            the card yourself: top left, top right, bottom right, bottom left
            (the card itself, not its foot).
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
                  pieces.length > 1
                    ? `Photo of card ${k + 1}`
                    : 'Photo of the card'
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
                  onChange={(e) =>
                    setOverrideKey(e.target.checked ? blockKey : '')
                  }
                />{' '}
                Apply anyway, I know the photo has problems
              </label>
            </div>
          )}
          <div className="actions wrap">
            <button
              disabled={swatchRows.length === 0 || !photoOk}
              onClick={applySwatch}
            >
              Apply measured colours
            </button>
          </div>
          {msg && <p className="note">{msg}</p>}
        </div>
      </div>
    );

  const hasPaperLine = needsPaper ? 'Required for this set.' : undefined;
  return (
    <div className="overlay xd-overlay" onClick={busy ? undefined : onClose}>
      <div
        className="dialog xd calx cal"
        role="dialog"
        aria-modal="true"
        aria-label="Calibrate"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="xd-head">
          <Icon name="aperture" size={20} />
          <h2>{title}</h2>
          <button
            className="ui-btn ghost ui-ibtn"
            aria-label="Help with the photos"
            data-tip="Help: how to photograph the card"
            onClick={() => {
              setHelpOpen(true);
              setStep(1);
            }}
          >
            <Icon name="circle-help" />
          </button>
          <button
            className="ui-btn ghost ui-ibtn"
            aria-label="Close"
            disabled={busy}
            onClick={onClose}
          >
            <Icon name="x" />
          </button>
        </header>
        <Stepper
          steps={CAL_STEPS}
          step={step}
          label="Calibration steps"
          onStep={busy ? undefined : setStep}
        />

        <div className="xd-body">
          {step === 0 && (
            <div className="cal-cols">
              <div>
                <p className="note" data-testid="calibration-summary">
                  {statuses.every((f) => f.calibrated)
                    ? 'Your filament set is already calibrated; calibrate again only to refine it.'
                    : statuses.some((f) => f.calibrated)
                      ? 'Your filament set is partly calibrated; the filaments not yet calibrated use guessed colours.'
                      : 'Your filament set is not calibrated yet.'}
                </p>
                <div className="cal-chips" aria-label="Filaments of the set">
                  {calStates.map((c) => (
                    <FilamentChip
                      key={c.slot}
                      cal={c}
                      filament={
                        { hex: filamentHex(c.slot) } as Parameters<
                          typeof FilamentChip
                        >[0]['filament']
                      }
                    />
                  ))}
                </div>
                {needsPaper && (
                  <p className="note bad" data-testid="low-contrast-note">
                    {LOW_CONTRAST_MESSAGE}
                  </p>
                )}
                {notes.length > 0 && (
                  <div data-testid="set-notes">
                    {notes.map((n) => (
                      <p
                        key={n.id}
                        className={n.bad ? 'note bad' : 'note'}
                        data-testid={`set-note-${n.id}`}
                      >
                        {n.text}
                      </p>
                    ))}
                  </div>
                )}
                <div className="cal-tiles">
                  <div className="tile" data-testid="card-time">
                    <span className="tl">
                      <Icon name="clock" size={14} />
                      Print time
                    </span>
                    <span className="tv">
                      {estimate ? timeRangeText(estimate.seconds) : '…'}
                    </span>
                    <span className="ts">estimate</span>
                  </div>
                  <div className="tile" data-testid="card-grams">
                    <span className="tl">
                      <Icon name="weight" size={14} />
                      Filament
                    </span>
                    <span className="tv">
                      {estimate ? gramsRangeText(estimate.grams) : '…'}
                    </span>
                    <span className="ts">
                      {estimate
                        ? `${estimate.filaments.filter((f) => f.grams > 0).length} spools`
                        : 'estimate'}
                    </span>
                  </div>
                </div>
                <p className="note" data-testid="card-description">
                  One upright card, {printPlan.width.toFixed(0)} x{' '}
                  {printPlan.height.toFixed(0)} mm (
                  {printPlan.footWidth.toFixed(0)} x{' '}
                  {printPlan.footDepth.toFixed(0)} mm on the bed with its black
                  foot): {printPlan.cells} colour cells in {printPlan.rows} rows
                  (each {CARD.cellW} x {CARD.cellH} mm), chosen to pin down how
                  each filament colours and how see-through it is. Between the
                  cells stand black ({CARD.kStripW} mm) and white (
                  {CARD.wStripW} mm) strips, alternating, so every cell has a
                  black strip on one side and a white strip on the other at its
                  own height; the app reads each cell against them, which
                  cancels uneven light. The cells are printed like your models,
                  with the usual walls and sparse infill behind the face (not
                  solid). Print it standing up with your usual filaments and 3+
                  walls.
                </p>
              </div>
              <div className="cal-preview">
                <CardExample plan={printPlan} cur={-1} />
                <button className="ui-btn ghost" onClick={() => void getMd()}>
                  <Icon name="file-text" />
                  Download legend .md
                </button>
              </div>
            </div>
          )}

          {step === 1 && (
            <div className="cal-cols tips">
              <div>
                <div className="cal-tips">
                  {PHOTO_TIPS.map((t) => (
                    <TipTile
                      key={t.id}
                      tip={t}
                      extra={t.id === 'paper' ? hasPaperLine : undefined}
                    />
                  ))}
                </div>
                <div className="cal-tips wide">
                  {PHOTO_WIDE.map((t) => (
                    <TipTile key={t.id} tip={t} />
                  ))}
                </div>
                <details
                  className="cal-help"
                  open={helpOpen}
                  onToggle={(e) => setHelpOpen(e.currentTarget.open)}
                  data-testid="card-photo-help"
                >
                  <summary>Help: the photo instructions in full</summary>
                  <p className="note">
                    Take ONE photo of the card straight on (the camera level
                    with the card, square to it), the card filling most of the
                    frame, in diffuse light: a window on a cloudy day, or a lamp
                    bounced off a white wall, with no lamp at the mirror angle
                    (no reflection of a lamp may show on the card).{' '}
                    {PHOTO_PROTOCOL} In the next step the card is found
                    automatically; if the outline is off, drag a corner, or
                    click the four OUTER corners of the card yourself: top left,
                    top right, bottom right, bottom left (the card itself, not
                    its foot). For a steadier result take several photos from
                    slightly different positions and add each one (the cells are
                    combined).
                  </p>
                </details>
              </div>
              <CameraPositions />
            </div>
          )}

          {/* mounted on every step once reached, so the photos survive going back */}
          <div hidden={step !== 2} data-testid="step-photos">
            {!swatch && (
              <div className="note" data-testid="card-plan-source">
                <p>
                  {resolved.source === 'printed'
                    ? resolved.imported
                      ? `The photo is read against the card plan you imported (plan ${cardPlan.planId}, ${cardPlan.design}).`
                      : `The photo is read against the card you exported on ${new Date(resolved.printedAt ?? 0).toLocaleDateString()} (plan ${cardPlan.planId}, ${cardPlan.design}).`
                    : resolved.source === 'earlier-design'
                      ? `The photo is read against the earlier card design (${cardPlan.design}, plan ${cardPlan.planId}).`
                      : `The photo is read against the current card design (${cardPlan.design}, plan ${cardPlan.planId}).`}
                </p>
                {resolved.unrecorded && (
                  <p data-testid="card-plan-unrecorded">
                    This browser has no record of a card exported for these
                    filaments (a card exported on another device or browser is
                    not known here).{' '}
                    {resolved.alternative
                      ? 'The card design changed over time, so the photo could be of either design: choose the one you printed, or import the plan.'
                      : 'If your card was exported elsewhere, import its plan to be sure the photo is read against the cells that were printed.'}
                  </p>
                )}
                {resolved.unrecorded && (
                  <div className="actions wrap">
                    {resolved.alternative && (
                      <>
                        <button
                          className="ui-btn"
                          data-testid="card-plan-use-current"
                          onClick={() => {
                            setEarlierDesign(false);
                            setDesignAnswered(true);
                          }}
                        >
                          Use the current design
                        </button>
                        <button
                          className="ui-btn"
                          data-testid="card-plan-use-earlier"
                          onClick={() => {
                            setEarlierDesign(true);
                            setDesignAnswered(true);
                          }}
                        >
                          Use the earlier design (Dec 15 and earlier)
                        </button>
                      </>
                    )}
                    <label className="ui-btn ghost">
                      Import card plan
                      <input
                        type="file"
                        accept=".md,.3mf,text/markdown"
                        data-testid="card-plan-import"
                        hidden
                        onChange={(e) => {
                          void importPlan(e.target.files?.[0]);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>
                )}
                {resolved.alternative && !resolved.unrecorded && (
                  <label>
                    <input
                      type="checkbox"
                      checked={earlierDesign}
                      onChange={(e) => setEarlierDesign(e.target.checked)}
                    />{' '}
                    My card was printed before the cells were chosen by material
                    (Dec 15 and earlier)
                  </label>
                )}
              </div>
            )}
            {mustChoose ? (
              <p className="note" data-testid="card-plan-choose">
                Choose the design of your card above before the photo is read.
              </p>
            ) : (
              <CardPhotos
                key={`card-${cardPlan.planId}`}
                plan={cardPlan}
                bases={bases}
                onMeasured={setCardNubs}
                onPhotos={(photos, dropped) => {
                  cardPhotos.current = { photos, dropped };
                }}
                onSpread={setCardSpread}
                onQuality={setCardIssues}
                canvasLabel="Photo of the card"
                aside={
                  <>
                    <h4>What the app read</h4>
                    {readCells.length ? (
                      <ul className="cal-read" aria-label="What the app read">
                        {readCells.map((m) => (
                          <li
                            key={m.index}
                            style={{ background: linToHex(m.lin) }}
                            data-tip={`Cell ${m.index + 1}: ${plan.nubs[m.index].label}, read as ${linToHex(m.lin)}`}
                            aria-label={`Cell ${m.index + 1}, ${linToHex(m.lin)}`}
                          />
                        ))}
                      </ul>
                    ) : (
                      <p className="note">Nothing read yet.</p>
                    )}
                    <p className="note">
                      {readCells.length
                        ? `${readCells.length} cells read (the card has ${cardPlan.cells})${enough ? '' : `; at least ${minCells} accepted colour cells are needed`}.`
                        : `Choose a photo; at least ${minCells} cells must be read.`}
                    </p>
                  </>
                }
              />
            )}
          </div>

          {step === 3 && (
            <div className="cal-cols results">
              <div>
                <h4>Does the prediction match your print?</h4>
                {agreement !== null && (
                  <AgreementBar
                    label={summary ? 'Before the fit' : 'Predicted vs printed'}
                    de={summary ? summary.before : agreement}
                  />
                )}
                {summary && (
                  <AgreementBar label="After the fit" de={summary.after} />
                )}
                <h4>Checks</h4>
                <ul className="cal-checks" aria-label="Checks">
                  <CheckRow state={enough ? 'ok' : 'bad'}>
                    {readCells.length} of {cardPlan.cells} cells read
                    {nRecipe < readCells.length ? `, ${nRecipe} accepted` : ''}
                    {enough ? '' : `; at least ${minCells} are needed to fit`}
                  </CheckRow>
                  {wallIssues.length === 0 && (
                    <CheckRow state="ok">No photo problems found</CheckRow>
                  )}
                  {wallIssues.map((i, k) => (
                    <CheckRow
                      key={`${i.code}-${k}`}
                      state={i.severity === 'block' ? 'bad' : 'warn'}
                      detail={`To fix: ${i.retake}${i.nubs.length ? ` Affected: cell${i.nubs.length > 1 ? 's' : ''} ${i.nubs.map((n) => n + 1).join(', ')}.` : ''}`}
                    >
                      {i.message}
                    </CheckRow>
                  ))}
                  {spreadMedian !== null && (
                    <CheckRow
                      state={spreadMedian <= PRINT_TOLERANCE_DE ? 'ok' : 'warn'}
                    >
                      Photos agree: median spread ΔE00 {spreadMedian.toFixed(1)}
                    </CheckRow>
                  )}
                </ul>
                {blocked && (
                  <div className="note bad" role="alert">
                    <p>
                      The photo checks found a problem that makes the fit
                      unreliable (see the list above). Retake the photo, or fit
                      anyway.
                    </p>
                    <label>
                      <input
                        type="checkbox"
                        checked={photoOk}
                        onChange={(e) =>
                          setOverrideKey(e.target.checked ? blockKey : '')
                        }
                      />{' '}
                      Fit anyway, I know the photo has problems
                    </label>
                  </div>
                )}
                <p className="note">
                  Refits each filament's optics to the {nMeasured} measured
                  cells, then rebakes the whole colour table in background
                  workers ({workers} workers, a minute or two; the fit itself
                  can take a few minutes). Needs at least {minCells} measured
                  cells.
                </p>
                <div className="actions wrap">
                  <button
                    className="ui-btn primary"
                    disabled={!canFit}
                    onClick={() => void run()}
                  >
                    Fit and rebuild table
                  </button>
                  {busy && stage && (
                    <button
                      className="ui-btn"
                      onClick={() => abort.current?.abort()}
                    >
                      Cancel
                    </button>
                  )}
                </div>
                {stage && (
                  <>
                    <p className="note">
                      {stage === 'coverage'
                        ? 'Checking which filaments the cells determine…'
                        : stage === 'fit'
                          ? 'Fitting filament optics…'
                          : 'Rebuilding colour table…'}{' '}
                      {stage === 'coverage' ? '' : `${Math.round(frac * 100)}%`}
                    </p>
                    <div className="bar">
                      <i style={{ width: `${frac * 100}%` }} />
                    </div>
                  </>
                )}
              </div>
              <div>
                <h4>Filaments</h4>
                <CalibrationStatus filaments={statuses} />
                {coverage && (
                  <ul
                    className="cal-checks"
                    aria-label="Coverage"
                    data-testid="coverage-report"
                  >
                    {coverage.materials.map((m) => (
                      <CheckRow
                        key={m.slot}
                        state={m.state === 'calibrated' ? 'ok' : 'warn'}
                        detail={m.reshoot}
                      >
                        {m.name}:{' '}
                        {m.state === 'calibrated'
                          ? 'determined by the card'
                          : 'estimated (the card does not determine it)'}
                        {` (${m.pure} solo, ${m.mixtures} mixture cell${m.mixtures === 1 ? '' : 's'})`}
                      </CheckRow>
                    ))}
                  </ul>
                )}
                {summary && (
                  <table className="legend">
                    <thead>
                      <tr>
                        <th>Filament</th>
                        <th>Cells</th>
                        <th>Median dE00 before</th>
                        <th>after</th>
                      </tr>
                    </thead>
                    <tbody>
                      {summary.perFilament.map((f) => (
                        <tr key={f.filament}>
                          <td>{slotName(f.filament + 1)}</td>
                          <td>{f.n}</td>
                          <td>{f.before.toFixed(1)}</td>
                          <td className={f.after <= f.before ? 'good' : 'bad'}>
                            {f.after.toFixed(1)}
                          </td>
                        </tr>
                      ))}
                      <tr>
                        <td>
                          <b>All</b>
                        </td>
                        <td>{nMeasured}</td>
                        <td>{summary.before.toFixed(1)}</td>
                        <td>{summary.after.toFixed(1)}</td>
                      </tr>
                    </tbody>
                  </table>
                )}
                {measured.length > 0 && (
                  <table className="legend">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Recipe</th>
                        <th>Measured</th>
                        <th>Predicted</th>
                        <th>dE00</th>
                        {spread.size > 0 && (
                          <th>Spread between photos (dE00)</th>
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {measured.map((m) => {
                        const n = plan.nubs[m.index];
                        const pred = predictedLin(n.recipe, 90);
                        const de = deltaE00(linToLab(m.lin), linToLab(pred));
                        return (
                          <tr key={m.index}>
                            <td>{m.index + 1}</td>
                            <td>{n.label}</td>
                            <td>
                              <span
                                className="sw"
                                style={{ background: linToHex(m.lin) }}
                              />{' '}
                              {linToHex(m.lin)}
                            </td>
                            <td>
                              <span
                                className="sw"
                                style={{ background: linToHex(pred) }}
                              />{' '}
                              {linToHex(pred)}
                            </td>
                            <td className={de > 8 ? 'bad' : ''}>
                              {de.toFixed(1)}
                            </td>
                            {spread.size > 0 && (
                              <td>{spread.get(m.index)?.toFixed(1) ?? ''}</td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
                <h4>Active calibration</h4>
                <p className="note">
                  {cal
                    ? `${isDebug() && cal.roofWeight ? `Roof weight ${cal.roofWeight.toFixed(2)}. ` : ''}Custom calibration from ${cal.meta.fittedAt.slice(0, 10)}${cal.meta.after !== undefined ? ` (median dE00 ${cal.meta.before?.toFixed(1)} → ${cal.meta.after.toFixed(1)})` : ''}.`
                    : 'Using the default calibration.'}
                </p>
                <div className="actions wrap">
                  <button
                    className="ui-btn"
                    disabled={!cal || busy}
                    onClick={() => void exportCal()}
                  >
                    Export calibration
                  </button>
                  <button
                    className="ui-btn"
                    disabled={busy}
                    onClick={() => importIn.current?.click()}
                  >
                    Import calibration
                  </button>
                  <button
                    className="ui-btn"
                    disabled={!cal || busy}
                    onClick={() =>
                      void Sets.resetActiveCalibration().then((others) =>
                        setMsg(
                          others.length
                            ? `Reset to the default calibration. These filaments are in ${others.join(', ')} too, so those sets lost their calibration as well.`
                            : 'Reset to the default calibration.',
                        ),
                      )
                    }
                  >
                    Reset to default calibration
                  </button>
                </div>
              </div>
            </div>
          )}
          <input
            ref={importIn}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={(e) => {
              void importCal(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          {unmatched && (
            <p className="note" role="status">
              A saved calibration from{' '}
              {new Date(unmatched.fittedAt).toLocaleDateString()} doesn't match
              these filaments.{' '}
              <button
                className="ui-btn"
                disabled={busy}
                onClick={() =>
                  void Sets.useUnmatchedCalibration()
                    .then(() => setMsg('Saved calibration applied.'))
                    .catch((e) => fail(e))
                }
              >
                Use it anyway
              </button>
            </p>
          )}
          {msg && (
            <p className="note" role="status">
              {msg}
            </p>
          )}
          {isDebug() && <PlatePhotos />}
        </div>

        <footer className="xd-foot">
          {step < 2 ? (
            <button
              className="ui-btn"
              disabled={busy}
              onClick={() => void downloadCard()}
            >
              <Icon name="download" />
              Download card .3mf
            </button>
          ) : (
            <button
              className="ui-btn"
              disabled={busy}
              onClick={() => setStep(step - 1)}
            >
              <Icon name="arrow-left" />
              Back
            </button>
          )}
          <span className="spacer" />
          {step > 0 && step < 2 && (
            <button className="ui-btn" onClick={() => setStep(step - 1)}>
              <Icon name="arrow-left" />
              Back
            </button>
          )}
          {step === 0 && (
            <button
              className="ui-btn primary"
              data-primary
              onClick={() => setStep(1)}
            >
              Next: take photos
              <Icon name="arrow-right" />
            </button>
          )}
          {step === 1 && (
            <button
              className="ui-btn primary"
              data-primary
              onClick={() => setStep(2)}
            >
              Next: upload photos
              <Icon name="arrow-right" />
            </button>
          )}
          {step === 2 && (
            <button
              className="ui-btn primary"
              data-primary
              disabled={!enough}
              data-tip={
                enough
                  ? undefined
                  : `At least ${minCells} cells must be read from a photo first`
              }
              onClick={() => setStep(3)}
            >
              <Icon name="check" />
              Confirm the card, read colours
            </button>
          )}
          {step === 3 && (
            <button className="ui-btn" disabled={busy} onClick={onClose}>
              Done
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}

/** The dialog; a set of one filament has no mixes to calibrate, so it only says so. */
export function CalibrationDialog(props: {
  onClose: () => void;
  swatch?: SwatchPlan | null;
  onApplied?: () => void;
}) {
  useSyncExternalStore(Sets.subscribeSetup, Sets.getSetupVersion);
  if (Sets.activeSet().filaments.length < 2)
    return (
      <div className="overlay" onClick={props.onClose}>
        <div
          className="dialog cal"
          role="dialog"
          aria-label="Calibrate"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="dhead">
            <h3>First-time calibration</h3>
            <button className="ghost small" onClick={props.onClose}>
              Close
            </button>
          </div>
          <p className="note bad" data-testid="set-note-single">
            {SINGLE_FILAMENT_MESSAGE}
          </p>
        </div>
      </div>
    );
  return <CalibrationDialogInner {...props} />;
}
