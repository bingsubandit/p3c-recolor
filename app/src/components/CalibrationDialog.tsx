import { calPhotonsOverride, isDebug } from '../lib/debug';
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
import { defaultPhotons, type RecipeTable } from '../lib/lightmodel/bake';
import {
  getRoles,
  getTableEpoch,
  predictedLin,
  subscribeTable,
  slotName,
  type Table,
} from '../lib/optimizer';
import { splitPieces, type CalPlan } from '../lib/calibration/print';
import {
  buildCardPrint,
  cardLegendMarkdown,
  planCard,
  CARD,
} from '../lib/calibration/card';
import type { MeasuredNub } from '../lib/calibration/measure';
import {
  buildSwatchPrint,
  swatchLegendMarkdown,
  swatchMeasurements,
  type SwatchPlan,
} from '../lib/calibration/swatch';
import * as Corr from '../lib/corrections';
import * as Sets from '../lib/sets';
import { opaqueDarkSlot } from '../lib/filaments';
import {
  LOW_CONTRAST_MESSAGE,
  REQUIRE_PAPER_WHEN_LOW_CONTRAST,
  setNeedsPaper,
} from '../lib/calibration/referenceContrast';
import { GLARE_NOTE, PHOTO_PROTOCOL } from '../lib/calibration/photoText';
import {
  calibratedElsewhere,
  setNotes,
  SINGLE_FILAMENT_MESSAGE,
} from '../lib/setNotes';
import { printerComparable, printerKey } from '../lib/printers';
import { CalibrationStatus } from './CalibrationStatus';
import { PhotoMarker } from './PhotoMarker';
import { CardExample, CardMarker } from './CardMarker';
import { PlatePhotos } from './PlatePhotos';
import {
  hasBlocking,
  type QualityIssue,
} from '../lib/calibration/photoQuality';
import {
  buildRoofObservations,
  fitRoofWeight,
  type RoofFit,
} from '../lib/calibration/roof';
import { buildObservations } from '../lib/calibration/observations';
import { fitAndBake, type FitSummary } from '../lib/calibration/fit';
import {
  applyCalibration,
  currentCalibration,
  currentModel,
  currentTable,
  getVersion,
  parseCalibration,
  resetCalibration,
  subscribe,
  toFile,
  updateRoofWeight,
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
  // the plate depends on the active filament set (table swaps change it)
  const epoch = useSyncExternalStore(subscribeTable, getTableEpoch);
  useSyncExternalStore(Sets.subscribeSetup, Sets.getSetupVersion);
  const statuses = Sets.calibrationStatus();
  // the user calibration is the card (Dec 12); a project swatch still uses a plate of nubs
  const cardPlan = useMemo(
    () => planCard(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [epoch],
  );
  const plan: CalPlan | typeof cardPlan = swatch ? swatch.plan : cardPlan;
  // plain notes about the set; the low-contrast text has its own paragraph below
  const notes = setNotes(Sets.activeSet(), {
    calibratedOn: printerComparable(Sets.activePrinter())
      ? calibratedElsewhere(statuses, printerKey(Sets.activePrinter()))
      : undefined,
  }).filter((n) => n.id !== 'paper');
  const needsPaper = REQUIRE_PAPER_WHEN_LOW_CONTRAST
    ? setNeedsPaper(Sets.activeSet())
    : false;
  // a swatch is several pieces, each photographed and marked on its own (local nub numbers, offset to global)
  const pieces = useMemo(
    () => (swatch ? splitPieces(swatch.plan) : []),
    [swatch],
  );
  const [cardNubs, setCardNubs] = useState<MeasuredNub[]>([]);
  const [cardIssues, setCardIssues] = useState<QualityIssue[]>([]);
  const [wallBy, setWallBy] = useState<MeasuredNub[][]>([]);
  const [roofBy, setRoofBy] = useState<MeasuredNub[][]>([]);
  const [wallIssuesBy, setWallIssuesBy] = useState<QualityIssue[][]>([]);
  const [roofIssuesBy, setRoofIssuesBy] = useState<QualityIssue[][]>([]);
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
  const measured = useMemo(
    () => (swatch ? globalMeasured(wallBy) : cardNubs),
    [swatch, wallBy, cardNubs, pieces],
  );
  const roofMeasured = useMemo(() => globalMeasured(roofBy), [roofBy, pieces]);
  const wallIssues = useMemo(
    () => (swatch ? globalIssues(wallIssuesBy) : cardIssues),
    [swatch, wallIssuesBy, cardIssues, pieces],
  );
  const roofIssues = useMemo(
    () => globalIssues(roofIssuesBy),
    [roofIssuesBy, pieces],
  );
  const [roofFit, setRoofFit] = useState<RoofFit | null>(null);
  // photo quality: a blocking issue stops fitting until the user overrides it for exactly these issues
  const [overrideKey, setOverrideKey] = useState('');
  const blockKey = [wallIssues, roofIssues]
    .map((l) =>
      l
        .filter((i) => i.severity === 'block')
        .map((i) => `${i.code}:${i.nubs.join(',')}`)
        .join(';'),
    )
    .join('|');
  const blocked = hasBlocking(wallIssues) || hasBlocking(roofIssues);
  const photoOk = !blocked || overrideKey === blockKey;
  const ver = useSyncExternalStore(subscribe, getVersion);
  // stable reference: a new object each render would re-run the measurements
  const bases = useMemo(() => {
    const m = currentModel();
    const r = getRoles();
    const dark = opaqueDarkSlot(Sets.activeSet());
    return {
      whiteBase:
        r.white !== undefined ? m.measuredBase?.[r.white - 1] : undefined,
      blackBase: dark !== undefined ? m.measuredBase?.[dark - 1] : undefined,
    };
  }, [ver]);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState<'fit' | 'bake' | null>(null);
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
        : await buildCardPrint(cardPlan);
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
      const r = await saveFile(
        swatch ? 'p3c_swatch_legend.md' : 'p3c_calibration_card_legend.md',
        swatch ? swatchLegendMarkdown(swatch) : cardLegendMarkdown(cardPlan),
        'text/markdown',
      );
      setMsg(r.note ?? `Saved ${r.filename}.`);
    } catch (e) {
      fail(e);
    }
  };

  // ---- fit + bake ----------------------------------------------------------------------------
  const workers = Math.max(
    1,
    Math.min(8, (navigator.hardwareConcurrency || 4) - 1),
  );
  const applyRoofFit = async (
    roofObs: ReturnType<typeof buildRoofObservations>,
  ) => {
    const f = fitRoofWeight(roofObs);
    setRoofFit(f);
    Sets.recordRoofWeight(f.weight);
    await updateRoofWeight(f.weight, {
      n: f.n,
      wall: f.wall,
      raw: f.raw,
      fitted: f.fitted,
    });
  };
  const fitRoofOnly = async () => {
    setMsg(null);
    try {
      if (!swatch) return;
      await applyRoofFit(buildRoofObservations(swatch.plan, roofMeasured));
      setMsg('Roof weight fitted and applied.');
    } catch (e) {
      fail(e);
    }
  };
  const run = useCallback(async () => {
    const obs = buildObservations(plan, measured);
    const lowPhotons = calPhotonsOverride();
    const ac = new AbortController();
    abort.current = ac;
    setBusy(true);
    setMsg(null);
    setSummary(null);
    setFrac(0);
    try {
      const res = await fitAndBake(
        currentModel(),
        obs,
        currentTable() as unknown as RecipeTable,
        {
          fit: {
            photons: lowPhotons ?? 3000,
            rounds: 2,
            invertIters: 14,
            finalPhotons: lowPhotons ? lowPhotons * 2 : 6000,
          },
          photons: lowPhotons ?? defaultPhotons(workers),
          workers,
          signal: ac.signal,
          onStage: (s) => {
            setStage(s);
            setFrac(0);
          },
          onFit: setFrac,
          onBake: (d, t) => setFrac(d / t),
        },
      );
      setSummary(res.summary);
      // the filaments this fit moved become calibrated in the filament library
      const moved = [...new Set(obs.flatMap((o) => o.slots))];
      await Sets.recordFit(res.fit.model, moved);
      const allDone = Sets.calibrationStatus().every((f) => f.calibrated);
      await applyCalibration({
        model: res.fit.model,
        table: res.table as unknown as Table,
        meta: {
          ...(allDone ? {} : { partial: true }),
          fittedAt: new Date().toISOString(),
          before: res.summary.before,
          after: res.summary.after,
          nObservations: obs.length,
        },
        roofWeight: currentCalibration()?.roofWeight,
      });
      // the roof photo is fitted against the NEW table (now active)
      const roofObs = swatch
        ? buildRoofObservations(swatch.plan, roofMeasured)
        : [];
      if (roofObs.length) await applyRoofFit(roofObs);
      setMsg(
        'Calibration applied. Predictions and previews now use the new table.',
      );
    } catch (e) {
      if ((e as Error).name === 'AbortError')
        setMsg('Cancelled. Nothing was changed.');
      else fail(e);
    } finally {
      setBusy(false);
      setStage(null);
      abort.current = null;
    }
  }, [plan, measured, roofMeasured, workers, swatch]);

  useEffect(() => () => abort.current?.abort(), []);

  const cal = currentCalibration();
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
      await applyCalibration(
        parseCalibration(await f.text(), currentModel().filaments.length),
      );
      setMsg('Calibration imported and applied.');
    } catch (e) {
      setMsg(`Could not import: ${(e as Error).message}`);
    }
  };

  const swatchRows = swatch ? swatchMeasurements(swatch, measured) : [];
  const applySwatch = () => {
    for (const r of swatchRows) Corr.setFromMeasurement(r.key, r.lin);
    setMsg(
      `${swatchRows.length} measured color${swatchRows.length === 1 ? '' : 's'} recorded; the palette is solved again.`,
    );
    onApplied?.();
  };
  const nMeasured = measured.length;
  const nRoof = swatch
    ? buildRoofObservations(swatch.plan, roofMeasured).length
    : 0;
  const canFit = nMeasured >= Math.min(10, cardPlan.cells) && !busy && photoOk;
  return (
    <div className="overlay" onClick={busy ? undefined : onClose}>
      <div
        className="dialog cal"
        role="dialog"
        aria-label="Calibrate"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="dhead">
          <h3>
            {swatch
              ? 'Check and refine with a swatch'
              : 'First-time calibration'}
          </h3>
          <button className="ghost small" disabled={busy} onClick={onClose}>
            Close
          </button>
        </div>

        {!swatch && (
          <p className="note" data-testid="calibration-summary">
            {statuses.every((f) => f.calibrated)
              ? 'Your filament set is already calibrated; calibrate again only to refine it.'
              : statuses.some((f) => f.calibrated)
                ? 'Your filament set is partly calibrated; the filaments not yet calibrated use guessed colors.'
                : 'Your filament set is not calibrated yet.'}
          </p>
        )}
        <h4>
          {swatch
            ? "1. Print the swatch of this model's colors"
            : '1. Print the calibration card'}
        </h4>
        {swatch && (
          <p className="note">
            {swatch.entries.length} mixes from your palette, plus black and
            white references in every row, on {pieces.length} separate piece
            {pieces.length === 1 ? '' : 's'} (each at most 130 mm, own base and
            own references; {swatch.plan.width.toFixed(0)} x{' '}
            {swatch.plan.depth.toFixed(0)} mm in all). Photograph each piece
            below; the measured colors are compared with the predictions and can
            refine the model.
            {swatch.dropped.length > 0 &&
              ` The plate holds ${swatch.capacity} mixes, so ${swatch.dropped.length} smaller color(s) are not on it.`}{' '}
            Any number of measured mixes is enough: each becomes a correction
            for that exact recipe, and the palette is solved again with it.
          </p>
        )}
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
        {!swatch && <CalibrationStatus filaments={statuses} />}
        {!swatch && (
          <p className="note" data-testid="card-description">
            One upright card, {cardPlan.width.toFixed(0)} x{' '}
            {cardPlan.height.toFixed(0)} mm ({cardPlan.footWidth.toFixed(0)} x{' '}
            {cardPlan.footDepth.toFixed(0)} mm on the bed with its black foot):{' '}
            {cardPlan.cells} color cells in {cardPlan.rows} rows (each{' '}
            {CARD.cellW} x {CARD.cellH} mm), chosen to pin down how each
            filament colors and how see-through it is. Between the cells stand
            black ({CARD.kStripW} mm) and white ({CARD.wStripW} mm) strips,
            alternating, so every cell has a black strip on one side and a white
            strip on the other at its own height; the app reads each cell
            against them, which cancels uneven light. The cells are printed like
            your models, with the usual walls and sparse infill behind the face
            (not solid). Print it standing up with your usual filaments and 3+
            walls.
          </p>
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
        {swatch ? (
          <>
            <p className="note">
              {pieces.length > 1
                ? 'Take ONE photo per piece (each piece has its own base and its own black and white references), '
                : 'Take ONE photo of the whole plate '}
              from the front and a little above (about 10-20 degrees), so every
              nub is fully visible. {PHOTO_PROTOCOL} {GLARE_NOTE} Keep the light
              above the camera (low light in front casts the cones onto the row
              behind) and shoot straight on, not from the side. Then click the
              first and last nub of the row
              {pieces.every((pc) => pc.plan.rows === 1)
                ? ''
                : ' (back row first, then the next row)'}
              ; the others are interpolated.{' '}
              {swatch.plan.bands &&
                'Click the middle of the color wall (above the white band, below the cone); the black, white and color sample boxes are drawn from there and can be dragged. A nub whose white band is shadowed or whose black band is glared is flagged and uses the row references.'}
            </p>
            {pieces.map((pc, k) => (
              <div key={`wall-${k}`}>
                {pieces.length > 1 && (
                  <h5>
                    Piece {k + 1} of {pieces.length}: nubs {pc.offset + 1} to{' '}
                    {pc.offset + pc.plan.nubs.length}
                  </h5>
                )}
                <PhotoMarker
                  key={`wall-${plan.nubs.length}`}
                  kind="wall"
                  plan={pc.plan}
                  bases={bases}
                  labelOffset={pc.offset}
                  onMeasured={setAt(setWallBy, k)}
                  onQuality={setAt(setWallIssuesBy, k)}
                  canvasLabel={
                    pieces.length > 1 ? `Photo of piece ${k + 1}` : undefined
                  }
                />
              </div>
            ))}
          </>
        ) : (
          <>
            <p className="note" data-testid="card-photo-help">
              Take ONE photo of the card straight on (the camera level with the
              card, square to it), the card filling most of the frame, in
              diffuse light: a window on a cloudy day, or a lamp bounced off a
              white wall, with no lamp at the mirror angle (no reflection of a
              lamp may show on the card). {PHOTO_PROTOCOL} Then click the four
              OUTER corners of the card, in this order: top left, top right,
              bottom right, bottom left (the card itself, not its foot). The app
              draws every cell and strip from them; drag a marker if a box is
              off.
            </p>
            <CardExample plan={cardPlan} cur={-1} />
            <CardMarker
              key={`card-${cardPlan.nubs.length}`}
              plan={cardPlan}
              bases={bases}
              onMeasured={setCardNubs}
              onQuality={setCardIssues}
              canvasLabel="Photo of the card"
            />
          </>
        )}
        {isDebug() && swatch && (
          <>
            <h4>Roofs (optional): photograph from 45 degrees</h4>
            <p className="note">
              Every nub has a 45 degree cone on top. A second photo taken from
              about 45 degrees above the front (same lighting, the whole plate
              in frame) shows how sloped surfaces really print compared with
              walls. Click the first and last nub of each row as before, but on
              the camera-facing slope of the cone. This is optional: without it
              roofs are treated like walls (above 30 degrees). The wall photo
              above is still required for the main fit; the roof weight is
              fitted afterwards, or on its own with the button below.
            </p>
            {pieces.map((pc, k) => (
              <div key={`roof-${k}`}>
                {pieces.length > 1 && (
                  <h5>
                    Piece {k + 1} of {pieces.length}
                  </h5>
                )}
                <PhotoMarker
                  key={`roof-${plan.nubs.length}`}
                  kind="cone"
                  plan={pc.plan}
                  bases={bases}
                  labelOffset={pc.offset}
                  onMeasured={setAt(setRoofBy, k)}
                  onQuality={setAt(setRoofIssuesBy, k)}
                  chooseLabel="Choose 45 degree photo"
                  emptyText="No roof photo (optional)."
                  canvasLabel={
                    pieces.length > 1
                      ? `Roof photo of piece ${k + 1}`
                      : 'Roof photo'
                  }
                />
              </div>
            ))}
            <div className="actions wrap">
              <button
                className="ghost"
                disabled={busy || nRoof < 3 || !photoOk}
                onClick={() => void fitRoofOnly()}
              >
                Fit roof weight
              </button>
            </div>
            {roofFit && (
              <table className="legend" aria-label="Roof fit">
                <thead>
                  <tr>
                    <th>Roof model ({roofFit.n} cones)</th>
                    <th>Median dE00</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>Roof = wall (weight 0, current default)</td>
                    <td>{roofFit.wall.toFixed(1)}</td>
                  </tr>
                  <tr>
                    <td>Raw 45 degree model (weight 1)</td>
                    <td>{roofFit.raw.toFixed(1)}</td>
                  </tr>
                  <tr>
                    <td>
                      <b>Fitted (weight {roofFit.weight.toFixed(2)})</b>
                    </td>
                    <td>{roofFit.fitted.toFixed(1)}</td>
                  </tr>
                </tbody>
              </table>
            )}
          </>
        )}

        {swatch && swatchRows.length > 0 && (
          <table className="legend" aria-label="Swatch measurements">
            <thead>
              <tr>
                <th>Palette color</th>
                <th>Recipe</th>
                <th>Predicted</th>
                <th>Measured</th>
                <th>dE00</th>
                <th>Change (L, a, b)</th>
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
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {!swatch && measured.length > 0 && (
          <table className="legend">
            <thead>
              <tr>
                <th>#</th>
                <th>Recipe</th>
                <th>Measured</th>
                <th>Predicted</th>
                <th>dE00</th>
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
                    <td className={de > 8 ? 'bad' : ''}>{de.toFixed(1)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}

        {swatch && (
          <>
            <h4>3. Apply to the palette</h4>
            <p className="note">
              Records each measured color as the color of that recipe (the
              prediction shifts by the same amount at every angle) and solves
              the unlocked palette colors again, so the optimizer picks recipes
              given what was actually printed. The filament optics are not
              refitted.
            </p>
            {blocked && (
              <div className="note bad" role="alert">
                <p>
                  The photo checks found a problem (see the list under the
                  photo). Retake the photo, or apply anyway.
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
                Apply measured colors
              </button>
            </div>
          </>
        )}
        {!swatch && (
          <>
            <h4>3. Fit and rebuild</h4>
            <p className="note">
              Refits each filament's optics to the {nMeasured} measured cells,
              then rebakes the whole color table in background workers (
              {workers} workers, a minute or two; the fit itself can take a few
              minutes). Needs at least {Math.min(10, cardPlan.cells)} measured
              cells.
            </p>
            {blocked && (
              <div className="note bad" role="alert">
                <p>
                  The photo checks found a problem that makes the fit unreliable
                  (see the list under the photo). Retake the photo, or fit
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
            <div className="actions wrap">
              <button disabled={!canFit} onClick={() => void run()}>
                Fit and rebuild table
              </button>
              {busy && stage && (
                <button
                  className="ghost"
                  onClick={() => abort.current?.abort()}
                >
                  Cancel
                </button>
              )}
            </div>
            {stage && (
              <>
                <p className="note">
                  {stage === 'fit'
                    ? 'Fitting filament optics…'
                    : 'Rebuilding color table…'}{' '}
                  {Math.round(frac * 100)}%
                </p>
                <div className="bar">
                  <i style={{ width: `${frac * 100}%` }} />
                </div>
              </>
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
          </>
        )}

        <h4>Active calibration</h4>
        <p className="note">
          {cal
            ? `${cal.roofWeight ? `Roof weight ${cal.roofWeight.toFixed(2)}. ` : ''}Custom calibration from ${cal.meta.fittedAt.slice(0, 10)}${cal.meta.after !== undefined ? ` (median dE00 ${cal.meta.before?.toFixed(1)} → ${cal.meta.after.toFixed(1)})` : ''}.`
            : 'Using the default calibration.'}
        </p>
        <div className="actions wrap">
          <button
            className="ghost small"
            disabled={!cal || busy}
            onClick={() => void exportCal()}
          >
            Export calibration
          </button>
          <button
            className="ghost small"
            disabled={busy}
            onClick={() => importIn.current?.click()}
          >
            Import calibration
          </button>
          <button
            className="ghost small"
            disabled={!cal || busy}
            onClick={() =>
              void resetCalibration().then(() =>
                setMsg('Reset to the default calibration.'),
              )
            }
          >
            Reset to default calibration
          </button>
        </div>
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
        {msg && <p className="note">{msg}</p>}
        {isDebug() && <PlatePhotos />}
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
