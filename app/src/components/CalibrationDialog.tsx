import { isDebug } from '../lib/debug';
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
import {
  buildCalibrationPrint,
  splitPieces,
  calibrationLegendMarkdown,
  planCalibration,
} from '../lib/calibration/print';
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
import { PHOTO_PROTOCOL } from '../lib/calibration/photoText';
import {
  calibratedElsewhere,
  setNotes,
  SINGLE_FILAMENT_MESSAGE,
} from '../lib/setNotes';
import { printerComparable, printerKey } from '../lib/printers';
import { CalibrationStatus } from './CalibrationStatus';
import { PhotoMarker } from './PhotoMarker';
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
  // which plate: auto = new filaments only when some (not all) filaments are calibrated, else full
  const [plateChoice, setPlateChoice] = useState<
    'auto' | 'full' | 'quick' | 'new'
  >('auto');
  // photos of the old plate design (no per-nub black/white bands) still work
  const [oldPlate, setOldPlate] = useState(false);
  // the plate depends on the active filament set (table swaps change it)
  const epoch = useSyncExternalStore(subscribeTable, getTableEpoch);
  useSyncExternalStore(Sets.subscribeSetup, Sets.getSetupVersion);
  const statuses = Sets.calibrationStatus();
  const uncalibrated = statuses.filter((f) => !f.calibrated).map((f) => f.slot);
  const canNew =
    uncalibrated.length > 0 && uncalibrated.length < statuses.length;
  const plate =
    plateChoice === 'auto' ? (canNew ? 'new' : 'full') : plateChoice;
  const quick = plate === 'quick';
  const newOnly = plate === 'new' && canNew;
  const onlyKey = newOnly ? uncalibrated.join() : '';
  const plans = useMemo(
    () => ({
      full: planCalibration(undefined, { bands: !oldPlate }),
      quick: planCalibration(undefined, { quick: true, bands: !oldPlate }),
      new: newOnly
        ? planCalibration(undefined, { only: uncalibrated, bands: !oldPlate })
        : null,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [oldPlate, epoch, onlyKey],
  );
  const plan = swatch
    ? swatch.plan
    : newOnly
      ? plans.new!
      : quick
        ? plans.quick
        : plans.full;
  const rowLens = plan.rowLens;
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
  const pieces = useMemo(() => splitPieces(plan), [plan]);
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
  const measured = useMemo(() => globalMeasured(wallBy), [wallBy, pieces]);
  const roofMeasured = useMemo(() => globalMeasured(roofBy), [roofBy, pieces]);
  const wallIssues = useMemo(
    () => globalIssues(wallIssuesBy),
    [wallIssuesBy, pieces],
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
        : await buildCalibrationPrint(plan);
      const r = await saveFile(
        swatch ? 'p3c_swatch.3mf' : 'p3c_calibration.3mf',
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
        swatch ? 'p3c_swatch_legend.md' : 'p3c_calibration_legend.md',
        swatch ? swatchLegendMarkdown(swatch) : calibrationLegendMarkdown(plan),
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
      await applyRoofFit(buildRoofObservations(plan, roofMeasured));
      setMsg('Roof weight fitted and applied.');
    } catch (e) {
      fail(e);
    }
  };
  const run = useCallback(async () => {
    const obs = buildObservations(plan, measured);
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
            photons: 3000,
            // quick start has only solo nubs: they fix each filament's color (albedo) but say
            // nothing about translucency, so keep the current translucency and only re-invert color
            rounds: quick ? 0 : 2,
            invertIters: 14,
            finalPhotons: 6000,
            // calibrated filaments stay fixed when only the new ones were printed
            ...(newOnly ? { free: uncalibrated.map((s) => s - 1) } : {}),
          },
          photons: defaultPhotons(workers),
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
      const moved = [...new Set(obs.flatMap((o) => o.slots))].filter(
        (f) => !newOnly || uncalibrated.includes(f + 1),
      );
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
      const roofObs = buildRoofObservations(plan, roofMeasured);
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
  }, [
    plan,
    measured,
    roofMeasured,
    workers,
    quick,
    newOnly,
    uncalibrated.join(),
  ]);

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
  const nRoof = buildRoofObservations(plan, roofMeasured).length;
  const canFit =
    nMeasured >= (newOnly ? Math.min(6, plan.nubs.length) : 10) &&
    !busy &&
    photoOk;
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
            : '1. Print the calibration plate'}
        </h4>
        {swatch && (
          <p className="note">
            {swatch.entries.length} mixes from your palette, plus black and
            white references in every row, on {pieces.length} separate piece
            {pieces.length === 1 ? '' : 's'} (each at most 130 mm, own base and
            own references; {plan.width.toFixed(0)} x {plan.depth.toFixed(0)} mm
            in all). Photograph each piece below; the measured colors are
            compared with the predictions and can refine the model.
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
        <div
          className="actions wrap"
          role="radiogroup"
          aria-label="Plate"
          hidden={!!swatch}
        >
          {canNew && (
            <label>
              <input
                type="radio"
                name="calplate"
                checked={newOnly}
                disabled={busy}
                onChange={() => setPlateChoice('new')}
              />{' '}
              New filaments only ({plans.new?.nubs.length} nubs)
            </label>
          )}
          <label>
            <input
              type="radio"
              name="calplate"
              checked={plate === 'full'}
              disabled={busy}
              onChange={() => setPlateChoice('full')}
            />{' '}
            Full plate, all filaments ({plans.full.nubs.length} nubs, best
            accuracy)
          </label>
          <label>
            <input
              type="radio"
              name="calplate"
              checked={quick}
              disabled={busy}
              onChange={() => setPlateChoice('quick')}
            />{' '}
            Quick start, solo colors only ({plans.quick.nubs.length} nubs)
          </label>
        </div>
        {!swatch && <CalibrationStatus filaments={statuses} />}
        {!swatch && plan.mixedBudget && (
          <p className="note bad" data-testid="mixed-budget-note">
            Your set needs more mixed colors than Bambu Studio allows in one
            print, so this plate tests {plan.mixedBudget.kept} of{' '}
            {plan.mixedBudget.wanted} mixes.
          </p>
        )}
        {!swatch && (
          <p className="note">
            {newOnly
              ? `${plan.nubs.length} round nubs: only recipes containing the new filament(s) (${uncalibrated.map((s) => slotName(s)).join(', ')}): solo, ramps with white and black, and pairs with the calibrated colors, between the usual black and white references. The calibrated filaments keep their fitted optics and are held fixed in the fit.`
              : quick
                ? `${plan.nubs.length} round nubs in one row: each color filament on its own between a black and a white reference. It fixes each filament's real color, which is the biggest error before calibration, but not how see-through it is; print the full plate later for best results.`
                : `${plan.nubs.length} round nubs in ${rowLens.length} rows of ${rowLens.join(' + ')} on a ${plan.width.toFixed(0)} x ${plan.depth.toFixed(0)} mm plate; the back row stands on a black plinth so one photo sees both rows. The mixes were chosen to pin down how each filament colors and how see-through it is.`}{' '}
            {plan.bands
              ? 'Nubs are 12 mm cylinders, 18 mm of wall plus a cone on top: a 3 mm black band at the bottom, a 7 mm white band above it, then the color. Every nub is normalized with its own black and white band, which cancels uneven light. '
              : 'Nubs are 12 mm cylinders with a 10 mm wall and a cone on top. '}
            They stand on a black base with a black backdrop. Each row starts
            with the black reference on the left and ends with the white one on
            the right. Print it with your usual filaments and 3+ walls; the
            plate sets its own shell layers (object settings), so the bands
            print solid.
          </p>
        )}
        {!swatch && (
          <p className="note" data-testid="legacy-plate-note">
            This first-time plate is the legacy plate: one wide plate (
            {plan.width.toFixed(0)} mm) that does not follow the 130 mm piece
            rule. Plate v3, split into small pieces, will replace it.
          </p>
        )}
        {!swatch && (
          <label>
            <input
              type="checkbox"
              checked={oldPlate}
              disabled={busy}
              onChange={(e) => setOldPlate(e.target.checked)}
            />{' '}
            My photo is of the old plate design (one solid color per nub, no
            bands)
          </label>
        )}
        {!swatch && (
          <p className="note">
            Photos of the old design still work: tick the box and they are
            normalized by the row references, as before.
          </p>
        )}
        <div className="actions wrap">
          <button disabled={busy} onClick={() => void get3mf()}>
            Download plate .3mf
          </button>
          <button className="ghost" onClick={() => void getMd()}>
            Download legend .md
          </button>
        </div>

        <h4>2. Photograph and mark</h4>
        <p className="note">
          {pieces.length > 1
            ? 'Take ONE photo per piece (each piece has its own base and its own black and white references), '
            : 'Take ONE photo of the whole plate '}
          from the front and a little above (about 10-20 degrees), so every row
          is fully visible. {PHOTO_PROTOCOL} Keep the light above the camera
          (low light in front casts the front cones onto the back row) and shoot
          straight on, not from the side. Then click the first and last nub of
          row 1 (the back row), then the first and last nub of row 2 if there is
          one; the rows may sit at different heights.{' '}
          {plan.bands &&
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
              key={`wall-${plate}-${plan.nubs.length}-${oldPlate ? 'old' : 'banded'}`}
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
        {isDebug() && (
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
                  key={`roof-${plate}-${plan.nubs.length}-${oldPlate ? 'old' : 'banded'}`}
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
              Refits each filament's optics to the {nMeasured} measured nubs,
              then rebakes the whole color table in background workers (
              {workers} workers, a minute or two; the fit itself can take a few
              minutes). Needs at least 10 measured nubs.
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
                    <th>Nubs</th>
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
