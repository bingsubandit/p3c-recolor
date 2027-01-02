// The photo of the calibration card: choose a file and the card is found automatically (a Web Worker, so the page
// stays responsive; lib/calibration/cardFinderClient.ts). The outline is drawn with four corner handles; drag a
// handle and the fine alignment is re-run from the dragged corners (unless "Snap corners to the card edges" is
// off, which keeps the corners exactly where they were put). When the card is not found, the reasons are shown
// and the four outer corners (top left, top right, bottom right, bottom left) are clicked by hand, as before
// ("Place corners by hand" does that on request). Optionally the white paper is marked. The sample windows
// of every cell and strip are drawn from the layout through the corners (lib/calibration/cardMeasure.ts).
import { hexToLin } from '../lib/color';
import { toDisplayHex } from '../lib/optimizer';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  measureCard,
  cardHomography,
  cardQuality,
  cardReadings,
  cellStrips,
  cellWin,
  project,
  stripWin,
  type CardMeasurement,
  type Corners,
} from '../lib/calibration/cardMeasure';
import { outlineFault } from '../lib/calibration/cardEnds';
import { cardSide } from '../lib/calibration/cardSide';
import { needsWhitePaper } from './calibrationShared';
import { FRONT_NOTE } from '../lib/calibration/photoText';
import { CARD, type CardPlan } from '../lib/calibration/card';
import {
  paperHalf,
  type MeasuredNub,
  type NormMethod,
  type Pt,
} from '../lib/calibration/measure';
import type { QualityIssue } from '../lib/calibration/photoQuality';
import type { RGB } from '../lib/color';
import { loadDngShot, loadShot } from '../lib/calibration/photoLoad';
import {
  nearestWithin,
  reachInImage,
  toImagePoint,
} from '../lib/ui/canvasPick';
import { isDngFile } from '../lib/calibration/raw/file';
import { DngError } from '../lib/calibration/raw/errors';
import { detectCardInPhoto } from '../lib/calibration/cardFinderClient';
import { refusalMessage } from '../lib/calibration/cardDetectJob';
import {
  finderRefusal,
  needsRetake,
  shortIssue,
} from '../lib/calibration/cardFinder';
import { withoutCovered } from '../lib/calibration/misses';
import { withOwnBlackStrips, type ShotInput } from '../lib/calibration/photos';
import { PhotoIssues } from './PhotoIssues';
import { Loupe, LOUPE_SIZE, loupePos } from './Loupe';
import { PHOTO_HINT } from './CalibrationSteps';
import {
  Button,
  Checkbox,
  Disclosure,
  DropZone,
  FilePicker,
  Icon,
  Message,
} from '../ui';

/** The side of a touch target on a phone (the app's button size there, styles/ui.css). */
const TOUCH_TARGET_PX = 44;
const CORNER_NAMES = ['top left', 'top right', 'bottom right', 'bottom left'];
/** What the colours of a card photo are read against, in the dialog's words. */
const READ_AGAINST: Record<NormMethod, string> = {
  kw: "the card's black and white strips",
  paper: 'the white paper',
  white: 'the white strips only',
  black: 'the black strips only',
};
export const PHOTO_TYPES = 'image/*,.dng,image/x-adobe-dng';
const ONE_COLUMN_NOTE =
  'This card has one column, which the app cannot find reliably.';

type Loaded = Awaited<ReturnType<typeof loadShot>>;
type Marker = 'paper' | number;
/** finding: the detector is running; found: its corners (or the user's tweak of them) are shown; manual: four clicks */
type Phase = 'finding' | 'found' | 'manual';

/** What a photo list needs to know of one marker. */
export interface MarkerInfo {
  /** a small JPEG of the photo (data URL), or null while there is none */
  thumb: string | null;
  /** no photo yet, or the phase of the marker */
  state: 'empty' | Phase;
  /** cells measured from this photo */
  cells: number;
  /** the card is being searched for, or its corners snapped: the reading is not finished */
  running?: boolean;
}

