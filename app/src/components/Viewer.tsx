import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type { OpticsSource } from '../lib/previewOptics';
import {
  lightIntensities,
  lightSetup,
  lightVector,
  presetOf,
  type LightDir,
  type LightId,
  type LightSetup,
} from '../lib/viewerLighting';
import { createTurntable } from '../lib/viewerControls';
import { faceNormal } from '../lib/orientation';
import { faceOverlay, type FaceOverlay } from '../lib/faceOverlay';
import {
  AXES,
  createRotateGizmo,
  snapDeg,
  type Axis,
  type Drag,
} from '../lib/rotateGizmo';
import type { Surface } from '../lib/standingFaces';
import { loadStanding } from '../lib/standingFacesRun';
import type { ViewFrame } from '../hooks/useOrientation';
import { createBuildPlate, type PlateSpec } from './buildPlate';
import { getMatchLevel } from '../lib/optimizer';
import {
  PEEL_DEBUG,
  peelSlow,
  softwareGl,
  type PeelSetup,
} from '../lib/peelSetup';
import { TRACE_PER_CHORD, TRACE_PER_CHORD_REST } from '../lib/peelTrace';
import { PeelReadout, type PeelReadoutHandle } from './PeelReadout';
import {
  createPeel,
  peelSupported,
  type PeelLights,
  type PeelStats,
} from './viewerPeel';
import { coveredArea, type Covered } from '../lib/viewArea';
import {
  FADE,
  FADE_TO,
  place,
  unionOf,
  ViewerObject,
  type SceneMesh,
  type World,
} from './ViewerObject';
import { useShallow } from '../hooks/useShallow';
import type { RGB } from '../lib/color';
import type { ColorAssignment, Recipe } from '../lib/types';

THREE.ColorManagement.enabled = true;

/** pointer travel (px) up to which down+up is a click, not an orbit/pan drag; 4 px is the usual browser/OS drag threshold (Chromium 4, Windows 4) */
const CLICK_SLOP_PX = 4;

export type ViewMode = 'painted' | 'predicted';

export interface RotateTool {
  /** a ring was let go: turn by this many degrees about a bed axis */
  onTurn: (axis: Axis, deg: number) => void;
  /** a face was chosen: its outward normal in the oriented model */
  onLay: (normal: [number, number, number]) => void;
  /** a click beside the model */
  onLeave: () => void;
}

/** A part that should be see-through: its colour over white (linear, as shown), transparency and build. */
export interface WantedPart {
  lin: RGB;
  percent: number;
  mm: number;
}

/** One object of the plate; everything here is in the object's own extruder numbers (lib/scene/scene.ts). */
export interface ViewObject {
  /** the object as loaded and where it lies (hooks/useOrientation.ts) */
  frame: ViewFrame;
  assignments: ColorAssignment[];
  /**
   * Estimated colour (linear RGB) of see-through parts by source extruder (predictPart over the chosen
   * background). Shown flat in predicted mode, instead of the recipe's wall colour, and never drawn
   * through the transmissive material.
   */
  seeThrough?: Record<number, [number, number, number]>;
  /** source extruders whose triangles are not drawn (hidden rows) */
  hidden?: number[];
  /** source extruders of the hovered / selected row: everything else is dimmed */
  highlight?: number[] | null;
  /** the highlighted rows are see-through parts: peeled, their edges are drawn and nothing fades */
  outline?: number[];
  /** `topRecipesOf(...).slices`: the mix painted on the faces of each slice (the colours follow them) */
  slices?: Record<number, Recipe>[];
  /** where a project of several puts it, added to its own coordinates (lib/scene/layout.ts) */
  offset?: readonly [number, number];
  /** what the see-through parts are wanted to be, by source extruder: the Model view draws this */
  wanted?: Record<number, WantedPart>;
  /** the colour to match, by source extruder; `shownTargets` with a colour being tried. The Model view draws these */
  targets?: Record<number, string>;
  shownTargets?: Record<number, string>;
  /** source extruders of see-through parts: peeled, they are solid bodies */
  solid?: number[];
}

/** What a project of several is framed by: the corners of a box, and how many plates there are. */
export interface Focus {
  lo: readonly [number, number, number];
  hi: readonly [number, number, number];
  plates: number;
}

/** The ring under the selected object of several. */
export interface Mark {
  x: number;
  y: number;
  z: number;
  r: number;
}

interface Props {
  /** the build plates to draw under the models; none when switched off */
  plates?: readonly PlateSpec[];
  /** several objects: what Fit view frames; absent: the models themselves */
  focus?: Focus;
  mark?: Mark;
  /** several objects: a click on another object while the rotate tool is on */
  onSelectObject?: (id: number) => void;
  /** empty until something can be drawn */
  objects: readonly ViewObject[];
  /** the object the rotate tool turns */
  selectedId?: number;
  mode: ViewMode;
  /** light-model optics per filament slot; with `transparency` on, translucent regions render see-through */
  optics?: OpticsSource;
  transparency?: boolean;
  /** see-through regions are depth-peeled (components/viewerPeel.ts); absent: ?peel=0 */
  peel?: PeelSetup;
  /** click on a model (no drag): the object and source extruder under the pointer; null for empty space */
  onPickRegion?: (hit: { id: number; extruder: number } | null) => void;
  /** the rotate tool is on: rings and standing faces; a click on the model no longer selects a colour row */
  rotate?: RotateTool;
  /** increase to refit the camera to the model (Reset view) */
  resetTick?: number;
  /** lighting preset (lib/viewerLighting.ts) and the key light's direction; default Colour-true */
  light?: { id: LightId; dir?: LightDir };
}

