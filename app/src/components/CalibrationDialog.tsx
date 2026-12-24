import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import './Calibration.css';
import '../styles/calibrate.css';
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
  CalSpools,
  CardPlanSource,
  CardPrintPane,
  PhotoGuide,
  PhotoHelp,
} from './CalibrationPanes';
import {
  CoverageList,
  FitSummaryTable,
  MeasuredTable,
  UnmatchedCalibration,
} from './CalibrationResults';
import { AgreementBar, CAL_STEPS, CheckRow } from './CalibrationSteps';
import { failureText, useBases, usePhotoOverride } from './calibrationShared';
import { CardPhotos } from './CardPhotos';
import { PlatePhotos } from './PlatePhotos';
import { SwatchCalibration } from './SwatchCalibration';
import {
  Button,
  Checkbox,
  Dialog,
  Disclosure,
  Divider,
  Icon,
  LinkButton,
  Message,
  type MessageKind,
  Meter,
  Stepper,
  StatusSymbol,
} from '../ui';

interface CalibrationProps {
  onClose: () => void;
  /** open Setup, where saved files are loaded */
  onOpenSetup?: () => void;
  /** save the setup file (with this calibration in it) */
  onSaveSetup?: () => void;
}

function CardCalibration({
  onClose,
  onOpenSetup,
  onSaveSetup,
}: CalibrationProps) {
  // the plate depends on the active filament set (table swaps change it)
  const epoch = useSyncExternalStore(subscribeTable, getTableEpoch);
  useSyncExternalStore(Sets.subscribeSetup, Sets.getSetupVersion);
  const statuses = Sets.calibrationStatus();
  // the card to PRINT is always the current design; a PHOTO is read against the plan of the card that was printed
  // (the newest exported card for these filaments, or the Dec 13 design when the user says the card is older)
  const printPlan = useMemo(() => planCard(), [epoch]);
  const [earlierDesign, setEarlierDesign] = useState(false);
  const [printedVersion, setPrintedVersion] = useState(0);
  // a plan picked by importing a legend or 3MF from another device, and the user's answer to "which design?"
  const [chosenPlanId, setChosenPlanId] = useState<string>();
  const [designAnswered, setDesignAnswered] = useState(false);
  const resolved = useMemo(
    () => resolveCardPlan(undefined, earlierDesign, undefined, chosenPlanId),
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
      say(
        'done',
        `Loaded the printed card from the file${isDebug() ? ` (plan ${p.planId}, ${p.design})` : ''}.`,
      );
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
  const [msg, setMsg] = useState<{ kind: MessageKind; text: string } | null>(
    null,
  );
  const say = (kind: MessageKind, text: string) => setMsg({ kind, text });
  const [applied, setApplied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState<CalibrationStage | null>(null);
  const [frac, setFrac] = useState(0);
  const [summary, setSummary] = useState<FitSummary | null>(null);
  const abort = useRef<AbortController | null>(null);

  const fail = (e: unknown) => say('error', failureText(e));

  const getMd = async () => {
    try {
      // a legend is not a print: only the exported 3MF records the plan as printed
      const r = await saveFile(
        'p3c_calibration_card_legend.md',
        cardLegendMarkdown(printPlan),
        'text/markdown',
      );
      say('done', r.note ?? `Saved ${r.filename}.`);
    } catch (e) {
      fail(e);
    }
  };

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
  // the colour cells (the reference strips are measured too, but are not shown as colours read)
  const readCells = measured.filter((m) => m.index < cardPlan.cells);

  // ---- fit + bake ----------------------------------------------------------------------------
  const workers = defaultWorkerCount();
  // a plain function: each render's button runs with that render's cells, the ones the dialog shows
  const run = async () => {
    const ac = new AbortController();
    abort.current = ac;
    setBusy(true);
    setMsg(null);
    setSummary(null);
    setApplied(false);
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
      setApplied(outcome !== 'undetermined');
      if (outcome === 'undetermined')
        say(
          'warn',
          'These patches do not determine any filament on their own. Photograph the card again.',
        );
    } catch (e) {
      if ((e as Error).name === 'AbortError')
        say('warn', 'Cancelled. Nothing was changed.');
      else if (e instanceof Sets.StaleResultError)
        say(
          'warn',
          'The filament set or printer changed meanwhile. Nothing was changed.',
        );
      else fail(e);
    } finally {
      setBusy(false);
      setStage(null);
      if (abort.current === ac) abort.current = null;
    }
  };

  useEffect(() => () => abort.current?.abort(), []);

  // ---- the card flow: print, photo, result ----------------------------------------------------
  // a card that was downloaded and has not been calibrated since waits for its photo: printing takes hours
  const printedAt =
    resolved.source === 'printed' && !resolved.imported
      ? resolved.printedAt
      : undefined;
  const [step, showStep] = useState(() =>
    printedAt !== undefined &&
    !statuses.every(
      (f) =>
        f.calibrated && Date.parse(f.fittedAt ?? '') > Date.parse(printedAt),
    )
      ? 1
      : 0,
  );
  // a message belongs to the step it came up on
  const setStep = (i: number) => {
    setMsg(null);
    showStep(i);
  };
  const [downloaded, setDownloaded] = useState(false);
  const [hasPhoto, setHasPhoto] = useState(false);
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
  }, [printPlan]);
  const downloadCard = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const { bytes } = await getPrint();
      recordPrintedCard(printPlan);
      setPrintedVersion((v) => v + 1);
      const r = await saveFile('p3c_calibration_card.3mf', bytes, 'model/3mf');
      say('done', r.note ?? `Saved ${r.filename}.`);
      setDownloaded(true);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  // agreement of the current predictions with the measured patches, before any fit (median dE00)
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
  }, [measured, plan, epoch]);
  const spreadMedian = useMemo(() => {
    const v = [...spread.values()].sort((a, b) => a - b);
    return v.length ? v[v.length >> 1] : null;
  }, [spread]);

  const calibrated = statuses.filter((f) => f.calibrated).length;
  const undetermined =
    coverage?.materials.filter((m) => m.state !== 'calibrated') ?? [];
  const stageText =
    stage === 'coverage'
      ? 'Checking the patches'
      : stage === 'fit'
        ? 'Working out your filaments'
        : 'Updating the colours';

  const footer =
    step === 0 ? (
      <>
        {!downloaded && (
          <Button onClick={() => setStep(1)}>Already printed</Button>
        )}
        <Button
          variant={downloaded ? 'plain' : 'main'}
          icon="download"
          disabled={busy}
          onClick={() => void downloadCard()}
        >
          Download card
        </Button>
        {downloaded && (
          <Button variant="main" icon="camera" onClick={() => setStep(1)}>
            Add the photo
          </Button>
        )}
      </>
    ) : step === 1 ? (
      <>
        <Button icon="arrow-left" onClick={() => setStep(0)}>
          Back
        </Button>
        <Button
          variant="main"
          icon="check"
          disabled={!enough || !photoOk || busy}
          onClick={() => {
            setStep(2);
            void run();
          }}
        >
          Use these colours
        </Button>
      </>
    ) : busy ? (
      <Button onClick={() => abort.current?.abort()}>Cancel</Button>
    ) : applied ? (
      <>
        {onSaveSetup && (
          <Button icon="download" onClick={onSaveSetup}>
            Save setup file
          </Button>
        )}
        <Button variant="main" onClick={onClose}>
          Done
        </Button>
      </>
    ) : (
      <>
        <Button icon="arrow-left" onClick={() => setStep(1)}>
          Back
        </Button>
        <Button onClick={onClose}>Done</Button>
      </>
    );

  return (
    <Dialog
      title="Calibrate"
      className="ca cal"
      closeOnScrim={!busy}
      onClose={busy ? () => {} : onClose}
      footer={footer}
    >
      <Stepper
        steps={CAL_STEPS}
        step={step}
        label="Calibration steps"
        onStep={busy ? undefined : setStep}
      />

      {step === 0 && (
        <>
          <h3>Print this card</h3>
          {downloaded && (
            <Message kind="done">
              Print it, then come back: your place is kept.
            </Message>
          )}
          <CardPrintPane
            printPlan={printPlan}
            estimate={estimate}
            onLegend={() => void getMd()}
          />
          {onOpenSetup && (
            <p>
              Have a calibration file?{' '}
              <LinkButton onClick={onOpenSetup}>Load it in Setup</LinkButton>
            </p>
          )}
        </>
      )}

      {/* mounted on every step, so the photos survive going back */}
      <div hidden={step !== 1} className="ca-photo" data-testid="step-photos">
        <h3>Photograph the card</h3>
        <CardPlanSource
          resolved={resolved}
          earlierDesign={earlierDesign}
          onEarlierDesign={setEarlierDesign}
          onAnswered={() => setDesignAnswered(true)}
          onImport={(f) => void importPlan(f)}
        />
        {mustChoose ? (
          <>
            <p data-testid="card-plan-choose">
              Choose the design of your card above before the photo is read.
            </p>
            <PhotoGuide plan={cardPlan} />
          </>
        ) : (
          <CardPhotos
            key={`card-${cardPlan.planId}`}
            plan={cardPlan}
            bases={bases}
            intro={<PhotoGuide plan={cardPlan} />}
            onHasPhoto={setHasPhoto}
            onMeasured={setMeasured}
            onPhotos={(photos, dropped) => {
              cardPhotos.current = { photos, dropped };
            }}
            onSpread={setSpread}
            onQuality={setWallIssues}
            canvasLabel="Photo of the card"
            aside={
              blocked && !photoOk && !readCells.length ? null : (
                <>
                  <h4>What the app read</h4>
                  {readCells.length > 0 && (
                    <ul className="cal-read" aria-label="What the app read">
                      {readCells.map((m) => (
                        <li
                          key={m.index}
                          style={{ background: linToHex(m.lin) }}
                          data-tip={`Patch ${m.index + 1}: ${plan.nubs[m.index].label}, read as ${linToHex(m.lin)}`}
                          aria-label={`Patch ${m.index + 1}, ${linToHex(m.lin)}`}
                        />
                      ))}
                    </ul>
                  )}
                  <p role="status">
                    {readCells.length
                      ? `${readCells.length} patches read (the card has ${cardPlan.cells})${enough ? '' : `; at least ${minCells} accepted colour patches are needed`}.`
                      : `Choose a photo; at least ${minCells} patches must be read.`}
                  </p>
                  {spreadMedian !== null && (
                    <p>
                      <StatusSymbol
                        kind={
                          spreadMedian <= PRINT_TOLERANCE_DE ? 'done' : 'warn'
                        }
                        tone={
                          spreadMedian <= PRINT_TOLERANCE_DE ? 'ok' : 'warn'
                        }
                      />{' '}
                      Photos agree: median spread ΔE00 {spreadMedian.toFixed(1)}
                    </p>
                  )}
                </>
              )
            }
          />
        )}
        {blocked && readCells.length > 0 && (
          <Checkbox
            checked={photoOk}
            onChange={(e) => setOverride(e.target.checked)}
          >
            Use it anyway, I know the photo has problems
          </Checkbox>
        )}
        {hasPhoto ? (
          <Disclosure title="Photo tips">
            <PhotoGuide plan={cardPlan} />
            <PhotoHelp />
          </Disclosure>
        ) : (
          <PhotoHelp />
        )}
      </div>

      {step === 2 && (
        <div className="ca-result">
          {busy ? (
            <div role="status" className="ca-working">
              <StatusSymbol kind="working" size={32} />
              <p>
                {stageText}
                {stage && stage !== 'coverage' && ` ${Math.round(frac * 100)}%`}
              </p>
              <progress value={frac} max={1} />
            </div>
          ) : (
            <h3>
              <StatusSymbol
                kind={applied ? 'done' : 'warn'}
                tone={applied ? 'ok' : 'warn'}
                size={24}
              />{' '}
              {!applied
                ? 'Not calibrated: nothing changed'
                : calibrated === statuses.length
                  ? 'Calibrated'
                  : `Partly calibrated: ${calibrated} of ${statuses.length} filaments`}
            </h3>
          )}
          {applied && summary && (
            <div className="ca-beforeafter">
              <div>
                <span>Before</span>
                <Meter de={summary.before} withLabel />
              </div>
              <Icon name="arrow-right" />
              <div>
                <span>Now</span>
                <Meter de={summary.after} withLabel />
              </div>
            </div>
          )}
          {applied && (
            <>
              <p role="status">Calibration applied. The preview uses it now.</p>
              <CalSpools quiet />
            </>
          )}
          {undetermined.map((m) => (
            <Disclosure
              key={m.slot}
              tone="warn"
              title={`${m.name} is still an estimate`}
            >
              <p>{m.reshoot}</p>
            </Disclosure>
          ))}
          {!busy && measured.length > 0 && (
            <>
              <Divider />
              <Disclosure title="Numbers">
                <ul className="cal-checks" aria-label="Checks">
                  <CheckRow state={enough ? 'ok' : 'bad'}>
                    {readCells.length} of {cardPlan.cells} patches read
                    {nRecipe < readCells.length ? `, ${nRecipe} accepted` : ''}
                  </CheckRow>
                  {wallIssues.length === 0 && (
                    <CheckRow state="ok">No photo problems found</CheckRow>
                  )}
                  {wallIssues.map((i, k) => (
                    <CheckRow
                      key={`${i.code}-${k}`}
                      state={i.severity === 'block' ? 'bad' : 'warn'}
                      detail={`To fix: ${i.retake}${i.nubs.length ? ` Affected: patch${i.nubs.length > 1 ? 'es' : ''} ${i.nubs.map((n) => n + 1).join(', ')}.` : ''}`}
                    >
                      {i.message}
                    </CheckRow>
                  ))}
                </ul>
                {agreement !== null && (
                  <AgreementBar
                    label={summary ? 'Before the fit' : 'Predicted vs printed'}
                    de={summary ? summary.before : agreement}
                  />
                )}
                {summary && (
                  <AgreementBar label="After the fit" de={summary.after} />
                )}
                <CalibrationStatus filaments={statuses} />
                {coverage && <CoverageList coverage={coverage} />}
                {summary && (
                  <FitSummaryTable summary={summary} nMeasured={nMeasured} />
                )}
                <MeasuredTable
                  plan={plan}
                  measured={measured}
                  spread={spread}
                />
              </Disclosure>
            </>
          )}
        </div>
      )}
      <UnmatchedCalibration
        busy={busy}
        onMessage={(text) => say('done', text)}
      />
      {msg && (
        <Message kind={msg.kind} onClose={() => setMsg(null)}>
          {msg.text}
        </Message>
      )}
      {isDebug() && <PlatePhotos />}
    </Dialog>
  );
}

/** The dialog; a set of one filament has no mixes to calibrate, so it only says so. */
export function CalibrationDialog(
  props: CalibrationProps & {
    /** Given (null: the palette yields none), the dialog is the swatch one. */
    swatch?: SwatchPlan | null;
    onApplied?: () => void;
  },
) {
  useSyncExternalStore(Sets.subscribeSetup, Sets.getSetupVersion);
  if (Sets.activeSet().filaments.length < 2)
    return (
      <Dialog title="Calibrate" onClose={props.onClose}>
        <p data-testid="set-note-single">{SINGLE_FILAMENT_MESSAGE}</p>
      </Dialog>
    );
  return <CalibrationFlow {...props} />;
}

function CalibrationFlow({
  swatch: swatchProp,
  onApplied,
  ...card
}: Parameters<typeof CalibrationDialog>[0]) {
  // the palette's swatch is fixed for this dialog: solving again after applying must not renumber its nubs
  const [swatch] = useState(swatchProp);
  return swatch !== undefined ? (
    <SwatchCalibration
      swatch={swatch}
      onClose={card.onClose}
      onApplied={onApplied}
    />
  ) : (
    <CardCalibration {...card} />
  );
}
