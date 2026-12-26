import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { hexToLin } from '../lib/color';
import {
  predictedLinMid,
  predictedLinRegular,
  predictedLinTop,
  predictedLinUnder,
  toDisplayLin,
} from '../lib/optimizer';
import {
  previewOptics,
  transmissiveParams,
  type OpticsSource,
} from '../lib/previewOptics';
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
import { faceNormal, ROT_IDENT, T_IDENT } from '../lib/orientation';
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
import { regionExtruders } from '../lib/orient/job';
import type { ViewFrame } from '../hooks/useOrientation';
import { createBuildPlate, type PlateSpec } from './buildPlate';
import { createPaint, LUT_ROWS, LUT_STEPS, type Paint } from './viewerPaint';
import type { ColorAssignment, LoadedModel, Recipe } from '../lib/types';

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

interface Props {
  /** the build plate to draw under the model; none when switched off */
  plate?: PlateSpec;
  /** the model as loaded and where it lies (hooks/useOrientation.ts); null until it can be drawn */
  frame: ViewFrame | null;
  mode: ViewMode;
  assignments: ColorAssignment[];
  /** light-model optics per filament slot; with `transparency` on, translucent regions render see-through */
  optics?: OpticsSource;
  transparency?: boolean;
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
  /** click on the model (no drag): the source extruder under the pointer */
  /** an extruder for a click on the model; null for a click on empty space */
  onPickRegion?: (extruder: number | null) => void;
  /** the rotate tool is on: rings and standing faces; a click on the model no longer selects a colour row */
  rotate?: RotateTool;
  /** increase to refit the camera to the model (Reset view) */
  resetTick?: number;
  /** `topRecipesOf`: the repainted top recipes (the colours follow them) */
  tops?: Record<number, Recipe>;
  /** extruders whose tops the export keeps in the wall recipe */
  keepR?: ReadonlySet<number>;
  /** `tops` and `keepR` for the middle mix */
  mids?: Record<number, Recipe>;
  keepMidR?: ReadonlySet<number>;
  /** lighting preset (lib/viewerLighting.ts) and the key light's direction; default Colour-true */
  light?: { id: LightId; dir?: LightDir };
}

/** Linear colour of the viewer background, used to fade out the regions that are not highlighted. */
const FADE_TO: [number, number, number] = [0.88, 0.87, 0.84];
const FADE = 0.7;
const EMPTY: number[] = [];
const DEFAULT_VIEWER_LIGHT = { id: 'colour-true' as LightId };

/**
 * three.js multiplies the transmitted light by the diffuse colour as well as by the attenuation colour.
 * Here the attenuation colour already carries the hue, and the body colour belongs only to the
 * (1 - transmission) diffuse share, so the transmitted term is computed with a white diffuse colour.
 */
function noBodyTint(m: THREE.MeshPhysicalMaterial) {
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace(
      '#include <transmission_fragment>',
      THREE.ShaderChunk.transmission_fragment.replace(
        'material.diffuseContribution,',
        'vec3( 1.0 ),',
      ),
    );
  };
  m.customProgramCacheKey = () => 'p3c-transmission-white';
}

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

/** Margin around the bounding sphere in the fit-to-view distance. */
const FIT_MARGIN = 1.15;

/** The 3MF transform (12 numbers, row-vector convention) as a three.js matrix. */
const matrixOf = (t: readonly number[], m: THREE.Matrix4) =>
  m.set(
    ...([t[0], t[3], t[6], t[9], t[1], t[4], t[7], t[10]] as const),
    ...([t[2], t[5], t[8], t[11], 0, 0, 0, 1] as const),
  );

/** Put the mesh at `t`, turned further by `turn` about `centre` (a ring being dragged). */
function place(
  mesh: THREE.Mesh,
  t: readonly number[],
  turn?: THREE.Quaternion,
  centre?: THREE.Vector3,
) {
  matrixOf(t, mesh.matrix);
  if (turn && centre) {
    const shift = centre.clone().sub(centre.clone().applyQuaternion(turn));
    mesh.matrix.premultiply(
      new THREE.Matrix4().makeRotationFromQuaternion(turn).setPosition(shift),
    );
  }
  mesh.matrixWorldNeedsUpdate = true;
  mesh.updateMatrixWorld();
}