const DEFAULT_VIEWER_LIGHT = { id: 'colour-true' as LightId };

/**
 * Light checker floor behind the model so see-through parts have something to show. One-sided: it faces up, so it is
 * culled (invisible) when the camera orbits underneath the bed and does not hide the underside of the model.
 */
function checkerFloor(
  bs: THREE.Sphere,
  zMin: number,
): { mesh: THREE.Mesh; dispose: () => void } {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#e9e7df';
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = '#8f8d84';
  g.fillRect(0, 0, 32, 32);
  g.fillRect(32, 32, 32, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(10, 10);
  const mat = new THREE.MeshBasicMaterial({ map: tex });
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(bs.radius * 8, bs.radius * 8),
    mat,
  );
  mesh.position.set(bs.center.x, bs.center.y, zMin - bs.radius * 0.01);
  return {
    mesh,
    dispose: () => {
      tex.dispose();
      mat.dispose();
      mesh.geometry.dispose();
    },
  };
}

/** the view counts as at rest after this long without a turn: a few frames of a slow device (assumption) */
/** ?peel: follow the refracted ways while moving too (the readout switches it, to time both on a device) */
const TRACE_WHILE_MOVING = true;
const REST_MS = 100;

/** The graphics card as the browser names it. */
function gpuName(gl: WebGL2RenderingContext | WebGLRenderingContext): string {
  const x = gl.getExtension('WEBGL_debug_renderer_info');
  return String(gl.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
}

/** Margin of a framed box of several objects: less than a sphere needs, its corners are exact. */
const FOCUS_MARGIN = 1.08;
/** width of the selected object's ring, mm */
const MARK_MM = 1.2;
/** Margin around the bounding sphere in the fit-to-view distance. */
const FIT_MARGIN = 1.15;

export function Viewer({
  objects,
  selectedId,
  plates,
  focus,
  mark,
  onSelectObject,
  mode,
  optics,
  transparency = false,
  peel,
  onPickRegion,
  rotate,
  resetTick = 0,
  light = DEFAULT_VIEWER_LIGHT,
}: Props) {
  const lightRef = useRef(light);
  lightRef.current = light;
  const applyLight = useRef<() => void>(() => {});
  const pickRef = useRef(onPickRegion);
  pickRef.current = onPickRegion;
  const selectRef = useRef(onSelectObject);
  selectRef.current = onSelectObject;
  const focusRef = useRef(focus);
  focusRef.current = focus;
  /** the objects that draw something see-through */
  const [seeThroughDrawn, setSeeThroughDrawn] = useState<ReadonlySet<number>>(
    new Set(),
  );
  const onSeeThrough = useCallback(
    (id: number, on: boolean) =>
      setSeeThroughDrawn((was) => {
        if (was.has(id) === on) return was;
        const next = new Set(was);
        if (on) next.add(id);
        else next.delete(id);
        return next;
      }),
    [],
  );
  const toolRef = useRef(rotate);
  toolRef.current = rotate;
  const peelRef = useRef(peel);
  peelRef.current = peel;
  /** whether this device can peel, false once it gave up (null before the renderer exists) */
  const [canPeel, setCanPeel] = useState<boolean | null>(null);
  const readout = useRef<PeelReadoutHandle>(null);
  const [traceMoving, setTraceMoving] = useState(TRACE_WHILE_MOVING);
  const traceRef = useRef(traceMoving);
  traceRef.current = traceMoving;
  const [samples, setSamples] = useState(TRACE_PER_CHORD_REST);
  const samplesRef = useRef(samples);
  samplesRef.current = samples;
  const chip = useRef<HTMLSpanElement>(null);
  const gizmoRef = useRef<ReturnType<typeof createRotateGizmo> | null>(null);
  const overlay = useRef<{ faces: FaceOverlay; surface: Surface } | null>(null);
  const stopDrag = useRef<() => void>(() => {});
  const rotating = !!rotate;
  const host = useRef<HTMLDivElement>(null);
  const beds = useRef<ReturnType<typeof createBuildPlate>[]>([]);
  const render = useRef<() => void>(() => {});
  const resetView = useRef<() => void>(() => {});
  /** show the models: fit new ones, keep the view of ones that were only turned */
  const frame = useRef<(key: object, bs: THREE.Sphere) => void>(() => {});
  /** what each object has put into the scene (ViewerObject) */
  const meshes = useRef(new Map<number, SceneMesh>());
  const selectedRef = useRef(selectedId);
  selectedRef.current = selectedId;
  /** the mesh the rotate tool works on */
  const selected = (): SceneMesh | null =>
    meshes.current.get(selectedRef.current ?? -1) ??
    meshes.current.values().next().value ??
    null;
  const [world, setWorld] = useState<World | null>(null);
  useEffect(() => {
    const el = host.current!;
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping; // colour-true: no tone curve
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setClearColor(0xdadada);
    // the refraction buffer is blurred anyway (frosted FDM): half resolution costs little look, saves fill rate
    renderer.transmissionResolutionScale = 0.5;
    el.appendChild(renderer.domElement);
    const software = !PEEL_DEBUG && softwareGl(gpuName(renderer.getContext()));
    if (software) el.dataset.peelOff = 'software';
    const peeled = peelRef.current && !software && peelSupported(renderer);
    let peeler = peeled ? createPeel(renderer) : null;
    setCanPeel(!!peeled);

    const threeScene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 10000);
    camera.up.set(0, 0, 1);
    // one rig for all modes (derivation and presets in lib/viewerLighting.ts). Colour-true: ambient + headlight = 1.
    // The other presets: a hemisphere fill and up to three directional lights, placed from the camera's azimuth.
    const li = lightIntensities();
    const amb = new THREE.AmbientLight(0xffffff, li.ambient);
    const hemi = new THREE.HemisphereLight(0xffffff, 0xffffff, 1);
    hemi.position.set(0, 0, 1);
    const dirs = [0, 1, 2].map(() => new THREE.DirectionalLight(0xffffff, 0));
    threeScene.add(amb, hemi);
    for (const d of dirs) threeScene.add(d, d.target);
    let setup: LightSetup | null = null;
    let headlight = true;
    const applyPreset = () => {
      const l = lightRef.current;
      const p = presetOf(l.id);
      headlight = !!p.headlight;
      renderer.setClearColor(p.background);
      if (headlight) {
        setup = null;
        amb.intensity = li.ambient;
        hemi.intensity = 0;
        dirs[0].intensity = li.key;
        dirs[1].intensity = dirs[2].intensity = 0;
      } else {
        setup = lightSetup(p, l.dir);
        amb.intensity = 0;
        hemi.intensity = 1;
        hemi.color.setScalar(setup.sky);
        hemi.groundColor.setScalar(setup.ground);
        dirs.forEach(
          (d, i) => (d.intensity = setup!.lights[i]?.intensity ?? 0),
        );
      }
    };
    applyLight.current = () => {
      applyPreset();
      render.current();
    };
    applyPreset();

    const gizmo = createRotateGizmo();
    gizmoRef.current = gizmo;
    threeScene.add(gizmo.group);
    const canvas = renderer.domElement;

    const ray = new THREE.Raycaster();
    const castRay = (e: { clientX: number; clientY: number }) => {
      const r = canvas.getBoundingClientRect();
      ray.setFromCamera(
        new THREE.Vector2(
          ((e.clientX - r.left) / r.width) * 2 - 1,
          -((e.clientY - r.top) / r.height) * 2 + 1,
        ),
        camera,
      );
      return r;
    };
    /** the triangle under the ray of `of` (default: any model), with its normal towards the viewer */
    const surfaceHit = (of?: SceneMesh | null) => {
      const among = of ? [of] : [...meshes.current.values()];
      const hit = ray.intersectObjects(
        among.map((m) => m.mesh),
        false,
      )[0];
      if (!hit || hit.faceIndex == null) return null;
      const sc = among.find((m) => m.mesh === hit.object)!;
      const index = sc.mesh.geometry.index;
      const tri = index
        ? Math.floor(index.getX(hit.faceIndex * 3) / 3)
        : hit.faceIndex;
      // the normal in the model's own frame, and turned as the mesh lies
      const local = new THREE.Vector3(...faceNormal(sc.model.positions, tri));
      const n = local
        .clone()
        .applyNormalMatrix(
          new THREE.Matrix3().setFromMatrix4(sc.mesh.matrixWorld),
        );
      // the side the camera sees (a face with a flipped winding is shaded from the viewer's side too)
      const d = ray.ray.direction;
      const s = n.dot(d) > 0 ? -1 : 1;
      return {
        sc,
        tri,
        point: hit.point,
        distance: hit.distance,
        normal: n.multiplyScalar(s),
        /** the same hit in the mesh's frame, where the overlays live */
        local: {
          tri,
          point: sc.mesh.worldToLocal(hit.point.clone()),
          normal: local.multiplyScalar(s),
        },
      };
    };

    // ---- the rotate tool ----
    let turning: {
      drag: Drag;
      pointer: number;
      raw: number;
      free: boolean;
      deg: number;
    } | null = null;
    /** the face a finger has shown: the next tap on it lays it down */
    let shown: string | null = null;
    /** face or surface spot under the pointer; returns what a click there would do */
    const hover = () => {
      const o = overlay.current;
      const patch = o?.faces.pick(ray) ?? null;
      const hit = surfaceHit(selected());
      const onPatch =
        patch && (!hit || patch.distance <= hit.distance * (1 + 1e-4));
      o?.faces.lit(onPatch ? patch.index : null);
      o?.faces.spot(onPatch ? null : (hit?.local ?? null), o.surface);
      el.dataset.lit = onPatch ? `face ${patch.index}` : hit ? 'spot' : '';
      if (onPatch) {
        const normal = new THREE.Vector3(...patch.normal).applyNormalMatrix(
          new THREE.Matrix3().setFromMatrix4(selected()!.mesh.matrixWorld),
        );
        return { key: `face ${patch.index}`, normal: normal.toArray() };
      }
      return hit
        ? {
            key: `tri ${hit.tri}`,
            normal: hit.normal.toArray() as [number, number, number],
          }
        : null;
    };
    const unhover = () => {
      const o = overlay.current;
      o?.faces.lit(null);
      o?.faces.spot(null, o.surface);
      el.dataset.lit = '';
    };
    /** the picture only: nothing is solved or predicted while a ring is dragged */
    const turn = () => {
      const t = turning;
      const sc = selected();
      if (!t || !sc) return;
      t.deg = snapDeg(t.raw, t.free);
      const q = new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(
          t.drag.axis === 'x' ? 1 : 0,
          t.drag.axis === 'y' ? 1 : 0,
          t.drag.axis === 'z' ? 1 : 0,
        ),
        THREE.MathUtils.degToRad(t.deg),
      );
      place(sc.mesh, sc.t, q, sc.bs.center);
      const at = t.drag.at(t.deg).project(camera);
      const c = chip.current!;
      // the angle as turned, within half a turn either way
      const shownDeg = Math.round(t.deg - 360 * Math.round(t.deg / 360));
      c.textContent = `${t.drag.axis.toUpperCase()} ${shownDeg}°`;
      c.style.left = `${Math.min(el.clientWidth - 40, Math.max(40, ((at.x + 1) / 2) * el.clientWidth))}px`;
      c.style.top = `${Math.max(48, ((1 - at.y) / 2) * el.clientHeight)}px`;
      c.hidden = false;
      requestMoving();
    };
    const release = (commit: boolean) => {
      const t = turning;
      if (!t) return;
      turning = null;
      controls.enabled = true;
      gizmo.end();
      chip.current!.hidden = true;
      // the turned picture stays until the new pose replaces it
      if (commit && Math.abs(t.deg % 360) > 1e-9 && toolRef.current)
        toolRef.current.onTurn(t.drag.axis, t.deg);
      else {
        const sc = selected();
        if (sc) place(sc.mesh, sc.t);
      }
      request();
    };
    stopDrag.current = () => release(false);

    // click (not drag) on the model selects its colour row, or lays a face while the rotate tool is on
    let down: { x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => {
      if (turning) return;
      down = { x: e.clientX, y: e.clientY };
      if (!toolRef.current || e.button !== 0) return;
      const r = castRay(e);
      const drag = gizmo.begin(
        ray,
        camera,
        r,
        e.clientX - r.left,
        e.clientY - r.top,
      );
      if (!drag) return;
      // before the orbit controls see the event: the camera stays put
      controls.enabled = false;
      down = null;
      unhover();
      canvas.setPointerCapture(e.pointerId);
      turning = {
        drag,
        pointer: e.pointerId,
        raw: 0,
        free: e.shiftKey,
        deg: 0,
      };
      turn();
    };
    const onMove = (e: PointerEvent) => {
      if (turning) {
        if (e.pointerId !== turning.pointer) return;
        const r = castRay(e);
        turning.raw = turning.drag.move(
          ray.ray,
          e.clientX - r.left,
          e.clientY - r.top,
        );
        turning.free = e.shiftKey;
        turn();
        return;
      }
      if (!toolRef.current || e.buttons || e.pointerType === 'touch') return;
      castRay(e);
      const ring = gizmo.pick(ray);
      gizmo.highlight(ring?.axis ?? null);
      if (ring) unhover();
      const face = ring ? null : hover();
      canvas.style.cursor = ring ? 'grab' : face ? 'pointer' : '';
      request();
    };
    const onUp = (e: PointerEvent) => {
      if (turning) {
        if (e.pointerId === turning.pointer) release(true);
        return;
      }
      const d = down;
      down = null;
      const tool = toolRef.current;
      if (
        !d ||
        !(pickRef.current || tool) ||
        Math.hypot(e.clientX - d.x, e.clientY - d.y) > CLICK_SLOP_PX
      )
        return;
      castRay(e);
      if (tool) {
        const other = selectRef.current && surfaceHit();
        if (other && other.sc !== selected()) {
          // the next click picks its face
          unhover();
          shown = null;
          return selectRef.current!(other.sc.id);
        }
        const face = hover();
        request();
        if (!face) return tool.onLeave();
        // a finger cannot hover: the first tap shows the face, the second lays it down
        if (e.pointerType === 'touch' && shown !== face.key) {
          shown = face.key;
          return;
        }
        shown = null;
        unhover();
        tool.onLay(face.normal);
        return;
      }
      const hit = surfaceHit();
      // empty space: deselect
      if (!hit) return pickRef.current?.(null);
      const m = hit.sc.model;
      pickRef.current?.({
        id: hit.sc.id,
        extruder: m.states[hit.tri] || (m.usedExtruders[0] ?? 1),
      });
    };
    const onCancel = () => {
      down = null;
      release(false);
    };
    const onShift = (e: KeyboardEvent) => {
      if (e.key !== 'Shift' || !turning) return;
      turning.free = e.type === 'keydown';
      turn();
    };
    // double-click focuses the orbit target on the surface point under the pointer
    const onDbl = (e: MouseEvent) => {
      if (toolRef.current) return;
      castRay(e);
      const hit = surfaceHit();
      if (!hit) return;
      camera.position.add(hit.point.clone().sub(controls.target));
      controls.target.copy(hit.point);
      controls.update();
    };
    canvas.addEventListener('dblclick', onDbl);
    canvas.addEventListener('pointerdown', onDown, true);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onCancel);
    window.addEventListener('keydown', onShift);
    window.addEventListener('keyup', onShift);

    const controls = createTurntable(camera, canvas);
    // the tool rail and the facts bar, or the phone's row of tools, lie over the view: what is framed goes into
    // the rest of it
    const over = (name: string) =>
      el.closest('.stage')?.querySelector(name)?.getBoundingClientRect();
    const bar = el.closest('.stage')?.querySelector('.factsline');
    let covered: Covered = { right: 0, bottom: 0 };
    /** the camera's axis goes through the middle of the free part */
    const centre = () =>
      camera.setViewOffset(
        el.clientWidth,
        el.clientHeight,
        covered.right / 2,
        (covered.bottom - (covered.top ?? 0)) / 2,
        el.clientWidth,
        el.clientHeight,
      );
    /** tangents of the half-angles of the free part, horizontal and vertical */
    const halves = () => {
      const v = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
      return {
        h: v * camera.aspect * (1 - covered.right / el.clientWidth),
        v: v * (1 - (covered.bottom + (covered.top ?? 0)) / el.clientHeight),
      };
    };
    // Fit to view: the bounding sphere (radius r) just fits the narrower of the vertical and horizontal
    // half-angles, distance r / sin(half-angle), plus 15% margin.
    const viewDir = new THREE.Vector3(1, -1.6, 1.1).normalize();
    /** the box's corners just inside the frustum, plus the margin */
    const fitBox = ({ lo, hi }: Focus) => {
      const centre = new THREE.Vector3(...lo)
        .add(new THREE.Vector3(...hi))
        .multiplyScalar(0.5);
      const side = new THREE.Vector3()
        .crossVectors(camera.up, viewDir)
        .normalize();
      const above = new THREE.Vector3().crossVectors(viewDir, side);
      const { h, v } = halves();
      let dist = 1;
      for (let k = 0; k < 8; k++) {
        const p = new THREE.Vector3(
          k & 1 ? hi[0] : lo[0],
          k & 2 ? hi[1] : lo[1],
          k & 4 ? hi[2] : lo[2],
        ).sub(centre);
        dist = Math.max(
          dist,
          p.dot(viewDir) +
            Math.max(Math.abs(p.dot(side)) / h, Math.abs(p.dot(above)) / v),
        );
      }
      return { centre, dist: dist * FOCUS_MARGIN };
    };
    const look = (centre: THREE.Vector3, dist: number) => {
      camera.position.copy(centre).addScaledVector(viewDir, dist);
      camera.near = dist / 100;
      camera.far = dist * 20;
      camera.updateProjectionMatrix();
      controls.target.copy(centre);
      controls.update();
    };
    const fit = () => {
      if (!el.clientWidth || !el.clientHeight) return;
      covered = coveredArea(
        el.getBoundingClientRect(),
        over('.rail'),
        over('.factsline'),
        over('.stagehead'),
      );
      centre();
      if (focusRef.current) {
        const to = fitBox(focusRef.current);
        return look(to.centre, to.dist);
      }
      const bs = unionOf(meshes.current.values()) ?? lastBs;
      if (!bs) return;
      const { h, v } = halves();
      const half = Math.atan(Math.min(h, v));
      const dist = (bs.radius / Math.sin(half)) * FIT_MARGIN;
      look(bs.center, dist);
    };
    let touched = false; // once the user orbits or zooms, a resize no longer re-fits
    controls.addEventListener('start', () => (touched = true));
    resetView.current = () => {
      touched = false;
      fit();
    };
    let lastKey: object | null = null;
    let lastBs: THREE.Sphere | null = null;
    frame.current = (key, bs) => {
      if (key !== lastKey || !lastBs) {
        lastKey = key;
        lastBs = bs.clone();
        touched = false;
        fit();
      } else if (!focusRef.current) {
        // (several objects keep the view: a plate does not move when an object is turned)
        const moved = bs.center.clone().sub(lastBs.center);
        lastBs = bs.clone();
        camera.position.add(moved);
        controls.target.add(moved);
        controls.update();
      }
      const of = selected()?.bs ?? bs;
      gizmo.place(of.center, of.radius);
    };

    let raf = 0;
    /** read-only screen positions for tests: the nearest grabbable point of each ring, the faces turned to us */
    const report = () => {
      if (!gizmo.group.visible || turning) return;
      const px = (p: THREE.Vector3) => {
        const q = p.clone().project(camera);
        return [
          Math.round(((q.x + 1) / 2) * el.clientWidth),
          Math.round(((1 - q.y) / 2) * el.clientHeight),
        ];
      };
      const probe = new THREE.Raycaster();
      el.dataset.rings = JSON.stringify(
        AXES.map((a) => {
          const r = gizmo.group.scale.x;
          let best: number[] | null = null;
          let near = Infinity;
          for (let k = 0; k < 36; k++) {
            const c = Math.cos((k * Math.PI) / 18) * r;
            const s = Math.sin((k * Math.PI) / 18) * r;
            const p = new THREE.Vector3(
              ...((a === 'x'
                ? [0, c, s]
                : a === 'y'
                  ? [c, 0, s]
                  : [c, s, 0]) as [number, number, number]),
            ).add(gizmo.group.position);
            const d = p.distanceTo(camera.position);
            const q = p.clone().project(camera);
            probe.setFromCamera(new THREE.Vector2(q.x, q.y), camera);
            if (d < near && gizmo.pick(probe)?.axis === a) {
              near = d;
              best = px(p);
            }
          }
          return best;
        }),
      );
      el.dataset.faces = JSON.stringify(
        (overlay.current?.faces.centres ?? [])
          .map((f) => {
            const m = selected()!.mesh.matrixWorld;
            return {
              at: f.at.clone().applyMatrix4(m),
              normal: f.normal
                .clone()
                .applyNormalMatrix(new THREE.Matrix3().setFromMatrix4(m)),
            };
          })
          .filter((f) => f.normal.dot(camera.position.clone().sub(f.at)) > 0)
          .map((f) => px(f.at)),
      );
    };
    const draw = () => {
      raf = 0;
      // read-only camera state for tests: up stays the bed normal and the horizon level (right.z = 0)
      camera.updateMatrixWorld();
      const right = new THREE.Vector3().setFromMatrixColumn(
        camera.matrixWorld,
        0,
      );
      el.dataset.camUp = camera.up.toArray().join(',');
      el.dataset.camRightZ = right.z.toFixed(6);
      const tg = controls.target;
      if (headlight || !setup) {
        dirs[0].position.copy(camera.position);
      } else {
        const camAz = Math.atan2(
          camera.position.y - tg.y,
          camera.position.x - tg.x,
        );
        setup.lights.forEach((l, i) => {
          const v = lightVector(l.az, l.el, camAz);
          dirs[i].position.set(tg.x + v[0], tg.y + v[1], tg.z + v[2]);
        });
      }
      for (const d of dirs) d.target.position.copy(tg);
      if (beds.current.length) {
        // one height: all of them are seen, or none
        for (const b of beds.current)
          el.dataset.plate = b.seenFrom(camera.position.z) ? 'shown' : 'below';
        el.dataset.plates = String(beds.current.length);
      } else {
        delete el.dataset.plate;
        delete el.dataset.plates;
      }
      // read-only for tests: where each of several objects is seen
      if (meshes.current.size > 1)
        el.dataset.objects = JSON.stringify(
          [...meshes.current.values()].map((m) => {
            const q = m.bs.center.clone().project(camera);
            return [
              m.id,
              Math.round(((q.x + 1) / 2) * el.clientWidth),
              Math.round(((1 - q.y) / 2) * el.clientHeight),
            ];
          }),
        );
      else delete el.dataset.objects;
      // read-only for tests: the screen box of what Fit view frames
      if (focusRef.current) {
        const { lo, hi } = focusRef.current;
        const xs: number[] = [];
        const ys: number[] = [];
        for (let k = 0; k < 8; k++) {
          const q = new THREE.Vector3(
            k & 1 ? hi[0] : lo[0],
            k & 2 ? hi[1] : lo[1],
            k & 4 ? hi[2] : lo[2],
          ).project(camera);
          xs.push(Math.round(((q.x + 1) / 2) * el.clientWidth));
          ys.push(Math.round(((1 - q.y) / 2) * el.clientHeight));
        }
        el.dataset.framed = JSON.stringify([
          Math.min(...xs),
          Math.min(...ys),
          Math.max(...xs),
          Math.max(...ys),
        ]);
      } else delete el.dataset.framed;
      paint();
      report();
    };

    // ---- the picture: the scene as it is, or (with something see-through) peeled ----
    /** the camera or a ring is moving: draw light, refine once it stops */
    let moving = false;
    let rest = 0;
    let refine = 0;
    // ms summed over the pictures of the last movement (by how its light was drawn), and of the last picture at rest
    const times = {
      traced: { ms: 0, n: 0 },
      straight: { ms: 0, n: 0 },
      rest: { ms: 0, n: 0 },
    };
    let inMovement = false;
    let peeledOnce = false;
    /** ?peel: the kinds of picture drawn once. A first one compiles its shaders, and its time is not counted. */
    const warm = new Set<string>();
    let gpu = '';
    const stopRefining = () => {
      clearTimeout(rest);
      cancelAnimationFrame(refine);
      rest = refine = 0;
    };
    /** read one pixel back: the clock then measures drawn frames, not queued ones (only with ?peel) */
    const timed = (
      into: keyof typeof times,
      peeled: boolean,
      frame: () => void,
    ) => {
      // only the peeled pictures are timed, unless the readout shows the others too
      if (!peelRef.current || !(peeled || PEEL_DEBUG)) return frame();
      const gl = renderer.getContext();
      const t0 = performance.now();
      frame();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
      const kind = `${into} ${peeled}`;
      if (!warm.has(kind)) {
        warm.add(kind);
        return;
      }
      const ms = performance.now() - t0;
      times[into].ms += ms;
      times[into].n++;
      if (peeled && !PEEL_DEBUG) judge(into === 'rest', ms);
    };
    // the way back to the view without peeling is one way: the view never changes to and fro
    const giveUp = (why: 'slow' | 'lost' | 'shader') => {
      if (!peeler) return;
      peeler.dispose();
      peeler = null;
      stopRefining();
      delete el.dataset.peel;
      el.dataset.peelOff = why;
      setCanPeel(false);
      request();
    };
    /** the latest times of the peeled pictures, moving and at rest */
    const recent = { moving: [] as number[], rest: [] as number[] };
    const judge = (still: boolean, ms: number) => {
      const list = recent[still ? 'rest' : 'moving'];
      list.push(ms);
      if (!peelSlow(list)) return;
      // at rest the search's samples are the cost that can be given up first
      if (still && samplesRef.current > TRACE_PER_CHORD) {
        samplesRef.current = TRACE_PER_CHORD;
        // the state too: the next render writes it over the ref
        setSamples(TRACE_PER_CHORD);
        list.length = 0;
      } else giveUp('slow');
    };
    if (peeler)
      renderer.debug.onShaderError = (gl, program) => {
        console.error('peel shader', gl.getProgramInfoLog(program));
        giveUp('shader');
      };
    const show = (stats: PeelStats | null) => {
      gpu ||= gpuName(renderer.getContext());
      const each = ({ ms, n }: { ms: number; n: number }) =>
        n ? ms / n : null;
      readout.current?.show({
        traced: each(times.traced),
        straight: each(times.straight),
        rest: each(times.rest),
        drawn: stats
          ? `${stats.layers} layers · ${Math.round(stats.triangles)} triangles · ${stats.width}x${stats.height}`
          : 'no layers',
        gpu,
      });
    };
    /** a new movement or a new picture at rest starts its own sum */
    const start = (into: keyof typeof times) => {
      if (into === 'rest' || !inMovement) times[into] = { ms: 0, n: 0 };
      inMovement = into !== 'rest';
    };
    const lights = (): PeelLights => {
      const unit = 1 / Math.PI;
      return {
        ambient: amb.intensity * unit,
        sky: hemi.color.r * hemi.intensity * unit,
        ground: hemi.groundColor.r * hemi.intensity * unit,
        dirs: dirs.map((d) => ({
          dir: d.position.clone().sub(d.target.position).normalize(),
          i: d.intensity * unit,
        })),
      };
    };
    const paint = () => {
      stopRefining();
      const peeled = () =>
        peeler
          ? [...meshes.current.values()].flatMap((m) =>
              m.peel ? [m.peel] : [],
            )
          : [];
      const objects = peeled();
      const frameOf = (
        seeThrough = objects,
        perChord = samplesRef.current,
      ) => ({
        scene: threeScene,
        camera,
        objects: seeThrough,
        overlays: [
          gizmo.group,
          ...(overlay.current ? [overlay.current.faces.group] : []),
          ...[...meshes.current.values()].flatMap((m) =>
            m.mark ? [m.mark] : [],
          ),
        ],
        lights: lights(),
        print: peelRef.current!.print,
        white: getMatchLevel(),
        fadeTo: FADE_TO,
        fade: FADE,
        bounds: unionOf(meshes.current.values())!,
        perChord,
      });
      const compiling =
        !!peeler &&
        !!objects.length &&
        !peeler.ready(() => {
          const now = peeled();
          return now.length ? frameOf(now) : null;
        }, request);
      if (compiling) {
        // the shaders are on their way: the picture without the peel, untimed, and the page stays responsive
        delete el.dataset.peel;
        renderer.render(threeScene, camera);
        moving = false;
        return;
      }
      if (!peeler || !objects.length) {
        delete el.dataset.peel;
        // no light to follow here: the picture counts for the setting in use
        const kind = !moving
          ? 'rest'
          : traceRef.current
            ? 'traced'
            : 'straight';
        start(kind);
        timed(kind, false, () => renderer.render(threeScene, camera));
        moving = false;
        if (peelRef.current) show(null);
        return;
      }
      const still = (sample: number) => {
        refine = 0;
        if (sample === 0) start('rest');
        let drawn: PeelStats | null = null;
        const peel = peeler!;
        peeledOnce = true;
        timed('rest', true, () => {
          drawn = peel.draw(frameOf(), { moving: false, sample });
        });
        // the picture's time ended the peeling
        if (!peeler) return;
        show(drawn);
        el.dataset.peel = sample + 1 < peel.samples ? 'refining' : 'rest';
        if (sample + 1 < peel.samples)
          refine = requestAnimationFrame(() => still(sample + 1));
      };
      if (!moving) return still(0);
      moving = false;
      el.dataset.peel = 'moving';
      let stats: PeelStats | null = null;
      const trace = traceRef.current;
      const kind = trace ? 'traced' : 'straight';
      start(kind);
      const peel = peeler;
      peeledOnce = true;
      timed(kind, true, () => {
        stats = peel.draw(frameOf(objects, TRACE_PER_CHORD), {
          moving: true,
          sample: 0,
          trace,
        });
      });
      if (!peeler) return;
      show(stats);
      rest = window.setTimeout(() => still(0), REST_MS);
    };
    const request = () => {
      if (!raf) raf = requestAnimationFrame(draw);
    };
    const requestMoving = () => {
      moving = true;
      request();
    };
    render.current = request;
    controls.addEventListener('change', requestMoving);
    let win = '';
    // setSize empties the canvas, and a ResizeObserver runs after that frame's animation callbacks: a draw asked
    // for with requestAnimationFrame would come one frame late and an empty canvas would be painted in between.
    // So the new size is drawn here, in the same callback (the observer fires at most once per frame).
    const resize = () => {
      const w = el.clientWidth,
        h = el.clientHeight;
      renderer.setSize(w, h);
      camera.aspect = w / Math.max(1, h);
      centre();
      // while a panel's handle is dragged (or has the keyboard) the model keeps its size: no re-fit. A window
      // resize or a turned phone fits again.
      const now = `${window.innerWidth}x${window.innerHeight}`;
      const held =
        now === win &&
        el.closest('main')?.querySelector('.splitter.drag, .splitter:focus');
      win = now;
      if (!touched && !held) fit();
      cancelAnimationFrame(raf);
      draw();
    };
    // three restores itself after a lost context but forgets the clear colour and the size's state: set both, draw
    const restored = () => {
      applyPreset();
      // the shaders are compiled anew
      warm.clear();
      peeler?.forget();
      resize();
    };
    canvas.addEventListener('webglcontextrestored', restored);
    // what was drawn is gone: `data-peel` says nothing until the next picture
    const lost = () => {
      stopRefining();
      delete el.dataset.peel;
      // after a peeled picture: the peeling may be what the device could not hold
      if (peeledOnce && !PEEL_DEBUG) giveUp('lost');
    };
    canvas.addEventListener('webglcontextlost', lost);
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    // the bar grows when it wraps
    if (bar) ro.observe(bar);
    resize();
    setWorld({
      scene: threeScene,
      meshes: meshes.current,
      render: () => render.current(),
    });

    return () => {
      cancelAnimationFrame(raf);
      stopRefining();
      peeler?.dispose();
      canvas.removeEventListener('webglcontextrestored', restored);
      canvas.removeEventListener('webglcontextlost', lost);
      render.current = () => {};
      canvas.removeEventListener('dblclick', onDbl);
      canvas.removeEventListener('pointerdown', onDown, true);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('keydown', onShift);
      window.removeEventListener('keyup', onShift);
      ro.disconnect();
      controls.dispose();
      gizmo.dispose();
      renderer.dispose();
      canvas.remove();
      gizmoRef.current = null;
    };
  }, []);

  // what follows the objects changes exactly when one of them is new, or (poses) has moved
  const shapes = useShallow(
    objects.flatMap((o) => [o.frame.base, o.frame.prepared]),
  );
  const poses = useShallow(
    objects.flatMap((o) => [o.frame.pose.t, o.offset?.[0], o.offset?.[1]]),
  );
  const bases = useShallow(objects.map((o) => o.frame.base));
  const drawn = objects.length > 0;

  const framedBases = useRef<object>(null);
  const framedPlates = useRef<number>(undefined);
  const frameKey = useRef({});

  // where the models lie (each ViewerObject has placed its mesh): the camera's target and the rings follow
  useEffect(() => {
    const bs = unionOf(meshes.current.values());
    if (!bs) return;
    // another object, or another number of plates: framed anew
    if (focus?.plates !== framedPlates.current) {
      framedPlates.current = focus?.plates;
      frameKey.current = {};
    }
    if (bases !== framedBases.current) {
      framedBases.current = bases;
      frameKey.current = {};
    }
    frame.current(frameKey.current, bs);
    render.current();
  }, [world, shapes, poses, focus?.plates]);

  // the build plates, at the lowest point of the models
  const bedKey = plates?.map((p) => [p.origin, p.size].join()).join('|');
  useEffect(() => {
    if (!plates || !world || !drawn) return;
    const css = getComputedStyle(host.current!);
    const token = (name: string, fallback: string) =>
      css.getPropertyValue(name).trim() || fallback;
    const made = plates.map((plate) =>
      createBuildPlate(plate, {
        fill: token('--surface', '#ffffff'),
        line: token('--border-strong', '#8a8a8a'),
        major: token('--text-2', '#514c51'),
        front: token('--accent-base', '#bf3199'),
      }),
    );
    for (const m of made) world.scene.add(m.group);
    beds.current = made;
    return () => {
      for (const m of made) {
        world.scene.remove(m.group);
        m.dispose();
      }
      beds.current = [];
      render.current();
    };
  }, [world, bases, bedKey]);

  useEffect(() => {
    if (meshes.current.size) {
      const z = Math.min(...[...meshes.current.values()].map((m) => m.zMin));
      for (const b of beds.current) b.under(z);
    }
    render.current();
  }, [world, bases, bedKey, poses]);

  // the ring under the selected object
  useEffect(() => {
    if (!world || !mark) return;
    const accent = getComputedStyle(host.current!)
      .getPropertyValue('--accent-base')
      .trim();
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(mark.r, mark.r + MARK_MM, 96),
      new THREE.MeshBasicMaterial({
        color: accent || '#bf3199',
        side: THREE.DoubleSide,
      }),
    );
    ring.position.set(mark.x, mark.y, mark.z);
    world.scene.add(ring);
    render.current();
    return () => {
      world.scene.remove(ring);
      ring.geometry.dispose();
      ring.material.dispose();
      render.current();
    };
  }, [world, mark?.x, mark?.y, mark?.z, mark?.r]);

  // the rotate tool's rings, and once found the faces the model can stand on
  const turned = objects.find((o) => o.frame.id === selectedId) ?? objects[0];
  useEffect(() => {
    const gizmo = gizmoRef.current!;
    const el = host.current!;
    const sc = selected();
    if (!rotating || !sc) return;
    gizmo.group.visible = true;
    gizmo.place(sc.bs.center, sc.bs.radius);
    render.current();
    let gone = false;
    let faces: FaceOverlay | null = null;
    void loadStanding(sc.model.positions).then((standing) => {
      if (gone) return;
      const accent = getComputedStyle(el).getPropertyValue('--accent-base');
      faces = faceOverlay(
        standing,
        sc.model.positions,
        undefined,
        sc.bs.radius,
        accent.trim() || '#bf3199',
      );
      sc.mesh.add(faces.group);
      overlay.current = { faces, surface: standing.surface };
      el.dataset.standing = String(standing.faces.length);
      render.current();
    });
    return () => {
      gone = true;
      stopDrag.current();
      gizmo.group.visible = false;
      if (faces) {
        sc.mesh.remove(faces.group);
        faces.dispose();
      }
      overlay.current = null;
      el.querySelector('canvas')?.style.removeProperty('cursor');
      for (const k of ['rings', 'faces', 'standing', 'lit'])
        delete el.dataset[k];
      render.current();
    };
  }, [
    rotating,
    world,
    turned?.frame.base,
    turned?.frame.prepared,
    turned?.offset?.[0],
    turned?.offset?.[1],
  ]);

  // the floor behind see-through parts lies under the models wherever they stand
  const floorShown = seeThroughDrawn.size > 0;
  useEffect(() => {
    const bs = unionOf(meshes.current.values());
    if (!world || !bs || !floorShown) return;
    const floor = checkerFloor(
      bs,
      Math.min(...[...meshes.current.values()].map((m) => m.zMin)),
    );
    world.scene.add(floor.mesh);
    render.current();
    return () => {
      world.scene.remove(floor.mesh);
      floor.dispose();
      render.current();
    };
  }, [world, shapes, poses, floorShown]);

  // a new preset or key direction: set the intensities and the background, draw again
  useEffect(() => {
    applyLight.current();
  }, [light.id, light.dir?.az, light.dir?.el]);

  // the Reset view control lives in the viewport overlay (ViewToggle); each tick refits the camera
  useEffect(() => {
    if (resetTick) resetView.current();
  }, [resetTick]);

  return (
    <div className="viewer" ref={host}>
      <span className="anglechip" ref={chip} hidden />
      {peel && PEEL_DEBUG && (
        <PeelReadout
          ref={readout}
          trace={traceMoving}
          samples={samples}
          onSamples={(v) => {
            setSamples(v);
            samplesRef.current = v;
            render.current();
          }}
          onTrace={(v) => {
            setTraceMoving(v);
            traceRef.current = v;
            render.current();
          }}
        />
      )}
      {world &&
        objects.map((o, slot) => (
          <ViewerObject
            // by place in the list, so that opening another model reuses the materials and their programs
            // sudsy-disable-next-line react/no-array-index-key
            key={slot}
            world={world}
            object={o}
            mode={mode}
            optics={optics}
            transparency={transparency}
            peel={canPeel ? peel : undefined}
            onSeeThrough={onSeeThrough}
          />
        ))}
    </div>
  );
}