/** A 120 px wide JPEG of the photo for the photo list; null where canvases cannot encode. */
function thumbOf(src: HTMLCanvasElement): string | null {
  try {
    const w = 120,
      c = document.createElement('canvas');
    c.width = w;
    c.height = Math.max(1, Math.round((src.height / src.width) * w));
    c.getContext('2d')?.drawImage(src, 0, 0, c.width, c.height);
    return c.toDataURL?.('image/jpeg', 0.6) || null;
  } catch {
    return null;
  }
}

/** A small drawing of the card (cells in their predicted colours) with the four corners numbered. */
export function CardExample({
  plan,
  cur,
  corners = true,
  label,
  testId = 'card-example',
  children,
}: {
  plan: CardPlan;
  /** corner to click now (0-3; others: none) */
  cur: number;
  /** the numbered corner marks */
  corners?: boolean;
  /** what the drawing shows, when it is not the plain card */
  label?: string;
  testId?: string;
  /** drawn over the card; `s` is drawing units per card mm */
  children?: (s: number) => React.ReactNode;
}) {
  const W = 300,
    s = W / plan.width,
    H = plan.height * s;
  const pts = [
    [0, 0],
    [W, 0],
    [W, H],
    [0, H],
  ];
  return (
    <svg
      role="img"
      aria-label={
        label ??
        (corners
          ? 'Example: the four outer corners of the card'
          : 'The calibration card')
      }
      viewBox={`-14 -14 ${W + 28} ${H + 28}`}
      width={W + 28}
      data-testid={testId}
    >
      {plan.strips.map((st, i) => (
        <rect
          key={`s${i}`}
          x={st.u0 * s}
          y={0}
          width={(st.u1 - st.u0) * s}
          height={H}
          fill={st.kind === 'black' ? '#151515' : '#f2f2f2'}
          stroke="#888"
          strokeWidth={0.4}
        />
      ))}
      {plan.nubs.slice(0, plan.cells).map((n) => (
        <g key={n.index}>
          <rect
            x={n.u0 * s}
            y={n.v0 * s}
            width={(n.u1 - n.u0) * s}
            height={(n.v1 - n.v0) * s}
            fill={toDisplayHex(hexToLin(n.hex))}
            stroke="#888"
            strokeWidth={0.4}
          />
          <text
            x={(n.u0 + n.u1) * s * 0.5}
            y={(n.v0 + n.v1) * s * 0.5 + 3}
            fontSize={9}
            textAnchor="middle"
            fill="#fff"
            stroke="#000"
            strokeWidth={0.3}
          >
            {n.index + 1}
          </text>
        </g>
      ))}
      {corners &&
        pts.map(([x, y], i) => (
          <g key={i}>
            <circle
              cx={x}
              cy={y}
              r={i === cur ? 8 : 5}
              fill={i === cur ? '#ff2d55' : '#ffd60a'}
              stroke="#000"
              strokeWidth={0.6}
            />
            <text
              x={x + (i === 0 || i === 3 ? -11 : 11)}
              y={y + (i < 2 ? -6 : 14)}
              fontSize={11}
              textAnchor="middle"
              fill="currentColor"
            >
              {i + 1}
            </text>
          </g>
        ))}
      {children?.(s)}
    </svg>
  );
}

export interface CardMarkerProps {
  plan: CardPlan;
  bases?: { whiteBase?: RGB; blackBase?: RGB };
  onMeasured: (nubs: MeasuredNub[]) => void;
  onQuality?: (issues: QualityIssue[]) => void;
  /** the thumbnail, phase and cell count, for the photo list of the dialog */
  onInfo?: (info: MarkerInfo) => void;
  canvasLabel?: string;
  /** the photo as it is read now, for the picture a calibration keeps; null while there is none */
  onShot?: (shot: ShotInput | null) => void;
  /** a photo chosen elsewhere, read when the marker mounts */
  file?: File;
}

