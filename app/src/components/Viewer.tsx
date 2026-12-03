import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { hexToLin } from '../lib/color';
import { predictedLin } from '../lib/optimizer';
import {
  previewOptics,
  transmissiveParams,
  type OpticsSource,
} from '../lib/previewOptics';
import { smoothNormals } from '../lib/smoothNormals';
import type { ColorAssignment, LoadedModel } from '../lib/types';

THREE.ColorManagement.enabled = true;

export type ViewMode = 'painted' | 'predicted';

const LUT_STEPS = 81; // 10..90 deg, 1 deg steps

interface Props {
  model: LoadedModel;
  mode: ViewMode;
  assignments: ColorAssignment[];
  /** light-model optics per filament slot; with `transparency` on, translucent regions render see-through */
  optics?: OpticsSource;
  transparency?: boolean;
}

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

/** Light checker floor behind the model so see-through parts have something to show. */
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

export function Viewer({
  model,
  mode,
  assignments,
  optics,
  transparency = false,
}: Props) {
  const host = useRef<HTMLDivElement>(null);
  const colorAttr = useRef<THREE.BufferAttribute | null>(null);
  const render = useRef<() => void>(() => {});
  const scene = useRef<{
    mesh: THREE.Mesh;
    opaque: THREE.Material;
    scene: THREE.Scene;
    bs: THREE.Sphere;
    zMin: number;
  } | null>(null);
  // crease-aware smoothed vertex normals: shading and the angle-dependent colour vary smoothly over curved surfaces
  const smooth = useMemo(() => smoothNormals(model.positions), [model]);

  useEffect(() => {
    const el = host.current!;
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setClearColor(0xf1f0ec);
    // the refraction buffer is blurred anyway (frosted FDM): half resolution costs little look, saves fill rate
    renderer.transmissionResolutionScale = 0.5;
    el.appendChild(renderer.domElement);

    const threeScene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 10000);
    camera.up.set(0, 0, 1);
    threeScene.add(new THREE.AmbientLight(0xffffff, Math.PI * 0.68));
    const dir = new THREE.DirectionalLight(0xffffff, Math.PI * 0.32);
    threeScene.add(dir, dir.target);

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
    const opaque = new THREE.MeshLambertMaterial({ vertexColors: true });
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
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(bs.center);
    camera.position
      .copy(bs.center)
      .add(
        new THREE.Vector3(1, -1.6, 1.1)
          .normalize()
          .multiplyScalar(bs.radius * 3.2),
      );
    camera.near = bs.radius / 100;
    camera.far = bs.radius * 20;
    controls.update();

    let raf = 0;
    const draw = () => {
      raf = 0;
      dir.position.copy(camera.position);
      dir.target.position.copy(controls.target);
      renderer.render(threeScene, camera);
    };
    const request = () => {
      if (!raf) raf = requestAnimationFrame(draw);
    };
    render.current = request;
    controls.addEventListener('change', request);
    const resize = () => {
      const w = el.clientWidth,
        h = el.clientHeight;
      renderer.setSize(w, h);
      camera.aspect = w / Math.max(1, h);
      camera.updateProjectionMatrix();
      request();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    resize();

    return () => {
      cancelAnimationFrame(raf);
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
    if (!sc || !optics || !transparency || mode !== 'predicted') return;
    const { mesh, opaque } = sc;
    const geo = mesh.geometry;
    const fallback = model.usedExtruders[0] ?? 1;
    const mats: THREE.Material[] = [opaque];
    const matOf = new Map<number, number>();
    for (const a of assignments) {
      let o;
      try {
        o = previewOptics(a.recipe, optics);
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
          ior: p.ior,
          side: THREE.DoubleSide,
        }),
      );
      noBodyTint(mats[mats.length - 1] as THREE.MeshPhysicalMaterial);
      matOf.set(a.sourceExtruder, mats.length - 1);
    }
    let floor: ReturnType<typeof checkerFloor> | null = null;
    if (matOf.size) {
      const states = model.states;
      const n = states.length;
      const mi = new Uint8Array(n);
      const counts = new Array<number>(mats.length).fill(0);
      for (let i = 0; i < n; i++) {
        mi[i] = matOf.get(states[i] || fallback) ?? 0;
        counts[mi[i]]++;
      }
      const start = new Array<number>(mats.length).fill(0);
      for (let k = 1; k < mats.length; k++)
        start[k] = start[k - 1] + counts[k - 1];
      const next = [...start];
      const index = new Uint32Array(n * 3);
      for (let i = 0; i < n; i++) {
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
      mesh.material = mats;
      floor = checkerFloor(sc.bs, sc.zMin);
      sc.scene.add(floor.mesh);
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
  }, [model, mode, assignments, optics, transparency]);

  useEffect(() => {
    const ca = colorAttr.current;
    if (!ca) return;
    const arr = ca.array as Float32Array;
    const states = model.states;
    const fallback = model.usedExtruders[0] ?? 1;
    const lut = new Map<number, Float32Array>();
    const rgbOf = new Map<number, [number, number, number]>();
    for (const e of new Set([...model.usedExtruders, fallback])) {
      rgbOf.set(e, hexToLin(model.sourcePalette[e - 1] ?? '#cccccc'));
      const a = assignments.find((x) => x.sourceExtruder === e);
      if (mode === 'predicted' && a) {
        const t = new Float32Array(LUT_STEPS * 3);
        for (let k = 0; k < LUT_STEPS; k++)
          t.set(predictedLin(a.recipe, 10 + k), k * 3);
        lut.set(e, t);
      }
    }
    for (let i = 0; i < states.length; i++) {
      const e = states[i] || fallback;
      const t = lut.get(e);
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
    }
    ca.needsUpdate = true;
    render.current();
  }, [model, mode, assignments, smooth]);

  return <div className="viewer" ref={host} />;
}
