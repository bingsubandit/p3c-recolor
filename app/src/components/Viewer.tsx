import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { hexToLin } from '../lib/color';
import {
  predictedLin,
  predictedLinRegular,
  toDisplayLin,
  topRecipeEnabled,
} from '../lib/optimizer';
import {
  TOP_PAINT,
  topFaceDecision,
  type TopRuleProcess,
} from '../lib/topFaceRule';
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
import { faceNormal } from '../lib/orientation';
import { smoothNormals } from '../lib/smoothNormals';
import type { ColorAssignment, LoadedModel } from '../lib/types';

THREE.ColorManagement.enabled = true;

/** pointer travel (px) up to which down+up is a click, not an orbit/pan drag; 4 px is the usual browser/OS drag threshold (Chromium 4, Windows 4) */
const CLICK_SLOP_PX = 4;

export type ViewMode = 'painted' | 'predicted';

const LUT_STEPS = 81; // 10..90 deg, 1 deg steps

interface Props {
  model: LoadedModel;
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
  /** Lay on face: a click on the model gives the clicked face's outward normal (instead of selecting a colour row) */
  onLayFace?: (normal: [number, number, number]) => void;
  /** increase to refit the camera to the model (Reset view) */
  resetTick?: number;
  /** print process (layer grid, top colour depth): with `?toprecipe` on, which faces get the top recipe is decided as the export does */
  topProcess?: TopRuleProcess;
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

export function Viewer({
  model,
  mode,
  assignments,
  optics,
  transparency = false,
  seeThrough,
  hidden = EMPTY,
  highlight = null,
  onPickRegion,
  onLayFace,
  resetTick = 0,
  light = DEFAULT_VIEWER_LIGHT,
  topProcess,
}: Props) {
  const lightRef = useRef(light);
  lightRef.current = light;
  const applyLight = useRef<() => void>(() => {});
  const pickRef = useRef(onPickRegion);
  pickRef.current = onPickRegion;
  const layRef = useRef(onLayFace);
  layRef.current = onLayFace;
  const host = useRef<HTMLDivElement>(null);
  const colorAttr = useRef<THREE.BufferAttribute | null>(null);
  const render = useRef<() => void>(() => {});
  const resetView = useRef<() => void>(() => {});
  const scene = useRef<{
    mesh: THREE.Mesh;
    opaque: THREE.Material;
    scene: THREE.Scene;
    bs: THREE.Sphere;
    zMin: number;
  } | null>(null);
  // crease-aware smoothed vertex normals: shading and the angle-dependent colour vary smoothly over curved surfaces
  const smooth = useMemo(() => smoothNormals(model.positions), [model]);
  // `?toprecipe`: the export's own decision per triangle (lib/topFaceRule.ts); a triangle that is not painted in the
  // top recipe there (downward face, thin roof) is shown in the regular recipe
  const topOn = topRecipeEnabled();
  const topMask = useMemo(
    () =>
      topOn && topProcess
        ? topFaceDecision(model.positions, topProcess)
        : undefined,
    [topOn, topProcess, model],
  );

  useEffect(() => {
    host.current!.style.cursor = onLayFace ? 'crosshair' : '';
  }, [onLayFace]);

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

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(model.positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(smooth.normals, 3));
    const ca = new THREE.BufferAttribute(
      new Float32Array(model.positions.length),
      3,
    );
    geo.setAttribute('color', ca);
    colorAttr.current = ca;
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    const opaque = new THREE.MeshLambertMaterial({
      vertexColors: true,
      // inverted faces (bad winding in OBJ/PLY) are shaded from the viewer's side instead of vanishing
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, opaque);
    threeScene.add(mesh);

    const bs = geo.boundingSphere!;
    scene.current = {
      mesh,
      opaque,
      scene: threeScene,
      bs,
      zMin: geo.boundingBox!.min.z,
    };
    const controls = createTurntable(camera, renderer.domElement);
    controls.target.copy(bs.center);
    // Fit to view: the bounding sphere (radius r) just fits the narrower of the vertical and horizontal
    // half-angles, distance r / sin(half-angle), plus 15% margin.
    const viewDir = new THREE.Vector3(1, -1.6, 1.1).normalize();
    const fit = () => {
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
    fit();
    controls.update();

    // click (not drag) on the model selects its colour row
    const ray = new THREE.Raycaster();
    let down: { x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => (down = { x: e.clientX, y: e.clientY });
    const onUp = (e: PointerEvent) => {
      const d = down;
      down = null;
      if (
        !d ||
        !(pickRef.current || layRef.current) ||
        Math.hypot(e.clientX - d.x, e.clientY - d.y) > CLICK_SLOP_PX
      )
        return;
      const r = renderer.domElement.getBoundingClientRect();
      ray.setFromCamera(
        new THREE.Vector2(
          ((e.clientX - r.left) / r.width) * 2 - 1,
          -((e.clientY - r.top) / r.height) * 2 + 1,
        ),
        camera,
      );
      const hit = ray.intersectObject(mesh, false)[0];
      if (!hit || hit.faceIndex == null) {
        // empty space: deselect, except while laying a face (that mode keeps its own behaviour)
        if (!hit && !layRef.current) pickRef.current?.(null);
        return;
      }
      const tri = geo.index
        ? Math.floor(geo.index.getX(hit.faceIndex * 3) / 3)
        : hit.faceIndex;
      if (layRef.current) {
        const n = faceNormal(model.positions, tri);
        // the side the camera sees (a face with a flipped winding is shaded from the viewer's side too)
        const d = ray.ray.direction;
        const s = n[0] * d.x + n[1] * d.y + n[2] * d.z > 0 ? -1 : 1;
        layRef.current([n[0] * s, n[1] * s, n[2] * s]);
        return;
      }
      pickRef.current?.(model.states[tri] || (model.usedExtruders[0] ?? 1));
    };
    // double-click focuses the orbit target on the surface point under the pointer
    const onDbl = (e: MouseEvent) => {
      const r = renderer.domElement.getBoundingClientRect();
      ray.setFromCamera(
        new THREE.Vector2(
          ((e.clientX - r.left) / r.width) * 2 - 1,
          -((e.clientY - r.top) / r.height) * 2 + 1,
        ),
        camera,
      );
      const hit = ray.intersectObject(mesh, false)[0];
      if (!hit) return;
      camera.position.add(hit.point.clone().sub(controls.target));
      controls.target.copy(hit.point);
      controls.update();
    };
    renderer.domElement.addEventListener('dblclick', onDbl);
    renderer.domElement.addEventListener('pointerdown', onDown);
    renderer.domElement.addEventListener('pointerup', onUp);

    let raf = 0;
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
      renderer.render(threeScene, camera);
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
      renderer.domElement.removeEventListener('dblclick', onDbl);
      renderer.domElement.removeEventListener('pointerdown', onDown);
      renderer.domElement.removeEventListener('pointerup', onUp);
      ro.disconnect();
      controls.dispose();
      geo.dispose();
      opaque.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      colorAttr.current = null;
      scene.current = null;
    };
  }, [model, smooth]);

  // Materials per region: translucent recipes get a transmissive material (own geometry group, the
  // triangles are listed through an index buffer so the colour attribute keeps its order); all other
  // regions stay on the single cheap Lambert material with no groups.
  useEffect(() => {
    const sc = scene.current;
    if (!sc) return;
    const { mesh, opaque } = sc;
    const geo = mesh.geometry;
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
      matOf.set(a.sourceExtruder, mats.length - 1);
    }
    let floor: ReturnType<typeof checkerFloor> | null = null;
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
      if (matOf.size) {
        mesh.material = mats;
        floor = checkerFloor(sc.bs, sc.zMin);
        sc.scene.add(floor.mesh);
      }
    }
    render.current();
    return () => {
      geo.setIndex(null);
      geo.clearGroups();
      mesh.material = opaque;
      for (const m of mats) if (m !== opaque) m.dispose();
      if (floor) {
        sc.scene.remove(floor.mesh);
        floor.dispose();
      }
      render.current();
    };
  }, [model, mode, assignments, optics, transparency, hidden, seeThrough]);

  // the colour of each mix at every surface angle: kept while only a flat colour (see-through, a drag) changes
  const mixLuts = useMemo(() => {
    const lut = new Map<number, Float32Array>();
    const lutRegular = new Map<number, Float32Array>();
    if (mode !== 'predicted') return { lut, lutRegular };
    const of = new Map(assignments.map((a) => [a.sourceExtruder, a]));
    const fallback = model.usedExtruders[0] ?? 1;
    for (const e of new Set([...model.usedExtruders, fallback])) {
      const a = of.get(e);
      if (!a) continue;
      const t = new Float32Array(LUT_STEPS * 3);
      for (let k = 0; k < LUT_STEPS; k++)
        t.set(toDisplayLin(predictedLin(a.recipe, 10 + k)), k * 3);
      lut.set(e, t);
      if (topMask) {
        const r = new Float32Array(LUT_STEPS * 3);
        for (let k = 0; k < LUT_STEPS; k++)
          r.set(toDisplayLin(predictedLinRegular(a.recipe, 10 + k)), k * 3);
        lutRegular.set(e, r);
      }
    }
    return { lut, lutRegular };
  }, [model, mode, assignments, topMask]);

  useEffect(() => {
    const ca = colorAttr.current;
    if (!ca) return;
    const arr = ca.array as Float32Array;
    const states = model.states;
    const fallback = model.usedExtruders[0] ?? 1;
    const lut = new Map<number, Float32Array>(mixLuts.lut);
    const lutRegular = mixLuts.lutRegular;
    const rgbOf = new Map<number, [number, number, number]>();
    for (const e of new Set([...model.usedExtruders, fallback])) {
      rgbOf.set(e, hexToLin(model.sourcePalette[e - 1] ?? '#cccccc'));
      const flat = seeThrough?.[e];
      if (mode === 'predicted' && flat) {
        const t = new Float32Array(LUT_STEPS * 3);
        for (let k = 0; k < LUT_STEPS; k++) t.set(flat, k * 3);
        lut.set(e, t);
      }
    }
    const dim = highlight && highlight.length ? new Set(highlight) : null;
    for (let i = 0; i < states.length; i++) {
      const e = states[i] || fallback;
      const t =
        topMask && topMask[i] !== TOP_PAINT
          ? (lutRegular.get(e) ?? lut.get(e))
          : lut.get(e);
      const o = i * 9;
      if (mode === 'predicted' && t) {
        // per corner: the LUT is sampled at the smoothed normal's angle, interpolating between steps
        for (let c = 0; c < 3; c++) {
          const f = Math.min(90, Math.max(10, smooth.tilt[i * 3 + c])) - 10;
          const k0 = Math.min(LUT_STEPS - 2, Math.floor(f));
          const w = f - k0;
          for (let ch = 0; ch < 3; ch++)
            arr[o + c * 3 + ch] =
              t[k0 * 3 + ch] * (1 - w) + t[(k0 + 1) * 3 + ch] * w;
        }
      } else {
        const col =
          rgbOf.get(e) ?? hexToLin(model.sourcePalette[e - 1] ?? '#cccccc');
        for (let c = 0; c < 3; c++)
          for (let ch = 0; ch < 3; ch++) arr[o + c * 3 + ch] = col[ch];
      }
      if (dim && !dim.has(e)) {
        for (let c = 0; c < 9; c++)
          arr[o + c] = arr[o + c] * (1 - FADE) + FADE_TO[c % 3] * FADE;
      }
    }
    ca.needsUpdate = true;
    render.current();
  }, [model, mode, mixLuts, smooth, highlight, seeThrough, topMask]);

  // a new preset or key direction: set the intensities and the background, draw again
  useEffect(() => {
    applyLight.current();
  }, [light.id, light.dir?.az, light.dir?.el]);

  // the Reset view control lives in the viewport overlay (ViewToggle); each tick refits the camera
  useEffect(() => {
    if (resetTick) resetView.current();
  }, [resetTick]);

  return <div className="viewer" ref={host} />;
}
