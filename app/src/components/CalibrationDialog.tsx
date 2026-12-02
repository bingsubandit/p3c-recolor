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
  measureShot,
  nubCenters,
  patchSize,
  paperHalf,
  type ImageLike,
  type MeasuredNub,
  type NormMode,
  type Pt,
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

interface Shot {
  name: string;
  /** full-resolution pixels (downscaled to MAX_PX) */
  image: ImageLike;
  canvas: HTMLCanvasElement;
  paper?: Pt;
  first?: Pt;
  last?: Pt;
  centers: Pt[];
}
type Pick = 'paper' | 'first' | 'last';

async function loadShot(file: File): Promise<Shot> {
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
    centers: [],
  };
}

const withCenters = (s: Shot, n: number): Shot =>
  s.first && s.last
    ? { ...s, centers: nubCenters(s.first, s.last, n) }
    : { ...s, centers: [] };

export function CalibrationDialog({ onClose }: { onClose: () => void }) {
  useSyncExternalStore(subscribe, getVersion);
  const plan = useMemo(() => planCalibration(), []);
  const perRow = plan.perRow;
  const [shots, setShots] = useState<(Shot | null)[]>([null, null]);
  const [row, setRow] = useState(0);
  const [pick, setPick] = useState<Pick | null>(null);
  const [mode, setMode] = useState<NormMode>('paper');
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState<'fit' | 'bake' | null>(null);
  const [frac, setFrac] = useState(0);
  const [summary, setSummary] = useState<FitSummary | null>(null);
  const abort = useRef<AbortController | null>(null);
  const cvs = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ kind: 'paper' | number } | null>(null);
  const fileIn = useRef<HTMLInputElement>(null);
  const importIn = useRef<HTMLInputElement>(null);
  const shot = shots[row];

  const fail = (e: unknown) => {
    const er = e as { code?: string; message?: string };
    setMsg(
      er.code === 'declined'
        ? 'Download cancelled.'
        : `Failed: ${er.message ?? String(e)}`,
    );
  };

  // ---- measurement per shot ------------------------------------------------------------------
  const measures = useMemo(
    () =>
      shots.map((s, r): MeasuredNub[] | string | null => {
        if (!s || s.centers.length !== perRow) return null;
        if (mode === 'paper' && !s.paper) return 'Pick the paper patch.';
        const idx = Array.from({ length: perRow }, (_, i) => r * perRow + i);
        try {
          return measureShot(
            {
              image: s.image,
              nubIndices: idx,
              centers: s.centers,
              paper: s.paper,
            },
            mode,
            { black: idx[0], white: idx[perRow - 1] },
            {
              whiteBase: currentModel().measuredBase?.[4],
              blackBase: currentModel().measuredBase?.[3],
            },
          );
        } catch (e) {
          return (e as Error).message;
        }
      }),
    [shots, mode, perRow],
  );
  const measured = measures.flatMap((m) => (Array.isArray(m) ? m : []));
  const rowErr = measures[row];

  // ---- canvas drawing ------------------------------------------------------------------------
  useEffect(() => {
    const c = cvs.current;
    if (!c || !shot) return;
    c.width = shot.canvas.width;
    c.height = shot.canvas.height;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(shot.canvas, 0, 0);
    const u = c.width / 1000; // line widths scale with the image
    ctx.lineWidth = Math.max(1, 1.5 * u);
    ctx.font = `${Math.max(10, 14 * u)}px sans-serif`;
    if (shot.paper) {
      const h = paperHalf(shot.image);
      ctx.strokeStyle = '#0a84ff';
      ctx.strokeRect(shot.paper.x - h, shot.paper.y - h, 2 * h, 2 * h);
      ctx.fillStyle = '#0a84ff';
      ctx.fillText('paper', shot.paper.x - h, shot.paper.y - h - 3 * u);
    }
    if (shot.centers.length) {
      const { halfW, halfH } = patchSize(
        shot.centers[0],
        shot.centers[shot.centers.length - 1],
        perRow,
      );
      shot.centers.forEach((p, i) => {
        ctx.strokeStyle = i === 0 || i === perRow - 1 ? '#ff2d55' : '#ffd60a';
        ctx.strokeRect(p.x - halfW, p.y - halfH, 2 * halfW, 2 * halfH);
        ctx.fillStyle = '#000';
        ctx.fillText(
          String(row * perRow + i + 1),
          p.x - halfW,
          p.y - halfH - 3 * u,
        );
        ctx.fillStyle = '#ffd60a';
        ctx.fillText(
          String(row * perRow + i + 1),
          p.x - halfW - u,
          p.y - halfH - 4 * u,
        );
      });
    }
  }, [shot, row, perRow]);

  const toImage = (e: React.PointerEvent): Pt => {
    const c = cvs.current!;
    const r = c.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) / r.width) * c.width,
      y: ((e.clientY - r.top) / r.height) * c.height,
    };
  };
  const update = (f: (s: Shot) => Shot) =>
    setShots((all) => all.map((s, i) => (i === row && s ? f(s) : s)));
  const expected: Pick | null = !shot
    ? null
    : (pick ??
      (!shot.paper
        ? 'paper'
        : !shot.first
          ? 'first'
          : !shot.last
            ? 'last'
            : null));

  const onDown = (e: React.PointerEvent) => {
    if (!shot) return;
    const p = toImage(e);
    const c = cvs.current!;
    const reach = 14 * (c.width / c.getBoundingClientRect().width);
    if (!pick) {
      // drag an existing marker
      const cand: { kind: 'paper' | number; d: number }[] = [];
      if (shot.paper)
        cand.push({
          kind: 'paper',
          d: Math.hypot(shot.paper.x - p.x, shot.paper.y - p.y),
        });
      shot.centers.forEach((q, i) =>
        cand.push({ kind: i, d: Math.hypot(q.x - p.x, q.y - p.y) }),
      );
      cand.sort((a, b) => a.d - b.d);
      if (cand[0] && cand[0].d <= reach) {
        drag.current = { kind: cand[0].kind };
        c.setPointerCapture(e.pointerId);
        return;
      }
    }
    if (!expected) return;
    setPick(null);
    update((s) =>
      expected === 'paper'
        ? { ...s, paper: p }
        : withCenters({ ...s, [expected]: p }, perRow),
    );
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const p = toImage(e);
    update((s) => {
      if (d.kind === 'paper') return { ...s, paper: p };
      const i = d.kind;
      if (i === 0) return withCenters({ ...s, first: p }, perRow);
      if (i === perRow - 1) return withCenters({ ...s, last: p }, perRow);
      const centers = s.centers.slice();
      centers[i] = p;
      return { ...s, centers };
    });
  };
  const onUp = () => {
    drag.current = null;
  };

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setMsg(null);
    try {
      const s = await loadShot(f);
      setShots((all) => all.map((x, i) => (i === row ? s : x)));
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
            rounds: 2,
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
  }, [plan, measured, workers]);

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
  const hint =
    expected === 'paper'
      ? 'Click the white paper.'
      : expected === 'first'
        ? `Click the center of nub ${row * perRow + 1} (the first, black reference).`
        : expected === 'last'
          ? `Click the center of nub ${(row + 1) * perRow} (the last, white reference).`
          : 'Drag markers to fix them.';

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
        <p className="note">
          {plan.nubs.length} wall nubs in two rows of {perRow} on a{' '}
          {plan.width.toFixed(0)} x {plan.depth.toFixed(0)} mm plate: each
          filament alone, with white at 25/50/75%, black with white at 5-50%,
          and the C/M/Y pairs. Print it with your usual filaments and 3+ walls.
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
          Shoot each row straight-on from the side (the back row is hidden
          behind the front one, so turn the plate around for it), with a sheet
          of white paper in frame, even daylight, no flash. Turn Live Photo and
          filters off; an unprocessed or RAW-derived JPEG is best. Rows can be
          photographed in any order; at least one is needed.
        </p>
        <div className="tabs">
          {[0, 1].map((r) => (
            <button
              key={r}
              className={r === row ? 'on' : 'ghost'}
              onClick={() => {
                setRow(r);
                setPick(null);
              }}
            >
              Row {r + 1} (nubs {r * perRow + 1}-{(r + 1) * perRow})
              {shots[r] ? (Array.isArray(measures[r]) ? ' ✓' : ' …') : ''}
            </button>
          ))}
        </div>
        <div className="actions wrap">
          <button className="ghost" onClick={() => fileIn.current?.click()}>
            {shot ? 'Replace photo' : 'Choose photo'}
          </button>
          {shot &&
            (['paper', 'first', 'last'] as Pick[]).map((p) => (
              <button
                key={p}
                className="ghost small"
                onClick={() => setPick(p)}
              >
                Re-pick{' '}
                {p === 'paper'
                  ? 'paper'
                  : p === 'first'
                    ? 'first nub'
                    : 'last nub'}
              </button>
            ))}
          <select
            value={mode}
            onChange={(e) => setMode(e.target.value as NormMode)}
            aria-label="Normalization"
          >
            <option value="paper">Normalize by paper</option>
            <option value="kw">Normalize by black + white nubs</option>
            <option value="white">Normalize by white nub</option>
          </select>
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
        {shot ? (
          <>
            <p className="note">{hint}</p>
            <canvas
              ref={cvs}
              onPointerDown={onDown}
              onPointerMove={onMove}
              onPointerUp={onUp}
              onPointerCancel={onUp}
            />
            {typeof rowErr === 'string' && <p className="note bad">{rowErr}</p>}
          </>
        ) : (
          <p className="note">No photo for row {row + 1} yet.</p>
        )}
        {Array.isArray(rowErr) && (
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
              {rowErr.map((m) => {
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
