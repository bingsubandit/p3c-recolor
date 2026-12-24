// One plate v3 photo slot (a piece seen from F or T): load the photo, click the registered corners one at a time
// (each snaps to the real corner, with a loupe), fit the camera, and see every window drawn on the photo. The boxes
// cannot be moved one by one: they follow the camera points only. A single window can be excluded with a reason.
// No measured colours, predictions or scores are shown here (honest evaluation).
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type Ref,
} from 'react';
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
import type { ClickPoint, V3 } from '../lib/calibration/v3/types';
import type { ImageLike, Pt } from '../lib/calibration/measure';
import type { LensWarp } from '../lib/calibration/raw/lens';
import { isDngFile } from '../lib/calibration/raw/file';
import { CornerDiagram } from './CornerDiagram';
import { Loupe, LOUPE_SIZE, loupePos } from './Loupe';
import { loadDngShot, loadShot } from '../lib/calibration/photoLoad';
import {
  nearestWithin,
  reachInImage,
  toImagePoint,
} from '../lib/ui/canvasPick';
import { BUILD_ID } from '../lib/buildId';

/** A photo supplied by the dev page instead of picked from disk (see lib/devTasks.ts). */
export interface PresetPhoto {
  url: string;
  /** name and hash written into exported clicks: the source DNG, whose decoded grid the JPEG is */
  name: string;
  sha256: string;
  /** committed points to start from (review tasks) */
  points?: Pts;
  /** exported file is `${exportKey}.clicks.json` */
  exportKey?: string;
  /** a photo chosen on this device (dev tops task): decoded here, never fetched or stored; the hash is computed here */
  file?: File;
}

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
  lens?: LensWarp;
}
type Pts = (MarkedPoint | undefined)[];

/** What the marker tells its parent (the dev page's step panel) after every change. */
export interface MarkerState {
  /** the corner being asked for or looked at now: the selected one, else the first not placed; -1 = all done */
  cur: number;
  /** the corner selected by dragging it or by `goTo`, null when following the first unplaced one */
  active: number | null;
  nFit: number;
  nAll: number;
  placed: boolean[];
  labels: string[];
  checkLabels: string[];
  canUndo: boolean;
  canExport: boolean;
  /** the photo is loaded and drawn */
  hasPhoto: boolean;
  /** the corner positions of the plate, for a diagram */
  worlds: V3[];
  /** the corners placed so far, and the decoded photo they lie on */
  points: Pts;
  image?: ImageLike;
  lens?: LensWarp;
}
/** Handle for a parent that drives the marker (step buttons). */
export interface MarkerControl {
  /** select corner i (placed, or the first unplaced one); null = follow the first unplaced corner */
  goTo(i: number | null): void;
  /** take corner i off and ask for it again */
  replace(i: number): void;
  undo(): void;
  /** take every corner off */
  clear(): void;
  /** in every round of `size` corners, corner i becomes the one clicked as corner i + shift (undo follows) */
  renumber(shift: number, size: number): void;
  exportClicks(extra?: {
    overlayConfirmed: boolean;
    renumbered?: number;
  }): void;
}

const LOUPE_SIZE_V3 = Math.max(LOUPE_SIZE, 200);
const ZOOM_MIN = 1,
  ZOOM_MAX = 12;
const clampZoom = (z: number) => Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, z));