export function CardMarker({
  plan,
  bases,
  onMeasured,
  onQuality,
  onInfo,
  canvasLabel = 'Photo of the card',
  onShot,
  file,
}: CardMarkerProps) {
  const [thumb, setThumb] = useState<string | null>(null);
  const [photo, setPhoto] = useState<Loaded | null>(null);
  const [corners, setCornersRaw] = useState<Pt[]>([]);
  /** covariance of the corners when they are the detector's result; undefined for corners placed by hand (guards G3) */
  const [cornerCov, setCornerCov] = useState<number[][] | undefined>();
  /** cells the detector saw something lie over, of its own corners */
  const [covered, setCovered] = useState<{ row: number; col: number }[]>();
  /** corners set by the user (a click, a drag, clearing) have no detector covariance */
  const setCorners: typeof setCornersRaw = (c) => {
    setCornerCov(undefined);
    setCovered(undefined);
    setCornersRaw(c);
  };
  const [paper, setPaper] = useState<Pt | undefined>();
  const [missingK, setMissingK] = useState(false);
  const [missingW, setMissingW] = useState(false);
  const [pick, setPick] = useState<Marker | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loupeAt, setLoupeAt] = useState<Pt | null>(null);
  /** where a touch loupe sits (above the finger); undefined for a mouse */
  const [loupeBox, setLoupeBox] = useState<{ left: number; top: number }>();
  /** on-screen width of the photo: what is drawn on it is sized in screen pixels */
  const [shownWidth, setShownWidth] = useState(0);
  const [phase, setPhase] = useState<Phase>('manual');
  /** why the last automatic search was refused (plain language), or a note on a re-alignment */
  const [detectNote, setDetectNote] = useState<string | null>(null);
  const [refining, setRefining] = useState(false);
  /** how far the search is, 0..1; only the next finder says */
  const [found, setFound] = useState<number | null>(null);
  /** a corner is being dragged */
  const [dragging, setDragging] = useState(false);
  const [snap, setSnap] = useState(true);
  /** the user opened or closed "Adjust"; null: it opens by itself */
  const [adjust, setAdjust] = useState<boolean | null>(null);
  const job = useRef<AbortController | null>(null);
  /** the search of the whole photo found no card: snapping hand clicks would only repeat the refusal */
  const searchRefused = useRef(false);
  const cvs = useRef<HTMLCanvasElement>(null);
  const drag = useRef<Marker | null>(null);
  const fileIn = useRef<HTMLInputElement>(null);
  const white = bases?.whiteBase;
  const black = bases?.blackBase;
  const full = corners.length === 4;
  const hasK = plan.refs.black !== undefined,
    hasW = plan.refs.white !== undefined;

  /** the reading with what it was made from, for the picture a calibration keeps */
  type Live = {
    result: CardMeasurement | string;
    shot: Omit<ShotInput, 'front' | 'side' | 'issues' | 'result'>;
  };
  const liveShot = useMemo<Live | null>(() => {
    if (!photo || !full) return null;
    const verdicts: Record<string, string> = {};
    const shot = {
      image: photo.image,
      below: photo.below,
      corners: corners as Corners,
      cornerCov,
      paper,
      missing: { black: missingK, white: missingW },
      verdicts,
      raw: photo.raw,
      warnings: photo.warnings,
    };
    let result: CardMeasurement | string;
    try {
      result = measureCard(
        {
          image: photo.image,
          corners: corners as Corners,
          cornerCov,
          paper,
          missing: { black: missingK, white: missingW },
        },
        plan,
        { whiteBase: white, blackBase: black },
        verdicts,
      );
      result = withoutCovered(
        withOwnBlackStrips(result, shot, plan),
        plan,
        covered,
      );
    } catch (e) {
      result = (e as Error).message;
    }
    return { result, shot };
  }, [
    photo,
    full,
    corners,
    cornerCov,
    covered,
    paper,
    missingK,
    missingW,
    plan,
    white,
    black,
  ]);
  // While a corner is dragged or being snapped, the corners have no covariance (a click is 1.5 px), so every window
  // would fail G3 at once and the table below the photo would collapse and move the photo under the pointer. The
  // last settled reading stays on screen until the snap has finished; a snap that fails leaves the hand corners, which
  // are then read (and refused) on their own.
  const settled = useRef<Live | null>(null);
  const pending = dragging || refining;
  if (!pending || settled.current === null) settled.current = liveShot;
  const current = pending ? settled.current : liveShot;
  const result = current?.result ?? null;
  /** the user says the photo shows the front, against the colours */
  const [isFront, setIsFront] = useState(false);
  const read = useMemo(
    () =>
      result && typeof result !== 'string' ? cardReadings(result, plan) : [],
    [result, plan],
  );
  // which face the colours show (cardSide.ts); a photo of the back gives no readings
  const side = useMemo(
    () => (read.length ? cardSide(read, plan).side : undefined),
    [read, plan],
  );
  const back = side === 'back' && !isFront;
  // an outline that is not on the card reads the wrong cells (cardEnds.ts): no readings
  const fault = useMemo(
    () =>
      current && typeof current.result !== 'string'
        ? outlineFault(current.shot.image, current.shot.corners, plan)
        : undefined,
    [current, plan],
  );
  const issues = useMemo<QualityIssue[]>(() => {
    const out = result ? cardQuality(result, plan) : [];
    if (back)
      out.unshift({
        code: 'back-of-card',
        severity: 'block',
        nubs: [],
        message:
          'This is the back of the card (its patches are mirrored): take a photo of the front.',
        retake: FRONT_NOTE,
      });
    if (fault)
      out.unshift({
        code: 'outline-off',
        severity: 'block',
        nubs: [],
        message: fault.edge
          ? `The card is cut off at the ${fault.edge}.`
          : "The outline is not on the card's ends.",
        retake: 'Retake with the whole card in frame, or re-mark the corners.',
      });
    if (!result || typeof result === 'string') return out;
    return out.map((i) => shortIssue(i, result.reasons));
  }, [result, plan, back, fault]);
  const onQualityRef = useRef(onQuality);
  onQualityRef.current = onQuality;
  useEffect(() => onQualityRef.current?.(issues), [issues]);
  const nubs = useMemo(() => (back || fault ? [] : read), [back, fault, read]);
  const onMeasuredRef = useRef(onMeasured);
  onMeasuredRef.current = onMeasured;
  useEffect(() => onMeasuredRef.current(nubs), [nubs]);
  const onShotRef = useRef(onShot);
  onShotRef.current = onShot;
  useEffect(
    () =>
      onShotRef.current?.(
        current
          ? {
              ...current.shot,
              result: current.result,
              front: isFront,
              side,
              issues,
            }
          : null,
      ),
    [current, isFront, side, issues],
  );
  useEffect(() => () => onShotRef.current?.(null), []);
  const onInfoRef = useRef(onInfo);
  onInfoRef.current = onInfo;
  useEffect(
    () =>
      onInfoRef.current?.({
        thumb,
        state: photo ? phase : 'empty',
        cells: nubs.length,
        running: !!photo && (phase === 'finding' || refining),
      }),
    [thumb, photo, phase, nubs.length, refining],
  );

  useEffect(() => {
    const c = cvs.current;
    if (!c || typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(() => setShownWidth(c.clientWidth));
    watch.observe(c);
    return () => watch.disconnect();
  }, [photo]);

  // ---- canvas drawing ------------------------------------------------------------------------
  useEffect(() => {
    const c = cvs.current;
    if (!c || !photo) return;
    c.width = photo.canvas.width;
    c.height = photo.canvas.height;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(photo.canvas, 0, 0);
    const u = c.width / 1000;
    // text and markers are never smaller on screen than the app's own text, however small the photo is shown
    const screenPx = shownWidth ? c.width / shownWidth : 0;
    const textPx = (parseFloat(getComputedStyle(c).fontSize) || 0) * screenPx;
    const font = Math.max(10, 14 * u, textPx);
    ctx.lineWidth = Math.max(1, 1.5 * u, screenPx);
    ctx.font = `bold ${font}px sans-serif`;
    /** Text with a dark or light edge, centred on (x, y) and kept inside the photo. */
    const label = (
      text: string,
      x: number,
      y: number,
      colour: string,
      edge: string,
    ) => {
      const half = (ctx.measureText?.(text)?.width ?? 0) / 2;
      const at: [number, number] = [
        Math.min(Math.max(x, half), c.width - half),
        Math.min(Math.max(y, font / 2), c.height - font / 2),
      ];
      const width = ctx.lineWidth;
      const stroke = ctx.strokeStyle;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = font / 4;
      ctx.strokeStyle = edge;
      ctx.strokeText?.(text, ...at);
      ctx.fillStyle = colour;
      ctx.fillText(text, ...at);
      ctx.lineWidth = width;
      ctx.strokeStyle = stroke;
    };
    const dot = (p: Pt, i: number) => {
      const r = Math.max(5 * u, textPx / 2);
      ctx.fillStyle = '#ff2d55';
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, 2 * Math.PI);
      ctx.fill();
      // the corner's number sits outside the card
      label(
        String(i + 1),
        p.x + (i === 0 || i === 3 ? -1 : 1) * (r + font / 2),
        p.y + (i < 2 ? -1 : 1) * (r + font / 2),
        '#000',
        '#fff',
      );
    };
    if (paper) {
      const h = paperHalf(photo.image);
      ctx.strokeStyle = '#0a84ff';
      ctx.strokeRect(paper.x - h, paper.y - h, 2 * h, 2 * h);
      label('paper', paper.x, paper.y - h - font / 2, '#0a84ff', '#fff');
    }
    corners.forEach(dot);
    const H = full
      ? cardHomography(plan.width, plan.height, corners as Corners)
      : null;
    if (!H) return;
    const quad = (w: { u0: number; u1: number; v0: number; v1: number }) => {
      const q = [
        project(H, w.u0, w.v0),
        project(H, w.u1, w.v0),
        project(H, w.u1, w.v1),
        project(H, w.u0, w.v1),
      ];
      ctx.beginPath();
      q.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
      ctx.stroke();
    };
    ctx.strokeStyle = '#ff2d55';
    quad({ u0: 0, u1: plan.width, v0: 0, v1: plan.height });
    for (const n of plan.nubs.slice(0, plan.cells)) {
      ctx.strokeStyle = '#ffd60a';
      quad(cellWin(n));
      const { k, w } = cellStrips(plan, n.col);
      const v0 = (n.v0 + n.v1) / 2 - CARD.patch / 2,
        v1 = v0 + CARD.patch;
      if (k.nub >= 0) {
        ctx.strokeStyle = '#30d158';
        quad(stripWin(k, v0, v1));
      }
      if (w.nub >= 0) {
        ctx.strokeStyle = '#0a84ff';
        quad(stripWin(w, v0, v1));
      }
    }
    // the numbers last, over every outline
    for (const n of plan.nubs.slice(0, plan.cells)) {
      const at = project(H, (n.u0 + n.u1) / 2, (n.v0 + n.v1) / 2);
      label(String(n.index + 1), at.x, at.y, '#ffd60a', '#000');
    }
  }, [photo, corners, paper, plan, full, shownWidth]);

  const toImage = (e: React.PointerEvent): Pt => toImagePoint(cvs.current!, e);
  const expected: Marker | null =
    pick ?? (corners.length < 4 ? corners.length : null);
  const place = (m: Marker, p: Pt) => {
    if (m === 'paper') setPaper(p);
    else
      setCorners((c) =>
        c.map((q, i) => (i === m ? p : q)).concat(m === c.length ? [p] : []),
      );
  };
  const onDown = (e: React.PointerEvent) => {
    if (!photo || phase === 'finding') return;
    const p = toImage(e);
    const c = cvs.current!;
    if (!pick) {
      const cand: { key: Marker; at: Pt }[] = corners.map((q, i) => ({
        key: i,
        at: q,
      }));
      if (paper) cand.push({ key: 'paper', at: paper });
      const reach = e.pointerType === 'touch' ? TOUCH_TARGET_PX / 2 : 14;
      const hit = nearestWithin(cand, p, reachInImage(c, reach));
      if (hit !== null) {
        drag.current = hit;
        setDragging(true);
        cancelJob();
        c.setPointerCapture(e.pointerId);
        return;
      }
    }
    if (expected === null) return;
    setPick(null);
    place(expected, p);
    // the fourth corner of a hand-marked card: snap the four clicks to the card edges like a dragged corner, so the
    // measurement has the detector's covariance (G3) instead of the 1.5 px of a click
    if (snap && !searchRefused.current && expected !== 'paper') {
      const c4 = corners.map((q, i) => (i === expected ? p : q));
      if (expected === corners.length) c4.push(p);
      if (c4.length === 4) void refine(c4 as Corners);
    }
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    const p = toImage(e);
    setLoupeAt(d !== null || expected !== null ? p : null);
    setLoupeBox(
      e.pointerType === 'touch'
        ? loupePos(
            e.clientX,
            e.clientY,
            true,
            LOUPE_SIZE,
            window.innerWidth,
            window.innerHeight,
          )
        : undefined,
    );
    if (d !== null) place(d, p);
  };
  const onUp = () => {
    const d = drag.current;
    drag.current = null;
    setDragging(false);
    if (
      d !== null &&
      d !== 'paper' &&
      phase !== 'finding' &&
      snap &&
      full &&
      !searchRefused.current
    )
      void refine(corners as Corners);
  };
  const cancelJob = () => {
    job.current?.abort();
    job.current = null;
    setRefining(false);
  };
  useEffect(() => () => job.current?.abort(), []);
  /** Search the whole photo for the card; refused: say why and fall back to the four clicks. */
  const find = async (shot: Loaded) => {
    cancelJob();
    const ctl = (job.current = new AbortController());
    setPhase('finding');
    setDetectNote(null);
    setCorners([]);
    searchRefused.current = false;
    // hand corners are still snapped: the fine alignment from the clicks does not search
    if (plan.cols < CARD.minCols) {
      setPhase('manual');
      setDetectNote(ONE_COLUMN_NOTE);
      return;
    }
    setFound(null);
    try {
      const d = await detectCardInPhoto(shot.image, plan, {
        f35: shot.f35,
        signal: ctl.signal,
        onProgress: setFound,
      });
      if (d.corners) {
        setCorners(d.corners);
        setCornerCov(d.cov);
        setCovered(d.covered);
        setPhase('found');
      } else {
        searchRefused.current = true;
        setPhase('manual');
        setDetectNote(finderRefusal(d.reasons));
      }
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
      searchRefused.current = true;
      setPhase('manual');
      setDetectNote(
        `Couldn't find the card: automatic detection failed (${(e as Error).message}).`,
      );
    }
  };
  /** After a corner was dragged: re-run the fine alignment from the user's corners. */
  const refine = async (from: Corners) => {
    if (!photo) return;
    cancelJob();
    const ctl = (job.current = new AbortController());
    setRefining(true);
    try {
      const d = await detectCardInPhoto(photo.image, plan, {
        f35: photo.f35,
        from,
        signal: ctl.signal,
      });
      if (d.corners) {
        setCorners(d.corners);
        setCornerCov(d.cov);
        setCovered(d.covered);
        setDetectNote(null);
      } else
        setDetectNote(
          `Kept your corners: they could not be snapped to the card edges (${refusalMessage(d.reasons).replace(/^Couldn't find the card: /, '').replace(/\.$/, '')}).`,
        );
      setRefining(false);
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setRefining(false);
    }
  };
  const byHand = () => {
    cancelJob();
    setPhase('manual');
    setDetectNote(null);
    setCorners([]);
    setPick(null);
  };
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setErr(null);
    try {
      const shot = await (isDngFile(f) ? loadDngShot : loadShot)(f, 0);
      setPhoto(shot);
      setIsFront(false);
      setAdjust(null);
      setThumb(thumbOf(shot.canvas));
      setCorners([]);
      setPick(null);
      void find(shot);
    } catch (e) {
      // a DNG failure carries its own plain message; the browser's wording for anything else differs between
      // engines and means nothing to the user
      if (e instanceof DngError) {
        setErr(e.message);
        return;
      }
      setErr(
        "Couldn't read that file as a photo. Choose an image file (JPEG or PNG).",
      );
    }
  };

  const readFile = useRef(onFile);
  readFile.current = onFile;
  useEffect(() => void readFile.current(file), [file]);

  const hint =
    expected === 'paper'
      ? 'Click the white paper.'
      : expected === null
        ? 'Drag a marker to fix it.'
        : `Click the ${CORNER_NAMES[expected]} outer corner of the card (corner ${expected + 1} of 4).`;
  const ok = result && typeof result !== 'string' ? result : null;
  const colourNubs = ok?.nubs.filter((n) => n.index < plan.cells) ?? [];
  const beside = colourNubs.filter((n) => n.perNub).length;
  // a refused photo shows its refusal and nothing that repeats it
  const refusal = issues.find((i) => i.severity === 'block');
  // unread patches and sections are marked on the picture of the card (MissMap); a refusal still says so here
  const said = issues.filter(
    (i) =>
      i.severity === 'block' ||
      (i.code !== 'cell-unreadable' && i.code !== 'clipped-highlights'),
  );
  // open by itself when there is something to do in it
  const adjustOpen =
    adjust ?? (phase === 'manual' || (needsWhitePaper() && !paper));

  return (
    <>
      {photo ? (
        <>
          <div className="ca-row">
            <Button icon="image" onClick={() => fileIn.current?.click()}>
              Replace photo
            </Button>
          </div>
          <FilePicker
            ref={fileIn}
            accept={PHOTO_TYPES}
            aria-label="Choose photo"
            onChange={(e) => {
              void onFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </>
      ) : (
        <DropZone
          label="Choose photo"
          hint={PHOTO_HINT}
          icon="camera"
          accept={PHOTO_TYPES}
          onFile={(f) => void onFile(f)}
        />
      )}
      {/* above the photo, where it is seen without scrolling; its height is reserved, so a status that changes does not move the photo */}
      <div className="card-status">
        {photo && (
          <PhotoIssues
            issues={refusal ? [refusal] : said}
            noun="patch"
            short
          />
        )}
        {side === 'back' && (
          <Checkbox
            checked={isFront}
            onChange={(e) => setIsFront(e.target.checked)}
          >
            I am sure this is the front
          </Checkbox>
        )}
        {err && <Message kind="error">{err}</Message>}
        {photo?.warnings?.map((w) => (
          <p key={w} className="note bad" role="alert">
            {w}
          </p>
        ))}
        {photo && phase === 'finding' && (
          <p className="note" role="status">
            <span className="spinner" aria-hidden="true" /> Finding the card…
            {found !== null && (
              <>
                {' '}
                {Math.round(found * 100)}%
                <progress
                  className="vh"
                  value={found}
                  max={1}
                  aria-label="Finding the card"
                />
              </>
            )}
          </p>
        )}
        {photo && phase !== 'finding' && (
          <>
            {refining && (
              <p className="note" role="status">
                <span className="spinner" aria-hidden="true" /> Snapping the
                corners to the card edges…
              </p>
            )}
            {!refusal && !refining && phase === 'found' && (
              <p className="note found" data-testid="card-found" role="status">
                <Icon name="circle-check" />
                Card found. Check 1 is on the first patch.
              </p>
            )}
            {!refusal && side === 'unknown' && (
              <p className="note" data-testid="card-side-unknown">
                The colours cannot tell which side this is. {FRONT_NOTE}
              </p>
            )}
            {detectNote && !(phase === 'manual' && full) && (
              <p
                className={phase === 'manual' ? 'note bad' : 'note'}
                role={phase === 'manual' ? 'alert' : 'status'}
              >
                {detectNote}
                {phase === 'manual' &&
                  !/its back|corners .*below/.test(detectNote) &&
                  ' Click the four outer corners of the card by hand.'}
              </p>
            )}
            {(expected === 'paper' || (!refusal && phase === 'manual')) && (
              <p className="note hint">{hint}</p>
            )}
          </>
        )}
      </div>
      {photo && (
        <div className="canvas-wrap">
          <canvas
            ref={cvs}
            aria-label={canvasLabel}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
            onPointerLeave={() => !drag.current && setLoupeAt(null)}
          />
        </div>
      )}
      {photo && (
        <>
          {loupeAt && (
            <Loupe source={photo.canvas} at={loupeAt} pos={loupeBox} />
          )}
          <Disclosure title="Adjust" open={adjustOpen} onToggle={setAdjust}>
            <div className="ca-row">
              {phase === 'manual' && plan.cols >= CARD.minCols && (
                <Button variant="quiet" onClick={() => void find(photo)}>
                  Find the card automatically
                </Button>
              )}
              {phase !== 'manual' && (
                <Button variant="quiet" icon="crosshair" onClick={byHand}>
                  Place corners by hand
                </Button>
              )}
              {phase === 'manual' &&
                [0, 1, 2, 3].map((i) => (
                  <Button
                    key={i}
                    variant="quiet"
                    size="sm"
                    onClick={() => {
                      setCorners((c) => c.slice(0, i));
                      setPick(null);
                    }}
                    aria-label={`Re-pick the ${CORNER_NAMES[i]} corner`}
                    disabled={corners.length <= i}
                  >
                    Re-pick corner {i + 1}
                  </Button>
                ))}
              <Button
                variant="quiet"
                icon={paper ? 'square-check' : 'square'}
                onClick={() => setPick('paper')}
              >
                {paper ? 'Re-pick paper' : 'Mark white paper'}
              </Button>
            </div>
            {!paper && !(hasK && hasW) && needsWhitePaper() && (
              <p className="note" data-testid="paper-hint">
                Mark the white paper: this set cannot be read without it.
              </p>
            )}
            {phase === 'found' && (
              <p className="note">Drag a corner if the outline is off.</p>
            )}
            {phase === 'manual' && full && refusal && !needsRetake(refusal) && (
              <p>{hint}</p>
            )}
            {(phase === 'found' || full) && (
              <Checkbox
                checked={snap}
                onChange={(e) => setSnap(e.target.checked)}
              >
                Snap corners to the card edges after I move one
              </Checkbox>
            )}
            <div className="rowinfo">
              {!refusal && ok && (
                <span>
                  Colours read using{' '}
                  {beside
                    ? `the black and white strips next to each patch (${beside} of ${plan.cells}${beside < colourNubs.length ? "; the others use all the card's strips" : ''})`
                    : READ_AGAINST[ok.method]}
                  {ok.reasons.length > 0 &&
                    ` (fallback: ${ok.reasons.join('; ')})`}
                </span>
              )}
              {ok?.nubs
                .filter((n) => n.warning)
                .map((n) => (
                  <div key={n.index} className="note bad" role="alert">
                    Patch {n.index + 1}: {n.warning}
                  </div>
                ))}
              {hasK !== hasW && (
                <p className="note">
                  Tick only if a strip on your print is covered, damaged or
                  misprinted. Colours are then read against the white paper, so
                  mark it too.
                </p>
              )}
              {hasK && !hasW && (
                <Checkbox
                  checked={missingK}
                  onChange={(e) => setMissingK(e.target.checked)}
                >
                  black strips unusable
                </Checkbox>
              )}
              {hasW && !hasK && (
                <Checkbox
                  checked={missingW}
                  onChange={(e) => setMissingW(e.target.checked)}
                >
                  white strips unusable
                </Checkbox>
              )}
            </div>
          </Disclosure>
        </>
      )}
    </>
  );
}
