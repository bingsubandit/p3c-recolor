import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import './Calibration.css';
import {
  buildCardPrint,
  cardLegendMarkdown,
  planCard,
} from '../lib/calibration/card';
import {
  acceptedRecipeCells,
  acceptedSet,
  minRecipeCells,
} from '../lib/calibration/cardCells';
import type { CardCoverage } from '../lib/calibration/cardCoverage';
import { estimateCard } from '../lib/calibration/cardEstimate';
import {
  importCardPlan,
  recordPrintedCard,
  resolveCardPlan,
} from '../lib/calibration/cardPlanStore';
import type { DroppedReading } from '../lib/calibration/combine';
import type { FitSummary } from '../lib/calibration/fit';
import type { MeasuredNub } from '../lib/calibration/measure';
import type { QualityIssue } from '../lib/calibration/photoQuality';
import {
  runCalibration,
  type CalibrationStage,
} from '../lib/calibration/runCalibration';
import type { SwatchPlan } from '../lib/calibration/swatch';
import { deltaE00, linToHex, linToLab } from '../lib/color';
import { calPhotonsOverride, isDebug } from '../lib/debug';
import { saveFile } from '../lib/download';
import { PRINT_TOLERANCE_DE } from '../lib/matchLevel';
import { getTableEpoch, predictedLin, subscribeTable } from '../lib/optimizer';
import type { PrintEstimate } from '../lib/printEstimate';
import { SINGLE_FILAMENT_MESSAGE } from '../lib/setNotes';
import * as Sets from '../lib/sets';
import { defaultWorkerCount } from '../lib/workers';
import { CalibrationStatus } from './CalibrationStatus';
import {
  CardPlanSource,
  CardPrintPane,
  PhotoTipsPane,
} from './CalibrationPanes';
import {
  ActiveCalibration,
  CoverageList,
  FitSummaryTable,
  MeasuredTable,
  UnmatchedCalibration,
  useCalibrationImport,
} from './CalibrationResults';
import { AgreementBar, CAL_STEPS, CheckRow } from './CalibrationSteps';
import { failureText, useBases, usePhotoOverride } from './calibrationShared';
import { CardPhotos } from './CardPhotos';
import { Icon } from './Icon';
import { PlatePhotos } from './PlatePhotos';
import { Stepper } from './Stepper';
import { SwatchCalibration } from './SwatchCalibration';

