// One calibration photo: choose a file, click the first and last nub of each row, drag markers to
// fix them, and see how each row was normalized. Used for the wall photo (side view) and the
// optional roof photo (view from above, the cones); `kind` only changes the patch size and the hints.
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  NORM_LABEL,
  bandBoxes,
  measurePhoto,
  rowSpacing,
  nubCenters,
  patchSize,
  paperHalf,
  type ImageLike,
  type MeasuredNub,
  type PhotoKind,
  type Pt,
  type PhotoShot,
  type RowMeasurement,
} from '../lib/calibration/measure';
import {
  photoQuality,
  type QualityIssue,
} from '../lib/calibration/photoQuality';
import type { CalPlan } from '../lib/calibration/print';
import {
  supportsDisplayP3Canvas,
  type PhotoColorSpace,
} from '../lib/calibration/photoDecode';
import { PhotoIssues } from './PhotoIssues';
import { Loupe } from './Loupe';
import { bandMarkerZ } from '../lib/strip';
import type { RGB } from '../lib/color';
import { isDngFile, readDngFile } from '../lib/calibration/raw/file';

export const MAX_PX = 2400;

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
  /** decode warnings the user must see (a required DNG correction this page cannot apply) */
  warnings?: string[];
}
type Pick = { row: number; kind: 'first' | 'last' } | 'paper';
type Marker = 'paper' | { row: number; i: number };

export async function loadShot(
  file: Blob & { name?: string },
  rows: number,
  /** the dev tasks decode their JPEG as plain sRGB (the pipeline grid), whatever the display supports */
  forceSrgb = false,
): Promise<Photo> {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const s = Math.min(1, MAX_PX / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * s);
  canvas.height = Math.round(bmp.height * s);
  // Display P3 canvas where supported, so saturated colours of a P3 photo are not clipped to sRGB
  const colorSpace: PhotoColorSpace =
    !forceSrgb && supportsDisplayP3Canvas() ? 'display-p3' : 'srgb';
  const ctx = canvas.getContext('2d', {
    willReadFrequently: true,
    colorSpace,
  })!;
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  const d = ctx.getImageData(0, 0, canvas.width, canvas.height, { colorSpace });
  return {
    name: file.name ?? '',
    image: { width: d.width, height: d.height, data: d.data, colorSpace },
    canvas,
    rows: Array.from({ length: rows }, () => ({ centers: [] })),
  };
}

/** RAW path: a DNG is decoded to linear floats (no sRGB curve downstream); the canvas shows an sRGB copy. */
export async function loadDngShot(file: File, rows: number): Promise<Photo> {
  const { image, warnings } = await readDngFile(file, MAX_PX);
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const id = ctx.createImageData(image.width, image.height);
  id.data.set(image.data as Uint8ClampedArray);
  ctx.putImageData(id, 0, 0);
  return {
    name: file.name,
    image,
    canvas,
    rows: Array.from({ length: rows }, () => ({ centers: [] })),
    warnings,
  };
}

const withCenters = (m: RowMarks, n: number): RowMarks =>
  m.first && m.last
    ? { ...m, centers: nubCenters(m.first, m.last, n) }
    : { ...m, centers: [] };
const samePick = (a: Pick, b: Pick) =>
  a === b ||
  (a !== 'paper' && b !== 'paper' && a.row === b.row && a.kind === b.kind);

export interface PhotoMarkerProps {
  kind: PhotoKind;
  plan: CalPlan;
  bases?: { whiteBase?: RGB; blackBase?: RGB };
  /** called whenever the measured nubs change */
  onMeasured: (nubs: MeasuredNub[]) => void;
  /** called whenever the photo quality issues change (empty without a photo) */
  onQuality?: (issues: QualityIssue[]) => void;
  /** file button label (shown as "Replace photo" once one is loaded) */
  chooseLabel?: string;
  emptyText?: string;
  /** accessible name of the canvas */
  canvasLabel?: string;
  /** added to the nub numbers shown (a piece of a larger plan numbers its nubs from its first one) */
  labelOffset?: number;
}

