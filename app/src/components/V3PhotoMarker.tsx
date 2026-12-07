// One plate v3 photo slot (a piece seen from F or T): load the photo, click the registered corners one at a time
// (each snaps to the real corner, with a loupe), fit the camera, and see every window drawn on the photo. The boxes
// cannot be moved one by one: they follow the camera points only. A single window can be excluded with a reason.
// No measured colours, predictions or scores are shown here (honest evaluation).
import { useEffect, useMemo, useRef, useState } from 'react';
import { fitCorner } from '../lib/calibration/v3/cornerFit';
import { projectQuad } from '../lib/calibration/v3/camera';
import {
  EXCLUSION_REASONS,
  buildClicksFile,
  fitSlot,
  parseClicksFile,
  clickSigma,
  clicksOf,
  sha256Hex,
  type ExclusionReason,
  type Exclusion,
  type MarkedPoint,
  type PlateDescriptor,
  type Slot,
  type WindowKind,
} from '../lib/calibration/v3/clicks';
import { cameraPrecision } from '../lib/calibration/v3/quality';
import { measureRobust, type ViewReport } from '../lib/calibration/v3/robust';
import type {
  ClickPoint,
  V3,
  WindowUncertainty,
} from '../lib/calibration/v3/types';
import type { ImageLike, Pt } from '../lib/calibration/measure';
import { isDngFile } from '../lib/calibration/raw/file';
import { Loupe } from './Loupe';
import { loadDngShot, loadShot } from './PhotoMarker';

export const APP_VERSION = '0.0.0';
export const KIND_COLOUR: Record<WindowKind, string> = {
  skin: '#ff9f0a',
  wall: '#30d158',
  roof: '#bf5af2',
  top: '#0a84ff',
  pin: '#ff375f',
  wedge: '#64d2ff',
  tile: '#ffd60a',
};

interface Loaded {
  name: string;
  sha256: string;
  image: ImageLike;
  canvas: HTMLCanvasElement;
}
type Pts = (MarkedPoint | undefined)[];

