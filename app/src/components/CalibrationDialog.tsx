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
import { predictedLin, type Table } from '../lib/optimizer';
import {
  buildCalibrationPrint,
  calibrationLegendMarkdown,
  planCalibration,
} from '../lib/calibration/print';
import {
  NORM_LABEL,
  measurePhoto,
  nubCenters,
  patchSize,
  paperHalf,
  type ImageLike,
  type MeasuredNub,
  type Pt,
  type RowMeasurement,
} from '../lib/calibration/measure';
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
} from '../lib/calibration/store';

const MAX_PX = 2400;
const FILAMENT_NAMES = ['Cyan', 'Magenta', 'Yellow', 'Black', 'White'];

interface RowMarks {
  first?: Pt;
  last?: Pt;
  centers: Pt[];
  /** the user marked the row's K / W reference nub as unusable */
  missingK?: boolean;
  missingW?: boolean;
}
interface Photo {
  name: string;
  /** full-resolution pixels (downscaled to MAX_PX) */
  image: ImageLike;
  canvas: HTMLCanvasElement;
  /** optional white paper patch (fallback normalization) */
  paper?: Pt;
  rows: RowMarks[];
}
type Pick = { row: number; kind: 'first' | 'last' } | 'paper';
type Marker = 'paper' | { row: number; i: number };

async function loadShot(file: File, rows: number): Promise<Photo> {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const s = Math.min(1, MAX_PX / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * s);
  canvas.height = Math.round(bmp.height * s);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  const d = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return {
    name: file.name,
    image: { width: d.width, height: d.height, data: d.data },
    canvas,
    rows: Array.from({ length: rows }, () => ({ centers: [] })),
  };
}

const withCenters = (m: RowMarks, n: number): RowMarks =>
  m.first && m.last
    ? { ...m, centers: nubCenters(m.first, m.last, n) }
    : { ...m, centers: [] };
const samePick = (a: Pick, b: Pick) =>
  a === b ||
  (a !== 'paper' && b !== 'paper' && a.row === b.row && a.kind === b.kind);