export function PhotoMarker({
  kind,
  plan,
  bases,
  onMeasured,
  onQuality,
  chooseLabel = 'Choose photo',
  emptyText = 'No photo yet.',
  canvasLabel,
  labelOffset = 0,
}: PhotoMarkerProps) {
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
  const [err, setErr] = useState<string | null>(null);
  // pointer position in image px while placing or dragging a marker (drives the loupe)
  const [loupeAt, setLoupeAt] = useState<Pt | null>(null);
  const cvs = useRef<HTMLCanvasElement>(null);
  const drag = useRef<Marker | null>(null);
  const fileIn = useRef<HTMLInputElement>(null);
  const white = bases?.whiteBase;
  const black = bases?.blackBase;
  // banded plate, wall photo: three sample boxes per nub (K band, W band, colour); else one box
  const markerZ = kind === 'wall' && plan.bands ? bandMarkerZ(plan) : undefined;

  const shot = useMemo<PhotoShot | null>(
    () =>
      photo && {
        image: photo.image,
        paper: photo.paper,
        kind,
        markerZ,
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
    [photo, rowIdx, plan, kind, markerZ],
  );
  const measures = useMemo(
    () =>
      shot ? measurePhoto(shot, { whiteBase: white, blackBase: black }) : [],
    [shot, white, black],
  );
  const issues = useMemo(() => (shot ? photoQuality(shot) : []), [shot]);
  const onQualityRef = useRef(onQuality);
  onQualityRef.current = onQuality;
  useEffect(() => onQualityRef.current?.(issues), [issues]);
  const measured = useMemo(
    () => measures.flatMap((m) => (m && typeof m !== 'string' ? m.nubs : [])),
    [measures],
  );
  const onMeasuredRef = useRef(onMeasured);
  onMeasuredRef.current = onMeasured;
  useEffect(() => onMeasuredRef.current(measured), [measured]);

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
      const { halfW, halfH } = patchSize(
        m.centers[0],
        m.centers[n - 1],
        n,
        kind,
      );
      const spacing = rowSpacing(m.centers);
      m.centers.forEach((p, i) => {
        const end = i === 0 || i === n - 1;
        ctx.strokeStyle = end ? '#ff2d55' : '#ffd60a';
        if (markerZ !== undefined) {
          const b = bandBoxes(p, spacing, markerZ);
          // black band, white band, colour patch (labelled by the colour of the box)
          const draw = (x: typeof b.k, c: string) => {
            ctx.strokeStyle = c;
            ctx.strokeRect(
              x.cx - x.halfW,
              x.cy - x.halfH,
              2 * x.halfW,
              2 * x.halfH,
            );
          };
          draw(b.k, '#30d158');
          draw(b.w, '#0a84ff');
          draw(b.colour, end ? '#ff2d55' : '#ffd60a');
          ctx.fillStyle = '#000';
          ctx.fillText(
            String(rowIdx[r][i] + 1 + labelOffset),
            b.colour.cx - b.colour.halfW,
            b.colour.cy - b.colour.halfH - 3 * u,
          );
          ctx.fillStyle = '#ffd60a';
          ctx.fillText(
            String(rowIdx[r][i] + 1 + labelOffset),
            b.colour.cx - b.colour.halfW - u,
            b.colour.cy - b.colour.halfH - 4 * u,
          );
          return;
        }
        ctx.strokeRect(p.x - halfW, p.y - halfH, 2 * halfW, 2 * halfH);
        ctx.fillStyle = '#000';
        ctx.fillText(
          String(rowIdx[r][i] + 1 + labelOffset),
          p.x - halfW,
          p.y - halfH - 3 * u,
        );
        ctx.fillStyle = '#ffd60a';
        ctx.fillText(
          String(rowIdx[r][i] + 1 + labelOffset),
          p.x - halfW - u,
          p.y - halfH - 4 * u,
        );
      });
    });
  }, [photo, rowIdx, kind, markerZ, labelOffset]);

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
    const p = toImage(e);
    setLoupeAt(d || expected ? p : null);
    if (!d) return;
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
  const onLeave = () => {
    if (!drag.current) setLoupeAt(null);
  };

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setErr(null);
    try {
      setPhoto(
        await (isDngFile(f) ? loadDngShot : loadShot)(f, rowLens.length),
      );
      setPick(null);
    } catch (e) {
      setErr(`Failed: ${(e as Error).message ?? String(e)}`);
    }
  };

  const lastOf = (r: number) =>
    rowIdx[r][rowIdx[r].length - 1] + 1 + labelOffset;
  const target =
    kind === 'cone'
      ? 'the middle of the camera-facing slope of the cone of'
      : markerZ !== undefined
        ? 'the middle of the colour wall (above the white band, below the cone) of'
        : 'the middle of the vertical wall of';
  const hint = !expected
    ? 'Drag markers to fix them.'
    : expected === 'paper'
      ? 'Click the white paper.'
      : `Click ${target} nub ${
          expected.kind === 'first'
            ? rowIdx[expected.row][0] + 1 + labelOffset
            : lastOf(expected.row)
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
    <>
      <div className="actions wrap">
        <button className="ghost" onClick={() => fileIn.current?.click()}>
          {photo ? 'Replace photo' : chooseLabel}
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
        accept="image/*,.dng,image/x-adobe-dng"
        aria-label={chooseLabel}
        hidden
        onChange={(e) => {
          void onFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      {err && <p className="note bad">{err}</p>}
      {photo?.warnings?.map((w) => (
        <p key={w} className="note bad" role="alert">
          {w}
        </p>
      ))}
      {photo ? (
        <>
          <p className="note">{hint}</p>
          <canvas
            ref={cvs}
            aria-label={canvasLabel}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
            onPointerLeave={onLeave}
          />
          {loupeAt && <Loupe source={photo.canvas} at={loupeAt} />}
          <PhotoIssues issues={issues} labelOffset={labelOffset} />
          {photo.rows.map((m, r) => {
            const res = measures[r];
            const ok = res && typeof res !== 'string';
            return (
              <div key={r} className="rowinfo">
                <b>Row {r + 1}</b>{' '}
                {ok ? (
                  <span>
                    normalized by{' '}
                    {(res as RowMeasurement).nubs.some((n) => n.perNub)
                      ? `each nub's own black and white bands (${(res as RowMeasurement).nubs.filter((n) => n.perNub).length} of ${(res as RowMeasurement).nubs.length}; the rest by the row references)`
                      : NORM_LABEL[(res as RowMeasurement).method]}
                    {(res as RowMeasurement).reasons.length > 0 &&
                      ` (fallback: ${(res as RowMeasurement).reasons.join('; ')})`}
                  </span>
                ) : typeof res === 'string' ? (
                  <span className="bad">{res}</span>
                ) : (
                  <span>waiting for the first and last nub</span>
                )}
                {ok &&
                  (res as RowMeasurement).verticalCorrection &&
                  ' Light differs with height: the white band was corrected for it.'}
                {ok &&
                  (res as RowMeasurement).nubs
                    .filter((n) => n.warning)
                    .map((n) => (
                      <div key={n.index} className="note bad" role="alert">
                        Nub {n.index + 1 + labelOffset}: {n.warning}
                      </div>
                    ))}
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
        <p className="note">{emptyText}</p>
      )}
    </>
  );
}