export function Viewer({
  frame: view,
  plate,
  mode,
  assignments,
  optics,
  transparency = false,
  seeThrough,
  hidden = EMPTY,
  highlight = null,
  onPickRegion,
  rotate,
  resetTick = 0,
  light = DEFAULT_VIEWER_LIGHT,
  tops,
  keepR,
  mids,
  keepMidR,
}: Props) {
  const lightRef = useRef(light);
  lightRef.current = light;
  const applyLight = useRef<() => void>(() => {});
  const pickRef = useRef(onPickRegion);
  pickRef.current = onPickRegion;
  const [seeThroughDrawn, setSeeThroughDrawn] = useState(false);
  const toolRef = useRef(rotate);
  toolRef.current = rotate;
  const chip = useRef<HTMLSpanElement>(null);
  const gizmoRef = useRef<ReturnType<typeof createRotateGizmo> | null>(null);
  const overlay = useRef<{ faces: FaceOverlay; surface: Surface } | null>(null);
  const stopDrag = useRef<() => void>(() => {});
  const rotating = !!rotate;
  const host = useRef<HTMLDivElement>(null);
  const paint = useRef<Paint | null>(null);
  const bed = useRef<ReturnType<typeof createBuildPlate> | null>(null);
  const base = view?.base ?? null;
  const prepared = view?.prepared ?? null;
  const pose = view?.pose ?? null;
  const result = view?.result ?? null;
  const render = useRef<() => void>(() => {});
  const resetView = useRef<() => void>(() => {});
  /** show the model's geometry: fit a new model, keep the view of one that was only turned */
  const frame = useRef<(key: object, bs: THREE.Sphere) => void>(() => {});
  const scene = useRef<{
    mesh: THREE.Mesh;
    opaque: THREE.Material;
    scene: THREE.Scene;
    bs: THREE.Sphere;
    zMin: number;
    model: LoadedModel;
    t: number[];
  } | null>(null);
  const world = useRef<{
    scene: THREE.Scene;
    opaque: THREE.Material;
  } | null>(null);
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

    const opaque = new THREE.MeshLambertMaterial({
      vertexColors: true,
      // inverted faces (bad winding in OBJ/PLY) are shaded from the viewer's side instead of vanishing
      side: THREE.DoubleSide,
    });
    const colours = createPaint();
    colours.apply(opaque);
    paint.current = colours;
    world.current = { scene: threeScene, opaque };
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
    /** the triangle of the model under the ray, with its normal towards the viewer */
    const surfaceHit = () => {
      const sc = scene.current;
      const hit = sc && ray.intersectObject(sc.mesh, false)[0];
      if (!hit || hit.faceIndex == null) return null;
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
      const hit = surfaceHit();
      const onPatch =
        patch && (!hit || patch.distance <= hit.distance * (1 + 1e-4));
      o?.faces.lit(onPatch ? patch.index : null);
      o?.faces.spot(onPatch ? null : (hit?.local ?? null), o.surface);
      el.dataset.lit = onPatch ? `face ${patch.index}` : hit ? 'spot' : '';
      if (onPatch) {
        const normal = new THREE.Vector3(...patch.normal).applyNormalMatrix(
          new THREE.Matrix3().setFromMatrix4(scene.current!.mesh.matrixWorld),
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
      const sc = scene.current;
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
      request();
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
        const sc = scene.current;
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
      const m = scene.current!.model;
      pickRef.current?.(m.states[hit.tri] || (m.usedExtruders[0] ?? 1));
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
    // Fit to view: the bounding sphere (radius r) just fits the narrower of the vertical and horizontal
    // half-angles, distance r / sin(half-angle), plus 15% margin.
    const viewDir = new THREE.Vector3(1, -1.6, 1.1).normalize();
    const fit = () => {
      const bs = scene.current?.bs ?? lastBs;
      if (!bs) return;
      const vHalf = THREE.MathUtils.degToRad(camera.fov) / 2;
      const hHalf = Math.atan(Math.tan(vHalf) * camera.aspect);
      const dist = (bs.radius / Math.sin(Math.min(vHalf, hHalf))) * FIT_MARGIN;
      camera.position.copy(bs.center).addScaledVector(viewDir, dist);
      camera.near = dist / 100;
      camera.far = dist * 20;
      camera.updateProjectionMatrix();
      controls.target.copy(bs.center);
      controls.update();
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
      } else {
        const moved = bs.center.clone().sub(lastBs.center);
        lastBs = bs.clone();
        camera.position.add(moved);
        controls.target.add(moved);
        controls.update();
      }
      gizmo.place(bs.center, bs.radius);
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
            const m = scene.current!.mesh.matrixWorld;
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
      if (bed.current)
        el.dataset.plate = bed.current.seenFrom(camera.position.z)
          ? 'shown'
          : 'below';
      else delete el.dataset.plate;
      renderer.render(threeScene, camera);
      report();
    };
    const request = () => {
      if (!raf) raf = requestAnimationFrame(draw);
    };
    render.current = request;
    controls.addEventListener('change', request);
    let win = '';
    // setSize empties the canvas, and a ResizeObserver runs after that frame's animation callbacks: a draw asked
    // for with requestAnimationFrame would come one frame late and an empty canvas would be painted in between.
    // So the new size is drawn here, in the same callback (the observer fires at most once per frame).
    const resize = () => {
      const w = el.clientWidth,
        h = el.clientHeight;
      renderer.setSize(w, h);
      camera.aspect = w / Math.max(1, h);
      camera.updateProjectionMatrix();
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
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();

    return () => {
      cancelAnimationFrame(raf);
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
      opaque.dispose();
      colours.dispose();
      paint.current = null;
      renderer.dispose();
      canvas.remove();
      world.current = null;
      gizmoRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!base || !prepared) return;
    const { scene: threeScene, opaque } = world.current!;
    const geo = new THREE.BufferGeometry();
    const corners = base.positions.length / 3;
    geo.setAttribute('position', new THREE.BufferAttribute(base.positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(prepared.normals, 3));
    geo.setAttribute('aRegion', new THREE.BufferAttribute(prepared.region, 1));
    geo.setAttribute(
      'aTop',
      new THREE.BufferAttribute(new Uint8Array(corners), 1),
    );
    // in the model's own frame: the mesh matrix turns it
    const { center, radius } = prepared.bounds;
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(...center), radius);
    const mesh = new THREE.Mesh(geo, opaque);
    mesh.matrixAutoUpdate = false;
    threeScene.add(mesh);
    scene.current = {
      mesh,
      opaque,
      scene: threeScene,
      bs: geo.boundingSphere.clone(),
      zMin: prepared.bounds.zMin,
      model: base,
      t: T_IDENT,
    };
    return () => {
      threeScene.remove(mesh);
      geo.dispose();
      scene.current = null;
    };
  }, [base, prepared]);

  // where the model lies: the mesh's matrix, the camera's target and the rings follow it
  useEffect(() => {
    const sc = scene.current;
    if (!sc || !pose) return;
    sc.t = pose.t;
    sc.bs.center.set(...pose.bounds.center);
    sc.bs.radius = pose.bounds.radius;
    sc.zMin = pose.bounds.zMin;
    place(sc.mesh, pose.t);
    frame.current(sc.model, sc.bs);
    render.current();
  }, [base, prepared, pose?.t]);

  // the finished orientation: the faces in the top recipe and the angle of every corner to the bed
  useEffect(() => {
    const sc = scene.current;
    const colours = paint.current;
    if (!sc || !colours) return;
    const r = result?.rot ?? ROT_IDENT;
    colours.uniforms.uUp.value.set(r[2], r[5], r[8]);
    const top = sc.mesh.geometry.getAttribute('aTop') as THREE.BufferAttribute;
    if (result) {
      top.array = result.cornerTop;
    } else (top.array as Uint8Array).fill(0);
    top.needsUpdate = true;
    render.current();
  }, [base, prepared, result]);

  // the build plate, at the model's lowest point
  useEffect(() => {
    const { scene: threeScene } = world.current!;
    if (!plate || !base) return;
    const css = getComputedStyle(host.current!);
    const token = (name: string, fallback: string) =>
      css.getPropertyValue(name).trim() || fallback;
    const made = createBuildPlate(plate, {
      fill: token('--surface', '#ffffff'),
      line: token('--border-strong', '#8a8a8a'),
      major: token('--text-2', '#514c51'),
      front: token('--accent-base', '#bf3199'),
    });
    threeScene.add(made.group);
    bed.current = made;
    return () => {
      threeScene.remove(made.group);
      made.dispose();
      bed.current = null;
      render.current();
    };
  }, [base, plate?.origin.join(), plate?.size.join()]);

  useEffect(() => {
    if (pose) bed.current?.under(pose.bounds.zMin);
    render.current();
  }, [base, plate?.origin.join(), plate?.size.join(), pose?.t]);

  // the rotate tool's rings, and once found the faces the model can stand on
  useEffect(() => {
    const gizmo = gizmoRef.current!;
    const el = host.current!;
    if (!rotating || !base || !scene.current) return;
    gizmo.group.visible = true;
    gizmo.place(scene.current.bs.center, scene.current.bs.radius);
    render.current();
    let gone = false;
    let faces: FaceOverlay | null = null;
    const sc = scene.current!;
    void loadStanding(base.positions).then((standing) => {
      if (gone) return;
      const accent = getComputedStyle(el).getPropertyValue('--accent-base');
      faces = faceOverlay(
        standing,
        base.positions,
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
  }, [rotating, base, prepared]);

  // Materials per region: translucent recipes get a transmissive material (own geometry group, the
  // triangles are listed through an index buffer so the colour attribute keeps its order); all other
  // regions stay on the single cheap Lambert material with no groups.
  useEffect(() => {
    const sc = scene.current;
    if (!sc) return;
    const { mesh, opaque } = sc;
    const geo = mesh.geometry;
    const model = sc.model;
    const fallback = model.usedExtruders[0] ?? 1;
    const mats: THREE.Material[] = [opaque];
    const matOf = new Map<number, number>();
    const hide = new Set(hidden);
    const wantTrans = !!optics && transparency && mode === 'predicted';
    for (const a of wantTrans ? assignments : []) {
      if (seeThrough?.[a.sourceExtruder]) continue;
      let o;
      try {
        o = previewOptics(a.recipe, optics!);
      } catch {
        continue; // recipe not covered by the optics: stay opaque
      }
      if (!o.translucent) continue;
      const p = transmissiveParams(o);
      mats.push(
        new THREE.MeshPhysicalMaterial({
          vertexColors: true,
          transmission: p.transmission,
          thickness: p.thickness,
          attenuationColor: new THREE.Color().setRGB(
            ...p.attenuationColor,
            THREE.LinearSRGBColorSpace,
          ),
          attenuationDistance: p.attenuationDistance,
          roughness: p.roughness,
          // matte like the opaque material: no headlight highlight, so see-through parts keep the same lighting
          specularIntensity: 0,
          ior: p.ior,
          side: THREE.DoubleSide,
        }),
      );
      noBodyTint(mats[mats.length - 1] as THREE.MeshPhysicalMaterial);
      paint.current!.apply(mats[mats.length - 1]);
      matOf.set(a.sourceExtruder, mats.length - 1);
    }
    if (matOf.size || hide.size) {
      const states = model.states;
      const n = states.length;
      const mi = new Uint8Array(n);
      const counts = new Array<number>(mats.length).fill(0);
      for (let i = 0; i < n; i++) {
        const e = states[i] || fallback;
        mi[i] = matOf.get(e) ?? 0;
        if (!hide.has(e)) counts[mi[i]]++;
      }
      const start = new Array<number>(mats.length).fill(0);
      for (let k = 1; k < mats.length; k++)
        start[k] = start[k - 1] + counts[k - 1];
      const next = [...start];
      const index = new Uint32Array(
        (start[mats.length - 1] + counts[mats.length - 1]) * 3,
      );
      for (let i = 0; i < n; i++) {
        if (hide.has(states[i] || fallback)) continue;
        const o = next[mi[i]]++ * 3;
        index[o] = i * 3;
        index[o + 1] = i * 3 + 1;
        index[o + 2] = i * 3 + 2;
      }
      geo.setIndex(new THREE.BufferAttribute(index, 1));
      geo.clearGroups();
      mats.forEach((_, k) => {
        if (counts[k]) geo.addGroup(start[k] * 3, counts[k] * 3, k);
      });
      if (matOf.size) mesh.material = mats;
      setSeeThroughDrawn(matOf.size > 0);
    }
    render.current();
    return () => {
      geo.setIndex(null);
      geo.clearGroups();
      mesh.material = opaque;
      for (const m of mats) if (m !== opaque) m.dispose();
      setSeeThroughDrawn(false);
      render.current();
    };
  }, [
    base,
    prepared,
    mode,
    assignments,
    optics,
    transparency,
    hidden,
    seeThrough,
  ]);

  // the floor behind see-through parts lies under the model wherever it stands
  useEffect(() => {
    const sc = scene.current;
    if (!sc || !seeThroughDrawn) return;
    const floor = checkerFloor(sc.bs, sc.zMin);
    sc.scene.add(floor.mesh);
    render.current();
    return () => {
      sc.scene.remove(floor.mesh);
      floor.dispose();
      render.current();
    };
  }, [base, prepared, pose?.t, seeThroughDrawn]);

  // the colour of each mix at every surface angle: kept while only a flat colour (see-through, a drag) changes
  const mixLuts = useMemo(() => {
    const lut = new Map<number, Float32Array>();
    const lutMid = new Map<number, Float32Array>();
    const lutRegular = new Map<number, Float32Array>();
    const lutUnder = new Map<number, Float32Array>();
    if (mode !== 'predicted' || !base)
      return { lut, lutMid, lutRegular, lutUnder };
    const of = new Map(assignments.map((a) => [a.sourceExtruder, a]));
    for (const e of regionExtruders(base.usedExtruders)) {
      const a = of.get(e);
      if (!a) continue;
      const t = new Float32Array(LUT_STEPS * 3);
      for (let k = 0; k < LUT_STEPS; k++)
        t.set(toDisplayLin(predictedLinTop(a.recipe, k)), k * 3);
      lut.set(e, t);
      const m = new Float32Array(LUT_STEPS * 3);
      for (let k = 0; k < LUT_STEPS; k++)
        m.set(toDisplayLin(predictedLinMid(a.recipe, k)), k * 3);
      lutMid.set(e, m);
      const u = new Float32Array(LUT_STEPS * 3);
      for (let k = 0; k < LUT_STEPS; k++)
        u.set(toDisplayLin(predictedLinUnder(a.recipe, k)), k * 3);
      lutUnder.set(e, u);
      {
        const r = new Float32Array(LUT_STEPS * 3);
        for (let k = 0; k < LUT_STEPS; k++)
          r.set(toDisplayLin(predictedLinRegular(a.recipe, k)), k * 3);
        lutRegular.set(e, r);
      }
    }
    return { lut, lutMid, lutRegular, lutUnder };
  }, [base, mode, assignments, tops, mids]);

  // the colour table the shader reads: one row per region for top, regular and downward faces
  useEffect(() => {
    if (!base || !paint.current) return;
    const regions = regionExtruders(base.usedExtruders);
    const table = new Float32Array(regions.length * LUT_ROWS * LUT_STEPS * 4);
    const dim = highlight && highlight.length ? new Set(highlight) : null;
    regions.forEach((e, region) => {
      const col = hexToLin(base.sourcePalette[e - 1] ?? '#cccccc');
      const flat = mode === 'predicted' ? seeThrough?.[e] : undefined;
      const regular = mixLuts.lutRegular.get(e) ?? mixLuts.lut.get(e);
      // a downward face, a thin roof or a colour without a mix of its band shows the wall recipe
      // (the rows of viewerPaint.ts)
      const rows = [
        keepR?.has(e) ? regular : mixLuts.lut.get(e),
        keepMidR?.has(e)
          ? regular
          : (mixLuts.lutMid.get(e) ?? mixLuts.lut.get(e)),
        regular,
        mixLuts.lutUnder.get(e) ?? regular,
      ];
      rows.forEach((lut, row) => {
        for (let k = 0; k < LUT_STEPS; k++) {
          const o = ((region * LUT_ROWS + row) * LUT_STEPS + k) * 4;
          for (let ch = 0; ch < 3; ch++) {
            const v = flat
              ? flat[ch]
              : mode === 'predicted' && lut
                ? lut[k * 3 + ch]
                : col[ch];
            table[o + ch] =
              dim && !dim.has(e) ? v * (1 - FADE) + FADE_TO[ch] * FADE : v;
          }
        }
      });
    });
    paint.current.setTable(table);
    render.current();
  }, [base, mode, mixLuts, highlight, seeThrough, keepR, keepMidR]);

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
    </div>
  );
}