function CardCalibration({ onClose }: { onClose: () => void }) {
  // the plate depends on the active filament set (table swaps change it)
  const epoch = useSyncExternalStore(subscribeTable, getTableEpoch);
  useSyncExternalStore(Sets.subscribeSetup, Sets.getSetupVersion);
  const statuses = Sets.calibrationStatus();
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
    resolved.source === 'current' && !!resolved.alternative && !designAnswered;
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
  const [measured, setMeasured] = useState<MeasuredNub[]>([]);
  const cardPhotos = useRef<{
    photos: MeasuredNub[][];
    dropped: readonly DroppedReading[];
  }>({ photos: [], dropped: [] });
  const [wallIssues, setWallIssues] = useState<QualityIssue[]>([]);
  const [spread, setSpread] = useState<Map<number, number>>(new Map());
  const { blocked, overridden, photoOk, setOverride } =
    usePhotoOverride(wallIssues);
  const bases = useBases();
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState<CalibrationStage | null>(null);
  const [frac, setFrac] = useState(0);
  const [summary, setSummary] = useState<FitSummary | null>(null);
  const abort = useRef<AbortController | null>(null);

  const fail = (e: unknown) => setMsg(failureText(e));
  const calImport = useCalibrationImport(setMsg);

  const getMd = async () => {
    try {
      // a legend is not a print: only the exported 3MF records the plan as printed
      const r = await saveFile(
        'p3c_calibration_card_legend.md',
        cardLegendMarkdown(printPlan),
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
    const ac = new AbortController();
    abort.current = ac;
    setBusy(true);
    setMsg(null);
    setSummary(null);
    setFrac(0);
    try {
      const outcome = await runCalibration({
        plan,
        measured,
        accepted,
        cardPhotos: cardPhotos.current,
        photons: calPhotonsOverride(),
        workers,
        signal: ac.signal,
        onProgress: (s, f) => {
          setStage(s);
          setFrac(f);
        },
        onCoverage: setCoverage,
        onSummary: setSummary,
      });
      setMsg(
        outcome === 'undetermined'
          ? 'The accepted cells do not determine any filament on their own, so nothing was changed. Photograph the card again.'
          : 'Calibration applied. Predictions and previews now use the new table.',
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

  // accepted readings; only the accepted COLOUR cells count toward the minimum (the K and W strips are measured too
  // and are used in the fit, but they are not colour cells)
  const accepted = useMemo(
    () => acceptedSet(measured, wallIssues, overridden),
    [measured, wallIssues, overridden],
  );
  const nMeasured = measured.length;
  const nRecipe = acceptedRecipeCells(cardPlan, accepted);
  const minCells = minRecipeCells(cardPlan);
  const enough = nRecipe >= minCells;
  const canFit = enough && !busy && photoOk;
  // the colour cells (the reference strips are measured too, but are not shown as colours read)
  const readCells = measured.filter((m) => m.index < cardPlan.cells);

  // ---- the card flow: four steps --------------------------------------------------------------
  const [step, setStep] = useState(0);
  const [helpOpen, setHelpOpen] = useState(false);
  const printer = Sets.activePrinter();
  // the card print is built once per filament set (the download saves these bytes); its estimate fills the tiles
  const printP = useRef<ReturnType<typeof buildCardPrint> | null>(null);
  const getPrint = () => (printP.current ??= buildCardPrint(printPlan));
  const [estimate, setEstimate] = useState<PrintEstimate | null>(null);
  useEffect(() => {
    printP.current = null;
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
  }, [printPlan]);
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
    if (!measured.length) return null;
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
  }, [measured, plan, epoch]);
  const spreadMedian = useMemo(() => {
    const v = [...spread.values()].sort((a, b) => a - b);
    return v.length ? v[v.length >> 1] : null;
  }, [spread]);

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
          <h2>Calibrate for my filaments</h2>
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
            <CardPrintPane
              printPlan={printPlan}
              estimate={estimate}
              onLegend={() => void getMd()}
            />
          )}

          {step === 1 && (
            <PhotoTipsPane helpOpen={helpOpen} onHelpToggle={setHelpOpen} />
          )}

          {/* mounted on every step once reached, so the photos survive going back */}
          <div hidden={step !== 2} data-testid="step-photos">
            <CardPlanSource
              resolved={resolved}
              earlierDesign={earlierDesign}
              onEarlierDesign={setEarlierDesign}
              onAnswered={() => setDesignAnswered(true)}
              onImport={(f) => void importPlan(f)}
            />
            {mustChoose ? (
              <p className="note" data-testid="card-plan-choose">
                Choose the design of your card above before the photo is read.
              </p>
            ) : (
              <CardPhotos
                key={`card-${cardPlan.planId}`}
                plan={cardPlan}
                bases={bases}
                onMeasured={setMeasured}
                onPhotos={(photos, dropped) => {
                  cardPhotos.current = { photos, dropped };
                }}
                onSpread={setSpread}
                onQuality={setWallIssues}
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
                        onChange={(e) => setOverride(e.target.checked)}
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
                {coverage && <CoverageList coverage={coverage} />}
                {summary && (
                  <FitSummaryTable summary={summary} nMeasured={nMeasured} />
                )}
                {measured.length > 0 && (
                  <MeasuredTable
                    plan={plan}
                    measured={measured}
                    spread={spread}
                  />
                )}
                <ActiveCalibration
                  busy={busy}
                  onMessage={setMsg}
                  onImport={calImport.choose}
                />
              </div>
            </div>
          )}
          {calImport.input}
          <UnmatchedCalibration busy={busy} onMessage={setMsg} />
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
  return <CalibrationFlow {...props} />;
}

function CalibrationFlow({
  onClose,
  swatch: swatchProp,
  onApplied,
}: Parameters<typeof CalibrationDialog>[0]) {
  // the printed swatch is fixed for this dialog: solving again after applying must not renumber its nubs
  const [swatch] = useState(swatchProp);
  return swatch ? (
    <SwatchCalibration
      swatch={swatch}
      onClose={onClose}
      onApplied={onApplied}
    />
  ) : (
    <CardCalibration onClose={onClose} />
  );
}