export function V3PhotoMarker({
  plate,
  slot,
  preset,
  onState,
  controlRef,
  hideDiagram,
  shadowed,
  simple,
  outlines,
  hideFirstRound,
}: {
  plate: PlateDescriptor;
  slot: Slot;
  preset?: PresetPhoto;
  onState?: (s: MarkerState) => void;
  controlRef?: Ref<MarkerControl>;
  /** the parent shows its own diagram */
  hideDiagram?: boolean;
  /** T1 dev tasks: the units judged to be in a shadow (written to the export); null = not answered yet (blocks export) */
  shadowed?: string[] | null;
  /** the parent gives the instructions and controls: photo and zoom only, clicks taken as placed (no snap) */
  simple?: boolean;
  /** quadrilaterals (image px) drawn on the photo, for the user to compare with its edges */
  outlines?: Pt[][];
  /** clicks in two rounds of this many corners: the first round's marks are hidden while the second is clicked */
  hideFirstRound?: number;
}) {
  const targets = useMemo(() => plate.targets(slot), [plate, slot]);
  const labels = useMemo(() => plate.targetLabels(slot), [plate, slot]);
  const checkLabels = useMemo(
    () => plate.checkLabels?.(slot) ?? [],
    [plate, slot],
  );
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
  const [loupe, setLoupe] = useState<{
    at: Pt;
    snapped?: Pt;
    pos?: { left: number; top: number };
  } | null>(null);
  // the corner the parent or a drag selected (null: follow the first corner not placed yet)
  const [active, setActive] = useState<number | null>(null);
  const [zoom, setZoom] = useState(1);
  const [vpW, setVpW] = useState(0);
  const [anchor, setAnchor] = useState<{
    img: Pt;
    cx: number;
    cy: number;
  } | null>(null);
  const vp = useRef<HTMLDivElement>(null);
  const outer = useRef<HTMLDivElement>(null);
  const cvs = useRef<HTMLCanvasElement>(null);
  // the gesture under way: a corner being placed (nothing is set until release) or an existing one being moved
  const gesture = useRef<
    | { kind: 'place'; idx: number; id: number }
    | { kind: 'peek'; id: number }
    | { kind: 'move'; idx: number; id: number; before: Pts }
    | null
  >(null);
  const touches = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ d0: number; z0: number; img: Pt } | null>(null);
  const fileIn = useRef<HTMLInputElement>(null);
  const importIn = useRef<HTMLInputElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  // positions clicked and then taken back or moved, for the export of a `simple` task
  const replaced = useRef<{ point: number; raw: [number, number] }[]>([]);
  const noteReplaced = (i: number, p: MarkedPoint | undefined) => {
    if (p) replaced.current.push({ point: i, raw: [p.raw.x, p.raw.y] });
  };

  const commit = (next: Pts) => {
    setHistory((h) => [...h, pts]);
    setPts(next);
  };
  const undo = () => {
    setActive(null);
    const prev = history[history.length - 1];
    if (prev)
      pts.forEach((p, i) => {
        if (p && prev[i] !== p) noteReplaced(i, p);
      });
    setHistory((h) => {
      if (!h.length) return h;
      setPts(h[h.length - 1]);
      return h.slice(0, -1);
    });
  };

  // print V F: both registrations are fitted from the same clicks and the one that passes is used
  const res = useMemo(
    () => (photo && plate.rescue ? plate.rescue(slot, pts, photo.image) : null),
    [photo, plate, slot, pts],
  );
  const [confirmed, setConfirmed] = useState(false);
  useEffect(() => setConfirmed(false), [pts, exclusions]);
  const camera = useMemo(
    () =>
      res
        ? (res.chosen?.camera ?? null)
        : photo && targets && !plate.planar
          ? fitSlot(targets, pts.slice(0, nFit), photo.image)
          : null,
    [photo, targets, pts, nFit, res, plate],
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
      res?.chosen
        ? res.chosen.prec
        : camera
          ? cameraPrecision(
              camera,
              checkClicks,
              targets ? clicksOf(targets, pts.slice(0, nFit)) : undefined,
            )
          : null,
    [camera, checkClicks, targets, pts, nFit, res],
  );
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
  const cur = active ?? nextIdx;
  const hidden = (i: number) =>
    hideFirstRound !== undefined && cur >= hideFirstRound && i < hideFirstRound;
  const vpH =
    typeof window === 'undefined'
      ? 600
      : Math.max(320, window.innerHeight - 240);
  const fitW =
    photo && vpW > 0
      ? Math.min(vpW, (vpH * photo.canvas.width) / photo.canvas.height)
      : 0;
  const dispW = fitW * zoom;

  // ---- drawing -------------------------------------------------------------------------------------------
  useEffect(() => {
    const c = cvs.current;
    if (!c || !photo) return;
    c.width = photo.canvas.width;
    c.height = photo.canvas.height;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(photo.canvas, 0, 0);
    // marks are sized in screen pixels, so they stay the same size at any zoom
    const u = dispW > 0 ? c.width / dispW : c.width / 1000;
    ctx.lineWidth = Math.max(1, 1.2 * u);
    ctx.font = `${Math.max(10, 13 * u)}px sans-serif`;
    const poly = (q: Pt[]) => {
      ctx.beginPath();
      q.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
    };
    for (const { w, px } of quads) {
      const ex = exclusions.find((e) => e.id === w.id);
      ctx.strokeStyle = KIND_COLOUR[w.kind];
      poly(px);
      ctx.stroke();
      if (ex || w.id === selWin) {
        ctx.save();
        poly(px);
        ctx.clip();
        ctx.strokeStyle = ex ? '#ff3b30' : '#ffffff';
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
    if (outlines) {
      ctx.save();
      // a dark line under a yellow one stays visible on light and dark parts
      for (const [colour, width] of [
        ['#000000', 3 * u],
        ['#ffe100', 1.4 * u],
      ] as const) {
        ctx.strokeStyle = colour;
        ctx.lineWidth = Math.max(1, width);
        for (const q of outlines) {
          poly(q);
          ctx.stroke();
        }
      }
      ctx.restore();
    }
    pts.forEach((p, i) => {
      if (!p || hidden(i)) return;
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
      if (i === cur) {
        ctx.save();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 3 * u;
        ctx.beginPath();
        ctx.arc(p.pt.x, p.pt.y, r * 1.9, 0, 2 * Math.PI);
        ctx.stroke();
        ctx.restore();
      }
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
  }, [photo, quads, pts, exclusions, selWin, camera, dispW, cur, outlines]);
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
  // The click is exactly the crosshair of the loupe: the point under the pointer, mapped through the canvas's
  // on-screen rectangle to image pixels, so it is the same at every zoom level and scroll position.
  const toImage = (e: { clientX: number; clientY: number }): Pt =>
    toImagePoint(cvs.current!, e);
  const inImage = (p: Pt) => {
    const c = cvs.current!;
    return p.x >= 0 && p.y >= 0 && p.x <= c.width && p.y <= c.height;
  };
  const snap = (raw: Pt, alt: boolean): MarkedPoint => {
    if (alt || noSnap || simple || !photo)
      return { raw, pt: raw, status: 'manual' };
    const f = fitCorner(photo.image, raw);
    return f
      ? { raw, pt: f.point, status: 'snapped' }
      : { raw, pt: raw, status: 'unsnapped' };
  };
  const loupeFor = (e: React.PointerEvent, at: Pt, snapped?: Pt) =>
    setLoupe({
      at,
      snapped,
      pos: loupePos(
        e.clientX,
        e.clientY,
        e.pointerType === 'touch' || e.pointerType === 'pen',
        LOUPE_SIZE_V3,
        window.innerWidth,
        window.innerHeight,
      ),
    });
  /** The corner a press on empty photo places. */
  const placeTarget = () =>
    active !== null && !pts[active] ? active : nextIdx;
  const cancelGesture = () => {
    const g = gesture.current;
    gesture.current = null;
    if (g?.kind === 'move') {
      setPts(g.before);
      setHistory((h) => h.slice(0, -1));
    }
    setLoupe(null);
  };
  const onDown = (e: React.PointerEvent) => {
    if (!photo) return;
    wrap.current?.focus({ preventScroll: true }); // a focus scroll would move the photo under the pointer
    if (e.pointerType === 'touch')
      touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.current.size === 2) {
      // two fingers: pinch and pan the photo, nothing is placed
      cancelGesture();
      const [a, b] = [...touches.current.values()];
      const mid = { clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 };
      pinch.current = {
        d0: Math.hypot(a.x - b.x, a.y - b.y) || 1,
        z0: zoom,
        img: toImage(mid),
      };
      return;
    }
    if (touches.current.size > 2) return;
    const p = toImage(e);
    const c = cvs.current!;
    // grabbing a placed corner: a small radius while corners are still to be placed (so that a next corner close to a
    // placed one can be placed), a larger one when all are placed; fingers need more (screen pixels)
    const touch = e.pointerType === 'touch' || e.pointerType === 'pen';
    const reachPx = nextIdx >= 0 ? (touch ? 12 : 7) : touch ? 20 : 14;
    // `simple`: two corners to click can lie 1 mm apart, so a press places the next one until all are placed
    const best =
      simple && nextIdx >= 0
        ? null
        : nearestWithin(
            pts.flatMap((q, i) => (q ? [{ key: i, at: q.pt }] : [])),
            p,
            reachInImage(c, reachPx),
          );
    if (best !== null) {
      setHistory((h) => [...h, pts]);
      gesture.current = {
        kind: 'move',
        idx: best,
        id: e.pointerId,
        before: pts,
      };
      setActive(best);
      c.setPointerCapture?.(e.pointerId);
      loupeFor(e, pts[best]!.pt);
      return;
    }
    const idx = placeTarget();
    if (idx < 0 || !targets) {
      // nothing to place: the loupe still follows the press (to look at a corner closely)
      gesture.current = { kind: 'peek', id: e.pointerId };
      c.setPointerCapture?.(e.pointerId);
      loupeFor(e, p);
      return;
    }
    gesture.current = { kind: 'place', idx, id: e.pointerId };
    c.setPointerCapture?.(e.pointerId);
    loupeFor(e, p);
  };
  const onMove = (e: React.PointerEvent) => {
    if (!photo) return;
    if (touches.current.has(e.pointerId))
      touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch.current && touches.current.size === 2) {
      const [a, b] = [...touches.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const vr = vp.current!.getBoundingClientRect();
      setZoom(clampZoom(pinch.current.z0 * (d / pinch.current.d0)));
      setAnchor({
        img: pinch.current.img,
        cx: (a.x + b.x) / 2 - vr.left,
        cy: (a.y + b.y) / 2 - vr.top,
      });
      return;
    }
    const p = toImage(e);
    const g = gesture.current;
    if (g && g.id === e.pointerId) {
      if (!inImage(p)) return cancelGesture(); // dragged off the photo: nothing is placed
      if (g.kind === 'move') {
        setPts((x) => setAt(x, g.idx, { raw: p, pt: p, status: 'manual' }));
        loupeFor(e, p);
      } else {
        loupeFor(e, p);
      }
      return;
    }
    // a mouse hovering shows the loupe before the press
    if (e.pointerType === 'mouse' && placeTarget() >= 0 && inImage(p))
      loupeFor(e, p);
    else if (!g) setLoupe(null);
  };
  const onUp = (e: React.PointerEvent) => {
    touches.current.delete(e.pointerId);
    if (touches.current.size < 2) pinch.current = null;
    const g = gesture.current;
    if (!g || g.id !== e.pointerId) return;
    gesture.current = null;
    const p = toImage(e);
    if (!inImage(p)) {
      gesture.current = g;
      return cancelGesture();
    }
    setLoupe(null);
    if (g.kind === 'peek') return;
    if (g.kind === 'move') {
      const moved = pts[g.idx];
      if (moved && moved !== g.before[g.idx])
        noteReplaced(g.idx, g.before[g.idx]);
      if (moved && !noSnap && !simple && !e.altKey) {
        const mp = snap(moved.raw, false);
        setPts((x) => setAt(x, g.idx, mp));
      }
      return;
    }
    // released: the corner goes exactly where the crosshair is
    const mp = snap(p, e.altKey);
    const next = setAt(pts, g.idx, mp);
    commit(next);
    // after re-placing a corner in a full set, stay on the step after it; otherwise follow the first unplaced corner
    const unplaced = Array.from({ length: nAll }, (_, i) => !next[i]).some(
      Boolean,
    );
    setActive(
      !unplaced && active !== null && g.idx + 1 < nAll ? g.idx + 1 : null,
    );
  };
  const onCancel = (e: React.PointerEvent) => {
    touches.current.delete(e.pointerId);
    if (touches.current.size < 2) pinch.current = null;
    if (gesture.current?.id === e.pointerId) cancelGesture();
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape' && gesture.current) {
      e.preventDefault();
      cancelGesture();
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      undo();
    }
  };

  // ---- zoom and pan of the photo -----------------------------------------------------------------------------------
  // The photo is laid out inside a scrollable viewport. Zoom 1 fits the whole photo to it; zooming only changes the
  // canvas's CSS size, so `toImage` (which reads the on-screen rectangle) stays exact at every zoom and scroll.
  const zoomAt = useCallback(
    (factor: number, clientX?: number, clientY?: number) => {
      const v = vp.current,
        c = cvs.current;
      if (!v || !c) return;
      const vr = v.getBoundingClientRect();
      const cx = clientX === undefined ? vr.width / 2 : clientX - vr.left;
      const cy = clientY === undefined ? vr.height / 2 : clientY - vr.top;
      const r = c.getBoundingClientRect();
      const img = {
        x: ((vr.left + cx - r.left) / r.width) * c.width,
        y: ((vr.top + cy - r.top) / r.height) * c.height,
      };
      setZoom((z) => clampZoom(z * factor));
      setAnchor({ img, cx, cy });
    },
    [],
  );
  const zoomFit = () => {
    setZoom(1);
    setAnchor(null);
    if (vp.current) {
      vp.current.scrollLeft = 0;
      vp.current.scrollTop = 0;
    }
  };
  useLayoutEffect(() => {
    const v = vp.current,
      c = cvs.current;
    if (!v || !c || !anchor || !dispW) return;
    v.scrollLeft = (anchor.img.x / c.width) * dispW - anchor.cx;
    v.scrollTop =
      (anchor.img.y / c.height) * (dispW * (c.height / c.width)) - anchor.cy;
  }, [anchor, zoom, dispW]);
  useLayoutEffect(() => {
    const v = outer.current;
    if (!v) return;
    const measure = () => setVpW(v.clientWidth);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(v);
    return () => ro.disconnect();
  }, [photo]);
  useEffect(() => {
    const v = vp.current;
    if (!v) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      zoomAt(Math.exp(-e.deltaY * 0.002), e.clientX, e.clientY);
    };
    v.addEventListener('wheel', onWheel, { passive: false });
    return () => v.removeEventListener('wheel', onWheel);
  }, [photo, zoomAt]);
  useEffect(() => {
    setZoom(1);
    setAnchor(null);
    setActive(null);
  }, [photo]);

  // a dev task brings its photo (and, for review, its committed clicks) with it
  useEffect(() => {
    if (!preset) return;
    let live = true;
    (async () => {
      try {
        let shot: Awaited<ReturnType<typeof loadShot>>;
        let sha256 = preset.sha256;
        if (preset.file) {
          // a local file: the DNG goes through the app's own decoder (the scorer's grid), nothing is fetched
          sha256 = await sha256Hex(await preset.file.arrayBuffer());
          shot = isDngFile(preset.file)
            ? await loadDngShot(preset.file, 0)
            : await loadShot(preset.file, 0, true);
        } else {
          const r = await fetch(preset.url);
          if (!r.ok) throw new Error(`HTTP ${r.status} for ${preset.url}`);
          shot = await loadShot(await r.blob(), 0, true);
        }
        if (!live) return;
        setPhoto({
          name: preset.name,
          sha256,
          image: shot.image,
          canvas: shot.canvas,
          lens: 'lens' in shot ? shot.lens : undefined,
        });
        replaced.current = [];
        setPts(preset.points ?? []);
        setHistory([]);
        setExclusions([]);
      } catch (e) {
        if (live) setErr(`Failed: ${(e as Error).message ?? String(e)}`);
      }
    })();
    return () => {
      live = false;
    };
  }, [preset]);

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

  const exportClicks = (extra?: {
    overlayConfirmed: boolean;
    renumbered?: number;
  }) => {
    if (!photo || !targets) return;
    if (res && (!res.chosen || !confirmed)) return;
    const used = res?.chosen;
    const file = buildClicksFile({
      appVersion: BUILD_ID,
      plate: plate.name,
      scheme: plate.scheme,
      slot,
      image: {
        name: photo.name,
        sha256: photo.sha256,
        width: photo.image.width,
        height: photo.image.height,
      },
      targets: used ? used.fitWorlds : targets,
      points: used ? used.fitIdx.map((i) => pts[i]) : pts.slice(0, nFit),
      vScheme: used?.id,
      overlayConfirmed:
        extra?.overlayConfirmed ?? (res ? confirmed : undefined),
      replaced: simple ? replaced.current : undefined,
      renumbered: extra?.renumbered,
      checkWorlds,
      checks: pts.slice(nFit),
      camera,
      exclusions,
      shadowed: shadowed ?? undefined,
    });
    const blob = new Blob([JSON.stringify(file, null, 2)], {
      type: 'application/json',
    });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${preset?.exportKey ?? slot.key}.clicks.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    setMsg(`Exported ${preset?.exportKey ?? slot.key}.clicks.json`);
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

  // ---- parent: step state and controls --------------------------------------------------------------------------
  const placedList = useMemo(
    () => Array.from({ length: nAll }, (_, i) => !!pts[i]),
    [pts, nAll],
  );
  const canExport =
    !!photo &&
    (plate.planar ? nextIdx < 0 : !!camera) &&
    !(res && !confirmed) &&
    shadowed !== null;
  const worldsAll = useMemo(
    () => [...(targets ?? []), ...checkWorlds],
    [targets, checkWorlds],
  );
  useEffect(() => {
    onState?.({
      cur,
      active,
      nFit,
      nAll,
      placed: placedList,
      labels,
      checkLabels,
      canUndo: history.length > 0,
      canExport,
      hasPhoto: !!photo,
      worlds: worldsAll,
      points: pts,
      image: photo?.image,
      lens: photo?.lens,
    });
  }, [cur, active, nFit, nAll, placedList, history.length, canExport, !!photo]);
  useImperativeHandle(
    controlRef,
    () => ({
      goTo: (i) => {
        if (i === null) return setActive(null);
        if (i < 0 || i >= nAll) return;
        // only a placed corner or the first one not placed
        if (pts[i] || i === nextIdx || nextIdx < 0) setActive(i);
      },
      replace: (i) => {
        if (i < 0 || i >= nAll) return;
        noteReplaced(i, pts[i]);
        setHistory((h) => [...h, pts]);
        setPts(setAt(pts, i, undefined as never));
        setActive(i);
      },
      undo,
      clear: () => {
        pts.forEach((p, i) => noteReplaced(i, p));
        setHistory((h) => [...h, pts]);
        setPts([]);
        setActive(null);
      },
      renumber: (shift, size) => {
        const from = (i: number) =>
          i - (i % size) + (((i % size) + shift) % size);
        const move = (a: Pts) => {
          const out: Pts = [];
          for (let i = 0; i < nAll; i++) if (a[from(i)]) out[i] = a[from(i)];
          return out;
        };
        replaced.current = replaced.current.map((r) => ({
          ...r,
          point:
            r.point -
            (r.point % size) +
            (((r.point % size) + size - shift) % size),
        }));
        setHistory((h) => h.map(move));
        setPts(move(pts));
        setActive(null);
      },
      exportClicks,
    }),
    [pts, nAll, nextIdx, history, photo, camera, res, confirmed, shadowed],
  );

  // ---- view ------------------------------------------------------------------------------------------------------
  const hint =
    nextIdx < 0
      ? 'All corners placed. Drag a marker to adjust; the boxes follow.'
      : nextIdx < nFit
        ? `Corner ${nextIdx + 1} of ${nFit}: click ${labels[nextIdx] ?? 'the marked corner'}.`
        : `Check corner ${nextIdx - nFit + 1} of ${checkWorlds.length} (held out of the fit): click ${checkLabels[nextIdx - nFit] ?? `the corner marked c${nextIdx - nFit + 1} in the diagram`}.`;
  return (
    <div
      ref={wrap}
      tabIndex={0}
      onKeyDown={onKey}
      className="v3slot"
      data-testid={`slot-${slot.key}`}
    >
      {!simple && (
        <h5>
          {slot.key}: piece {slot.pieceId},{' '}
          {slot.view === 'F' ? 'front view' : 'overhead view'}
        </h5>
      )}
      {!targets ? (
        <p className="note bad">
          This plate has no registered corners for this view yet, so the camera
          cannot be fitted from clicks.
        </p>
      ) : (
        <>
          <div className="actions wrap" hidden={simple}>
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
              disabled={!photo || !camera || (!!res && !confirmed)}
              onClick={() => exportClicks()}
            >
              Export clicks
            </button>
            <button
              className="ghost small"
              disabled={!photo || !!plate.rescue}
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
          {msg && !simple && (
            <p className="note" role="status">
              {msg}
            </p>
          )}
          {photo ? (
            <>
              {!simple && <p className="note">{hint}</p>}
              {!hideDiagram && (
                <CornerDiagram
                  view={slot.view}
                  worlds={worldsAll}
                  nFit={nFit}
                  done={placedList}
                  cur={cur}
                />
              )}
              <div className="photobar" role="group" aria-label="Zoom">
                <button
                  className="ghost small"
                  aria-label="Zoom out"
                  disabled={zoom <= ZOOM_MIN}
                  onClick={() => zoomAt(1 / 1.5)}
                >
                  -
                </button>
                <button
                  className="ghost small"
                  aria-label="Zoom in"
                  disabled={zoom >= ZOOM_MAX}
                  onClick={() => zoomAt(1.5)}
                >
                  +
                </button>
                <button
                  className="ghost small"
                  aria-label="Fit the whole photo"
                  disabled={zoom === 1}
                  onClick={zoomFit}
                >
                  Fit
                </button>
                <span className="note" data-testid="zoom-level">
                  {Math.round(zoom * 100)}%
                </span>
                <span className="note">
                  {simple
                    ? 'Press and hold on the photo to see it enlarged, lift to set the point. + makes the photo bigger.'
                    : 'Press and hold on the photo to see the magnifier, release to place. Esc cancels. Mouse wheel or two fingers zoom and pan.'}
                </span>
              </div>
              <div ref={outer}>
                <div
                  ref={vp}
                  className="photovp"
                  data-testid={`viewport-${slot.key}`}
                  style={{
                    maxHeight: vpH,
                    ...(zoom <= 1 && fitW > 0 ? { width: fitW + 2 } : {}),
                  }}
                >
                  <canvas
                    ref={cvs}
                    aria-label={`Photo ${slot.key}`}
                    style={{
                      display: 'block',
                      touchAction: 'none',
                      cursor: 'crosshair',
                      ...(dispW > 0 ? { width: dispW, height: 'auto' } : {}),
                    }}
                    onPointerDown={onDown}
                    onPointerMove={onMove}
                    onPointerUp={onUp}
                    onPointerCancel={onCancel}
                    onPointerLeave={() => !gesture.current && setLoupe(null)}
                  />
                </div>
              </div>
              {loupe && (
                <Loupe
                  source={photo.canvas}
                  at={loupe.at}
                  snapped={loupe.snapped}
                  pos={loupe.pos}
                  size={LOUPE_SIZE_V3}
                  marks={pts.flatMap((q, i) =>
                    q && !hidden(i)
                      ? [{ p: q.pt, colour: i >= nFit ? '#64d2ff' : '#ff2d55' }]
                      : [],
                  )}
                  outlines={[
                    ...quads.map(({ w, px }) => ({
                      pts: px,
                      colour: KIND_COLOUR[w.kind],
                    })),
                    ...(outlines ?? []).map((px) => ({
                      pts: px,
                      colour: '#ffe100',
                    })),
                  ]}
                />
              )}
              {res && (
                <div data-testid={`scheme-${slot.key}`}>
                  <p
                    className={res.chosen ? 'note' : 'note bad'}
                    role={res.chosen ? 'status' : 'alert'}
                  >
                    {res.message}
                  </p>
                  {res.chosen && (
                    <label>
                      <input
                        type="checkbox"
                        aria-label="Confirm the overlay"
                        checked={confirmed}
                        onChange={(e) => setConfirmed(e.target.checked)}
                      />{' '}
                      I looked at the overlay: every window lies wholly inside
                      its own part.
                    </label>
                  )}
                </div>
              )}
              {camera && !res && !simple && (
                <div data-testid={`quality-${slot.key}`}>
                  <p className="note">
                    Camera fit: RMS {camera.rmsPx.toFixed(2)} px (limit 1.0).{' '}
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