export function CalibrationDialog({ onClose }: { onClose: () => void }) {
  useSyncExternalStore(subscribe, getVersion);
  const [quick, setQuick] = useState(false);
  const plan = useMemo(() => planCalibration(undefined, { quick }), [quick]);
  const rowLens = plan.rowLens;
  const rowIdx = useMemo(
    () =>
      rowLens.map((_, r) =>
        plan.nubs.filter((n) => n.row === r).map((n) => n.index),
      ),
    [plan, rowLens],
  );
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [pick, setPick] = useState<Pick | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState<'fit' | 'bake' | null>(null);
  const [frac, setFrac] = useState(0);
  const [summary, setSummary] = useState<FitSummary | null>(null);
  const abort = useRef<AbortController | null>(null);
  const cvs = useRef<HTMLCanvasElement>(null);
  const drag = useRef<Marker | null>(null);
  const fileIn = useRef<HTMLInputElement>(null);
  const importIn = useRef<HTMLInputElement>(null);

  const fail = (e: unknown) => {
    const er = e as { code?: string; message?: string };
    setMsg(
      er.code === 'declined'
        ? 'Download cancelled.'
        : `Failed: ${er.message ?? String(e)}`,
    );
  };

  // ---- measurement of both rows of the photo ---------------------------------------------------
  const measures = useMemo(
    () =>
      photo
        ? measurePhoto(
            {
              image: photo.image,
              paper: photo.paper,
              rows: photo.rows.map((m, r) => ({
                nubIndices: rowIdx[r],
                centers: m.centers,
                refs: {
                  black: plan.refs[r].black,
                  white: plan.refs[r].white,
                  missing: { black: m.missingK, white: m.missingW },
                },
              })),
            },
            {
              whiteBase: currentModel().measuredBase?.[4],
              blackBase: currentModel().measuredBase?.[3],
            },
          )
        : [],
    [photo, rowIdx, plan],
  );
  const measured: MeasuredNub[] = measures.flatMap((m) =>
    m && typeof m !== 'string' ? m.nubs : [],
  );

  // ---- canvas drawing ------------------------------------------------------------------------
  useEffect(() => {
    const c = cvs.current;
    if (!c || !photo) return;
    c.width = photo.canvas.width;
    c.height = photo.canvas.height;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(photo.canvas, 0, 0);
    const u = c.width / 1000; // line widths scale with the image
    ctx.lineWidth = Math.max(1, 1.5 * u);
    ctx.font = `${Math.max(10, 14 * u)}px sans-serif`;
    if (photo.paper) {
      const h = paperHalf(photo.image);
      ctx.strokeStyle = '#0a84ff';
      ctx.strokeRect(photo.paper.x - h, photo.paper.y - h, 2 * h, 2 * h);
      ctx.fillStyle = '#0a84ff';
      ctx.fillText('paper', photo.paper.x - h, photo.paper.y - h - 3 * u);
    }
    photo.rows.forEach((m, r) => {
      const n = m.centers.length;
      if (!n) return;
      const { halfW, halfH } = patchSize(m.centers[0], m.centers[n - 1], n);
      m.centers.forEach((p, i) => {
        ctx.strokeStyle = i === 0 || i === n - 1 ? '#ff2d55' : '#ffd60a';
        ctx.strokeRect(p.x - halfW, p.y - halfH, 2 * halfW, 2 * halfH);
        ctx.fillStyle = '#000';
        ctx.fillText(
          String(rowIdx[r][i] + 1),
          p.x - halfW,
          p.y - halfH - 3 * u,
        );
        ctx.fillStyle = '#ffd60a';
        ctx.fillText(
          String(rowIdx[r][i] + 1),
          p.x - halfW - u,
          p.y - halfH - 4 * u,
        );
      });
    });
  }, [photo, rowIdx]);

  const toImage = (e: React.PointerEvent): Pt => {
    const c = cvs.current!;
    const r = c.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) / r.width) * c.width,
      y: ((e.clientY - r.top) / r.height) * c.height,
    };
  };
  const updateRow = (r: number, f: (m: RowMarks) => RowMarks) =>
    setPhoto((p) =>
      p ? { ...p, rows: p.rows.map((m, i) => (i === r ? f(m) : m)) } : p,
    );
  // click order: first and last nub of row 1, then of row 2 (paper is optional and picked on request)
  const nextPick = (): Pick | null => {
    if (!photo) return null;
    for (let r = 0; r < photo.rows.length; r++) {
      if (!photo.rows[r].first) return { row: r, kind: 'first' };
      if (!photo.rows[r].last) return { row: r, kind: 'last' };
    }
    return null;
  };
  const expected: Pick | null = pick ?? nextPick();

  const onDown = (e: React.PointerEvent) => {
    if (!photo) return;
    const p = toImage(e);
    const c = cvs.current!;
    const reach = 14 * (c.width / c.getBoundingClientRect().width);
    if (!pick) {
      // drag an existing marker
      const cand: { kind: Marker; d: number }[] = [];
      if (photo.paper)
        cand.push({
          kind: 'paper',
          d: Math.hypot(photo.paper.x - p.x, photo.paper.y - p.y),
        });
      photo.rows.forEach((m, r) =>
        m.centers.forEach((q, i) =>
          cand.push({
            kind: { row: r, i },
            d: Math.hypot(q.x - p.x, q.y - p.y),
          }),
        ),
      );
      cand.sort((a, b) => a.d - b.d);
      if (cand[0] && cand[0].d <= reach) {
        drag.current = cand[0].kind;
        c.setPointerCapture(e.pointerId);
        return;
      }
    }
    if (!expected) return;
    setPick(null);
    if (expected === 'paper') setPhoto((ph) => (ph ? { ...ph, paper: p } : ph));
    else
      updateRow(expected.row, (m) =>
        withCenters({ ...m, [expected.kind]: p }, rowLens[expected.row]),
      );
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const p = toImage(e);
    if (d === 'paper') {
      setPhoto((ph) => (ph ? { ...ph, paper: p } : ph));
      return;
    }
    const n = rowLens[d.row];
    updateRow(d.row, (m) => {
      if (d.i === 0) return withCenters({ ...m, first: p }, n);
      if (d.i === n - 1) return withCenters({ ...m, last: p }, n);
      const centers = m.centers.slice();
      centers[d.i] = p;
      return { ...m, centers };
    });
  };
  const onUp = () => {
    drag.current = null;
  };

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setMsg(null);
    try {
      setPhoto(await loadShot(f, rowLens.length));
      setPick(null);
    } catch (e) {
      fail(e);
    }
  };

  // ---- print downloads -----------------------------------------------------------------------
  const get3mf = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const { bytes } = await buildCalibrationPrint(plan);
      const r = await saveFile('p3c_calibration.3mf', bytes, 'model/3mf');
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
        'p3c_calibration_legend.md',
        calibrationLegendMarkdown(plan),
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
      await applyCalibration({
        model: res.fit.model,
        table: res.table as unknown as Table,
        meta: {
          fittedAt: new Date().toISOString(),
          before: res.summary.before,
          after: res.summary.after,
          nObservations: obs.length,
        },
      });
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
  }, [plan, measured, workers, quick]);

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
      await applyCalibration(parseCalibration(await f.text()));
      setMsg('Calibration imported and applied.');
    } catch (e) {
      setMsg(`Could not import: ${(e as Error).message}`);
    }
  };

  const nMeasured = measured.length;
  const canFit = nMeasured >= 10 && !busy;
  const lastOf = (r: number) => rowIdx[r][rowIdx[r].length - 1] + 1;
  const hint = !expected
    ? 'Drag markers to fix them.'
    : expected === 'paper'
      ? 'Click the white paper.'
      : `Click the middle of the vertical wall of nub ${
          expected.kind === 'first' ? rowIdx[expected.row][0] + 1 : lastOf(expected.row)
        } (the ${expected.kind} of row ${expected.row + 1}).`;
  const pickLabel = (p: Pick) =>
    p === 'paper' ? 'paper' : `${p.kind} nub of row ${p.row + 1}`;
  const rePicks: Pick[] = [
    ...plan.refs.flatMap((_, r): Pick[] => [
      { row: r, kind: 'first' },
      { row: r, kind: 'last' },
    ]),
    'paper',
  ];

  return (
    <div className="overlay" onClick={busy ? undefined : onClose}>
      <div
        className="dialog cal"
        role="dialog"
        aria-label="Calibrate"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="dhead">
          <h3>First-time calibration</h3>
          <button className="ghost small" disabled={busy} onClick={onClose}>
            Close
          </button>
        </div>

        <h4>1. Print the calibration plate</h4>
        <div className="actions wrap" role="radiogroup" aria-label="Plate">
          <label>
            <input
              type="radio"
              name="calplate"
              checked={!quick}
              disabled={busy}
              onChange={() => {
                setQuick(false);
                setPhoto(null);
              }}
            />{' '}
            Full plate (best accuracy)
          </label>
          <label>
            <input
              type="radio"
              name="calplate"
              checked={quick}
              disabled={busy}
              onChange={() => {
                setQuick(true);
                setPhoto(null);
              }}
            />{' '}
            Quick start (solo colors only)
          </label>
        </div>
        <p className="note">
          {quick
            ? `${plan.nubs.length} round nubs in one row: each color filament on its own between a black and a white reference. It fixes each filament's real color, which is the biggest error before calibration, but not how see-through it is; print the full plate later for best results.`
            : `${plan.nubs.length} round nubs in two rows of ${rowLens.join(' + ')} on a ${plan.width.toFixed(0)} x ${plan.depth.toFixed(0)} mm plate; the back row stands on a black plinth so one photo sees both rows. The mixes were chosen to pin down how each filament colors and how see-through it is.`}{' '}
          Nubs are 12 mm cylinders with a 10 mm wall and a cone on top, on a
          black base with a black backdrop. Each row starts with the black
          reference on the left and ends with the white one on the right. Print
          it with your usual filaments and 3+ walls.
        </p>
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
          Take ONE photo of the whole plate from the front and a little above
          (about 10-20 degrees), so every row is fully visible. Turn Live Photo
          and filters off, use even light and avoid direct sun glare on the
          nubs; an unprocessed JPEG is best. A white paper in frame is optional:
          it is only used if a reference nub turns out unusable. Then click the
          first and last nub of row 1 (the back row on the full plate), then the
          first and last nub of row 2 if there is one; the rows may sit at
          different heights.
        </p>
        <div className="actions wrap">
          <button className="ghost" onClick={() => fileIn.current?.click()}>
            {photo ? 'Replace photo' : 'Choose photo'}
          </button>
          {photo &&
            rePicks.map((p) => (
              <button
                key={p === 'paper' ? 'paper' : `${p.row}${p.kind}`}
                className="ghost small"
                onClick={() => setPick(p)}
                aria-pressed={!!pick && samePick(pick, p)}
              >
                Re-pick {pickLabel(p)}
              </button>
            ))}
        </div>
        <input
          ref={fileIn}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            void onFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        {photo ? (
          <>
            <p className="note">{hint}</p>
            <canvas
              ref={cvs}
              onPointerDown={onDown}
              onPointerMove={onMove}
              onPointerUp={onUp}
              onPointerCancel={onUp}
            />
            {photo.rows.map((m, r) => {
              const res = measures[r];
              const ok = res && typeof res !== 'string';
              return (
                <div key={r} className="rowinfo">
                  <b>Row {r + 1}</b>{' '}
                  {ok ? (
                    <span>
                      normalized by {NORM_LABEL[(res as RowMeasurement).method]}
                      {(res as RowMeasurement).reasons.length > 0 &&
                        ` (fallback: ${(res as RowMeasurement).reasons.join('; ')})`}
                    </span>
                  ) : typeof res === 'string' ? (
                    <span className="bad">{res}</span>
                  ) : (
                    <span>waiting for the first and last nub</span>
                  )}
                  {plan.refs[r].black !== undefined && (
                    <label>
                      {' '}
                      <input
                        type="checkbox"
                        checked={!!m.missingK}
                        onChange={(e) =>
                          updateRow(r, (x) => ({
                            ...x,
                            missingK: e.target.checked,
                          }))
                        }
                      />{' '}
                      black reference missing
                    </label>
                  )}
                  {plan.refs[r].white !== undefined && (
                    <label>
                      {' '}
                      <input
                        type="checkbox"
                        checked={!!m.missingW}
                        onChange={(e) =>
                          updateRow(r, (x) => ({
                            ...x,
                            missingW: e.target.checked,
                          }))
                        }
                      />{' '}
                      white reference missing
                    </label>
                  )}
                </div>
              );
            })}
          </>
        ) : (
          <p className="note">No photo yet.</p>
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

        <h4>3. Fit and rebuild</h4>
        <p className="note">
          Refits each filament's optics to the {nMeasured} measured nubs, then
          rebakes the whole color table in background workers ({workers}{' '}
          workers, a minute or two; the fit itself can take a few minutes).
          Needs at least 10 measured nubs.
        </p>
        <div className="actions wrap">
          <button disabled={!canFit} onClick={() => void run()}>
            Fit and rebuild table
          </button>
          {busy && stage && (
            <button className="ghost" onClick={() => abort.current?.abort()}>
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
                  <td>{FILAMENT_NAMES[f.filament]}</td>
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

        <h4>Active calibration</h4>
        <p className="note">
          {cal
            ? `Custom calibration from ${cal.meta.fittedAt.slice(0, 10)}${cal.meta.after !== undefined ? ` (median dE00 ${cal.meta.before?.toFixed(1)} → ${cal.meta.after.toFixed(1)})` : ''}.`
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
      </div>
    </div>
  );
}