/** Small schematic of the piece (elevation for F, plan for T) with the corner to click next highlighted. */
function Schematic({
  view,
  worlds,
  done,
  next,
  nFit,
}: {
  view: 'F' | 'T';
  worlds: V3[];
  done: boolean[];
  next: number;
  nFit: number;
}) {
  const xy = (w: V3): Pt =>
    view === 'T'
      ? { x: w[0], y: -w[1] }
      : { x: w[0] + 0.5 * w[1], y: -(w[2] + 0.35 * w[1]) };
  const pts = worlds.map(xy);
  const xs = pts.map((p) => p.x),
    ys = pts.map((p) => p.y);
  const x0 = Math.min(...xs) - 6,
    y0 = Math.min(...ys) - 6;
  const w = Math.max(...xs) - x0 + 6,
    h = Math.max(...ys) - y0 + 6;
  return (
    <svg
      viewBox={`${x0} ${y0} ${w} ${h}`}
      width={260}
      height={Math.max(60, Math.min(120, (260 * h) / w))}
      role="img"
      aria-label={`Diagram of the corners: corner ${next + 1} is next`}
      style={{ background: '#f4f2ec', border: '1px solid #e4e2dc' }}
    >
      {pts.map((p, i) => {
        const r = Math.max(w, h) / 40;
        const isNext = i === next;
        return (
          <g key={i}>
            {i < nFit ? (
              <circle
                cx={p.x}
                cy={p.y}
                r={isNext ? r * 1.8 : r}
                fill={done[i] ? '#30d158' : isNext ? '#ff2d55' : '#999'}
                stroke={isNext ? '#ff2d55' : 'none'}
                strokeWidth={r / 2}
              />
            ) : (
              <rect
                x={p.x - r}
                y={p.y - r}
                width={2 * r}
                height={2 * r}
                fill={done[i] ? '#30d158' : isNext ? '#ff2d55' : '#64d2ff'}
              />
            )}
            <text x={p.x + r * 1.5} y={p.y - r * 1.2} fontSize={r * 3}>
              {i < nFit ? i + 1 : `c${i - nFit + 1}`}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function V3PhotoMarker({
  plate,
  slot,
}: {
  plate: PlateDescriptor;
  slot: Slot;
}) {
  const targets = useMemo(() => plate.targets(slot), [plate, slot]);
  const labels = useMemo(() => plate.targetLabels(slot), [plate, slot]);
  const checkWorlds = useMemo(() => plate.checks(slot), [plate, slot]);
  const nFit = targets?.length ?? 0;
  const nAll = nFit + checkWorlds.length;
  const [photo, setPhoto] = useState<Loaded | null>(null);
  const [pts, setPts] = useState<Pts>([]);
  const [history, setHistory] = useState<Pts[]>([]);
  const [noSnap, setNoSnap] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [exclusions, setExclusions] = useState<Exclusion[]>([]);
  const [selWin, setSelWin] = useState('');
  const [reason, setReason] = useState<ExclusionReason>('glare');
  const [text, setText] = useState('');
  // robust measurement of this photo: per-window uncertainty and class verdicts (no colours are shown)
  const [robust, setRobust] = useState<{
    uncertainty: Record<string, WindowUncertainty>;
    view: ViewReport;
  } | null>(null);
  const [measuring, setMeasuring] = useState(false);
  const [loupe, setLoupe] = useState<{
    at: Pt;
    snapped?: Pt;
    pos?: { left: number; top: number };
  } | null>(null);
  const cvs = useRef<HTMLCanvasElement>(null);
  const drag = useRef<number | null>(null);
  const fileIn = useRef<HTMLInputElement>(null);
  const importIn = useRef<HTMLInputElement>(null);
  const wrap = useRef<HTMLDivElement>(null);

  const commit = (next: Pts) => {
    setHistory((h) => [...h, pts]);
    setPts(next);
  };
  const undo = () =>
    setHistory((h) => {
      if (!h.length) return h;
      setPts(h[h.length - 1]);
      return h.slice(0, -1);
    });

  const camera = useMemo(
    () =>
      photo && targets
        ? fitSlot(targets, pts.slice(0, nFit), photo.image)
        : null,
    [photo, targets, pts, nFit],
  );
  const checkClicks: ClickPoint[] = useMemo(
    () =>
      checkWorlds.flatMap((world, i) =>
        pts[nFit + i]
          ? [
              {
                world,
                px: pts[nFit + i]!.pt,
                sigma: clickSigma(pts[nFit + i]!.status),
              },
            ]
          : [],
      ),
    [checkWorlds, pts, nFit],
  );
  const prec = useMemo(
    () =>
      camera
        ? cameraPrecision(
            camera,
            checkClicks,
            targets ? clicksOf(targets, pts.slice(0, nFit)) : undefined,
          )
        : null,
    [camera, checkClicks, targets, pts, nFit],
  );
  useEffect(() => setRobust(null), [camera, photo]);
  const measure = () => {
    if (!photo || !camera || !plate.plan || !targets) return;
    setMeasuring(true);
    // let the button state paint before the synchronous measurement
    setTimeout(() => {
      try {
        const r = measureRobust(plate.plan!, [
          {
            id: slot.view,
            piece: slot.piece,
            image: photo.image,
            clicks: clicksOf(targets, pts.slice(0, nFit)),
            checks: checkClicks,
          },
        ]);
        const m = (slot.view === 'F' ? r.F : r.T)[0];
        setRobust(
          m?.uncertainty
            ? { uncertainty: m.uncertainty, view: r.views[0] }
            : null,
        );
        setMsg(
          m?.uncertainty
            ? null
            : 'No window could be measured (no usable white pins).',
        );
      } catch (e) {
        setMsg(`Measurement failed: ${(e as Error).message}`);
      }
      setMeasuring(false);
    }, 20);
  };
  const windows = useMemo(
    () => (camera ? plate.windows(slot, camera) : []),
    [camera, plate, slot],
  );
  const quads = useMemo(
    () =>
      camera
        ? windows.map((w) => ({ w, px: projectQuad(camera, w.corners3d) }))
        : [],
    [camera, windows],
  );
  const nextIdx = (() => {
    for (let i = 0; i < nAll; i++) if (!pts[i]) return i;
    return -1;
  })();

  // ---- drawing -------------------------------------------------------------------------------------------
  useEffect(() => {
    const c = cvs.current;
    if (!c || !photo) return;
    c.width = photo.canvas.width;
    c.height = photo.canvas.height;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(photo.canvas, 0, 0);
    const u = c.width / 1000;
    ctx.lineWidth = Math.max(1, 1.2 * u);
    ctx.font = `${Math.max(10, 13 * u)}px sans-serif`;
    const poly = (q: Pt[]) => {
      ctx.beginPath();
      q.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
    };
    for (const { w, px } of quads) {
      const ex = exclusions.find((e) => e.id === w.id);
      const auto = robust?.uncertainty[w.id];
      const autoEx = auto?.status === 'excluded';
      ctx.strokeStyle = KIND_COLOUR[w.kind];
      poly(px);
      ctx.stroke();
      if (ex || autoEx || w.id === selWin) {
        ctx.save();
        poly(px);
        ctx.clip();
        ctx.strokeStyle = ex ? '#ff3b30' : autoEx ? '#ff9f0a' : '#ffffff';
        const xs = px.map((p) => p.x),
          ys = px.map((p) => p.y);
        const x0 = Math.min(...xs),
          x1 = Math.max(...xs),
          y0 = Math.min(...ys),
          y1 = Math.max(...ys);
        for (let d = x0 - (y1 - y0); d < x1; d += 3 * u + 2) {
          ctx.beginPath();
          ctx.moveTo(d, y1);
          ctx.lineTo(d + (y1 - y0), y0);
          ctx.stroke();
        }
        ctx.restore();
      }
    }
    pts.forEach((p, i) => {
      if (!p) return;
      const isCheck = i >= nFit;
      const col = isCheck ? '#64d2ff' : '#ff2d55';
      if (p.status === 'snapped') {
        ctx.strokeStyle = '#ffffff';
        ctx.beginPath();
        ctx.moveTo(p.raw.x, p.raw.y);
        ctx.lineTo(p.pt.x, p.pt.y);
        ctx.stroke();
      }
      ctx.strokeStyle = col;
      const r = 7 * u + 3;
      ctx.beginPath();
      ctx.moveTo(p.pt.x - r, p.pt.y);
      ctx.lineTo(p.pt.x + r, p.pt.y);
      ctx.moveTo(p.pt.x, p.pt.y - r);
      ctx.lineTo(p.pt.x, p.pt.y + r);
      ctx.stroke();
      ctx.fillStyle = col;
      const err = isCheck && camera ? checkErrAt(i - nFit) : null;
      const tag = isCheck ? `c${i - nFit + 1}` : String(i + 1);
      ctx.fillText(
        `${tag}${p.status === 'unsnapped' ? ' (unsnapped)' : ''}${err !== null ? ` ${err.toFixed(2)} px` : ''}`,
        p.pt.x + r,
        p.pt.y - r,
      );
    });
  }, [photo, quads, pts, exclusions, selWin, camera, robust]);
  function checkErrAt(k: number): number | null {
    const e = prec?.checkErr;
    if (!e) return null;
    // checkErr is in the order of the placed checks; map by placed order
    const placed = checkWorlds.map((_, i) => !!pts[nFit + i]);
    let j = 0;
    for (let i = 0; i < k; i++) if (placed[i]) j++;
    return placed[k] ? (e[j] ?? null) : null;
  }

  // ---- pointer ---------------------------------------------------------------------------------------------
  const toImage = (e: React.PointerEvent): Pt => {
    const c = cvs.current!;
    const r = c.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) / r.width) * c.width,
      y: ((e.clientY - r.top) / r.height) * c.height,
    };
  };
  const snap = (raw: Pt, alt: boolean): MarkedPoint => {
    if (alt || noSnap || !photo) return { raw, pt: raw, status: 'manual' };
    const f = fitCorner(photo.image, raw);
    return f
      ? { raw, pt: f.point, status: 'snapped' }
      : { raw, pt: raw, status: 'unsnapped' };
  };
  const loupeFor = (e: React.PointerEvent, at: Pt, snapped?: Pt) =>
    setLoupe({
      at,
      snapped,
      pos:
        e.pointerType === 'touch'
          ? {
              left: Math.max(4, e.clientX - 80),
              top: Math.max(4, e.clientY - 200),
            }
          : undefined,
    });
  const onDown = (e: React.PointerEvent) => {
    if (!photo) return;
    wrap.current?.focus();
    const p = toImage(e);
    const c = cvs.current!;
    const reach = 14 * (c.width / c.getBoundingClientRect().width);
    let best = -1,
      bd = Infinity;
    pts.forEach((q, i) => {
      if (!q) return;
      const d = Math.hypot(q.pt.x - p.x, q.pt.y - p.y);
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    if (best >= 0 && bd <= reach) {
      setHistory((h) => [...h, pts]);
      drag.current = best;
      c.setPointerCapture?.(e.pointerId);
      return;
    }
    if (nextIdx < 0 || !targets) return;
    const mp = snap(p, e.altKey);
    commit(setAt(pts, nextIdx, mp));
    loupeFor(e, mp.raw, mp.status === 'snapped' ? mp.pt : undefined);
  };
  const onMove = (e: React.PointerEvent) => {
    if (!photo) return;
    const p = toImage(e);
    const d = drag.current;
    if (d !== null) {
      setPts((q) => setAt(q, d, { raw: p, pt: p, status: 'manual' }));
      loupeFor(e, p);
      return;
    }
    if (nextIdx >= 0) loupeFor(e, p);
    else setLoupe(null);
  };
  const onUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (d === null) return;
    const q = pts[d];
    if (q && !noSnap && !e.altKey) {
      const mp = snap(q.raw, false);
      setPts((x) => setAt(x, d, mp));
    }
  };
  const onKey = (e: React.KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      undo();
    }
  };

  // ---- file ----------------------------------------------------------------------------------------------------
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setErr(null);
    try {
      const sha256 = await sha256Hex(await f.arrayBuffer());
      const shot = await (isDngFile(f) ? loadDngShot : loadShot)(f, 0);
      setPhoto({
        name: f.name,
        sha256,
        image: shot.image,
        canvas: shot.canvas,
      });
      setPts([]);
      setHistory([]);
      setExclusions([]);
    } catch (e) {
      setErr(`Failed: ${(e as Error).message ?? String(e)}`);
    }
  };

  const exportClicks = () => {
    if (!photo || !targets) return;
    const file = buildClicksFile({
      appVersion: APP_VERSION,
      plate: plate.name,
      scheme: plate.scheme,
      slot,
      image: {
        name: photo.name,
        sha256: photo.sha256,
        width: photo.image.width,
        height: photo.image.height,
      },
      targets,
      points: pts.slice(0, nFit),
      checkWorlds,
      checks: pts.slice(nFit),
      camera,
      exclusions,
    });
    const blob = new Blob([JSON.stringify(file, null, 2)], {
      type: 'application/json',
    });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${slot.key}.clicks.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    setMsg(`Exported ${slot.key}.clicks.json`);
  };
  const importClicks = async (f: File | undefined) => {
    if (!f) return;
    try {
      const j = parseClicksFile(await f.text());
      if (j.slot !== slot.key)
        throw new Error(`This file is for ${j.slot}, not ${slot.key}.`);
      if ((j.scheme ?? 'v1') !== (plate.scheme ?? 'v1'))
        throw new Error(
          `This file uses click scheme ${j.scheme ?? 'v1'}; choose that scheme above first.`,
        );
      if (!photo) throw new Error('Load the photo first.');
      if (j.image.sha256 !== photo.sha256)
        throw new Error(
          'The clicks belong to a different image (hash differs).',
        );
      const mk = (p: {
        raw: [number, number];
        px: [number, number];
        status: MarkedPoint['status'];
      }): MarkedPoint => ({
        raw: { x: p.raw[0], y: p.raw[1] },
        pt: { x: p.px[0], y: p.px[1] },
        status: p.status,
      });
      commit([
        ...j.points.map(mk),
        ...Array(Math.max(0, nFit - j.points.length)).fill(undefined),
        ...j.checks.map(mk),
      ]);
      setExclusions(j.exclusions);
      setMsg(
        `Imported ${j.points.length} points and ${j.exclusions.length} exclusions.`,
      );
    } catch (e) {
      setMsg(`Import failed: ${(e as Error).message}`);
    }
  };
  const addExclusion = () => {
    if (!selWin) return;
    if (reason === 'other' && !text.trim()) {
      setMsg('Type a short reason for "other".');
      return;
    }
    setExclusions((x) => [
      ...x.filter((e) => e.id !== selWin),
      {
        id: selWin,
        reason,
        ...(reason === 'other' ? { text: text.trim() } : {}),
      },
    ]);
    setMsg(null);
  };

  // ---- view ------------------------------------------------------------------------------------------------------
  const hint =
    nextIdx < 0
      ? 'All corners placed. Drag a marker to adjust; the boxes follow.'
      : nextIdx < nFit
        ? `Corner ${nextIdx + 1} of ${nFit}: click ${labels[nextIdx] ?? 'the marked corner'}.`
        : `Check corner ${nextIdx - nFit + 1} of ${checkWorlds.length} (held out of the fit): click the corner marked c${nextIdx - nFit + 1} in the diagram.`;
  return (
    <div
      ref={wrap}
      tabIndex={0}
      onKeyDown={onKey}
      className="v3slot"
      data-testid={`slot-${slot.key}`}
    >
      <h5>
        {slot.key}: piece {slot.pieceId},{' '}
        {slot.view === 'F' ? 'front view' : 'overhead view'}
      </h5>
      {!targets ? (
        <p className="note bad">
          This plate has no registered corners for this view yet, so the camera
          cannot be fitted from clicks.
        </p>
      ) : (
        <>
          <div className="actions wrap">
            <button className="ghost" onClick={() => fileIn.current?.click()}>
              {photo ? 'Replace photo' : `Choose photo for ${slot.key}`}
            </button>
            <button
              className="ghost small"
              disabled={!history.length}
              onClick={undo}
            >
              Undo
            </button>
            <label>
              <input
                type="checkbox"
                checked={noSnap}
                onChange={(e) => setNoSnap(e.target.checked)}
              />{' '}
              No snap (touch; or Alt-click)
            </label>
            <button
              className="ghost small"
              disabled={!photo || !camera}
              onClick={exportClicks}
            >
              Export clicks
            </button>
            <button
              className="ghost small"
              disabled={!photo}
              onClick={() => importIn.current?.click()}
            >
              Import clicks
            </button>
          </div>
          <input
            ref={fileIn}
            type="file"
            accept="image/*,.dng,image/x-adobe-dng"
            aria-label={`Choose photo for ${slot.key}`}
            hidden
            onChange={(e) => {
              void onFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <input
            ref={importIn}
            type="file"
            accept=".json,application/json"
            aria-label={`Import clicks for ${slot.key}`}
            hidden
            onChange={(e) => {
              void importClicks(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          {err && <p className="note bad">{err}</p>}
          {msg && (
            <p className="note" role="status">
              {msg}
            </p>
          )}
          {photo ? (
            <>
              <p className="note">{hint}</p>
              <Schematic
                view={slot.view}
                worlds={[...(targets ?? []), ...checkWorlds]}
                done={Array.from({ length: nAll }, (_, i) => !!pts[i])}
                next={nextIdx}
                nFit={nFit}
              />
              <canvas
                ref={cvs}
                aria-label={`Photo ${slot.key}`}
                onPointerDown={onDown}
                onPointerMove={onMove}
                onPointerUp={onUp}
                onPointerCancel={onUp}
                onPointerLeave={() => drag.current === null && setLoupe(null)}
              />
              {loupe && (
                <Loupe
                  source={photo.canvas}
                  at={loupe.at}
                  snapped={loupe.snapped}
                  pos={loupe.pos}
                />
              )}
              {camera && (
                <div data-testid={`quality-${slot.key}`}>
                  <p className="note">
                    Camera fit: RMS {camera.rmsPx.toFixed(2)} px
                    {prec?.chi2
                      ? ` (chi-square ${prec.chi2.value.toFixed(1)} on ${prec.chi2.dof} dof, limit ${prec.chi2.block.toFixed(1)})`
                      : ''}
                    .{' '}
                    {checkClicks.length
                      ? `Check corners: ${prec!.checkErr.map((e, i) => `c${i + 1} ${e.toFixed(2)} px`).join(', ')} (limit 1.5).`
                      : 'Place the check corners to test the fit.'}
                  </p>
                  {prec && !prec.ok && (
                    <p className="note bad" role="alert">
                      {prec.problems.join('; ')}. {prec.retake}
                    </p>
                  )}
                  {prec?.ok &&
                    checkClicks.length === checkWorlds.length &&
                    checkWorlds.length > 0 && (
                      <p className="note" data-testid="quality-ok">
                        Precision rule met.
                      </p>
                    )}
                  <p className="note">
                    {windows.length} windows drawn:{' '}
                    {Object.entries(KIND_COLOUR).map(([k, c]) => (
                      <span
                        key={k}
                        style={{
                          color: c === '#ffffff' ? '#888' : c,
                          marginRight: 8,
                        }}
                      >
                        {k}
                      </span>
                    ))}
                  </p>
                  <div className="actions wrap">
                    <label>
                      Window{' '}
                      <select
                        aria-label="Window to exclude"
                        value={selWin}
                        onChange={(e) => setSelWin(e.target.value)}
                      >
                        <option value="">choose a window</option>
                        {windows.map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.id}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Reason{' '}
                      <select
                        aria-label="Exclusion reason"
                        value={reason}
                        onChange={(e) =>
                          setReason(e.target.value as ExclusionReason)
                        }
                      >
                        {EXCLUSION_REASONS.map((r) => (
                          <option key={r}>{r}</option>
                        ))}
                      </select>
                    </label>
                    {reason === 'other' && (
                      <input
                        aria-label="Other reason"
                        value={text}
                        onChange={(e) => setText(e.target.value)}
                      />
                    )}
                    <button
                      className="ghost small"
                      disabled={!selWin}
                      onClick={addExclusion}
                    >
                      Exclude window
                    </button>
                  </div>
                  {plate.plan && (
                    <div data-testid={`robust-${slot.key}`}>
                      <button
                        className="ghost small"
                        disabled={measuring}
                        onClick={measure}
                      >
                        {measuring ? 'Measuring...' : 'Measure windows'}
                      </button>
                      {robust && <RobustSummary robust={robust} />}
                    </div>
                  )}
                  {exclusions.length > 0 && (
                    <ul data-testid="exclusions">
                      {exclusions.map((x) => (
                        <li key={x.id}>
                          {x.id}: {x.reason}
                          {x.text ? ` (${x.text})` : ''}{' '}
                          <button
                            className="ghost small"
                            onClick={() =>
                              setExclusions((e) =>
                                e.filter((y) => y.id !== x.id),
                              )
                            }
                          >
                            Include again
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </>
          ) : (
            <p className="note">No photo yet.</p>
          )}
        </>
      )}
    </div>
  );
}

function setAt(a: Pts, i: number, v: MarkedPoint): Pts {
  const out = a.slice();
  out[i] = v;
  return out;
}

/** Class verdicts and the windows the measurement leaves out on its own. No colours, predictions or scores. */
function RobustSummary({
  robust,
}: {
  robust: { uncertainty: Record<string, WindowUncertainty>; view: ViewReport };
}) {
  const { view, uncertainty } = robust;
  const cut = Object.entries(uncertainty).filter(
    ([, u]) => u.status === 'excluded',
  );
  const weighted = Object.entries(uncertainty).filter(
    ([, u]) => u.status === 'weighted',
  );
  return (
    <div>
      <p className="note" data-testid="robust-field">
        Light field: {view.order ?? 'none'}
        {view.sigmaField !== undefined
          ? `, fitted to ${(100 * view.sigmaField).toFixed(1)}%`
          : ''}
        ; error common to all windows {view.common.dE.toFixed(2)} dE00 (limit
        0.5).
      </p>
      <ul data-testid="class-status">
        {Object.entries(view.classes).map(([c, v]) => (
          <li key={c}>
            {c}:{' '}
            {v.status === 'INCONCLUSIVE'
              ? 'INCONCLUSIVE'
              : v.weighted > 0
                ? 'measurable, weighted'
                : 'measurable'}{' '}
            ({v.kept} of {v.windows} kept, median {v.medianSigma.toFixed(2)}{' '}
            dE00)
          </li>
        ))}
      </ul>
      <p className="note">
        {weighted.length} windows weighted, {cut.length} left out.
      </p>
      {cut.length > 0 && (
        <ul data-testid="auto-exclusions">
          {cut.map(([id, u]) => (
            <li key={id}>
              {id}: auto: {u.reason ?? 'light uncertainty'} (
              {u.sigma.toFixed(1)} dE00)
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
