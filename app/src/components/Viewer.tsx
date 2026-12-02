import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { hexToLin } from '../lib/color';
import { predictedLin } from '../lib/optimizer';
import type { ColorAssignment, LoadedModel } from '../lib/types';

THREE.ColorManagement.enabled = true;

export type ViewMode = 'painted' | 'predicted';

const LUT_STEPS = 81; // 10..90 deg, 1 deg steps

function faceAngles(positions: Float32Array): Float32Array {
  const n = positions.length / 9;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * 9;
    const ux = positions[o + 3] - positions[o],
      uy = positions[o + 4] - positions[o + 1],
      uz = positions[o + 5] - positions[o + 2];
    const vx = positions[o + 6] - positions[o],
      vy = positions[o + 7] - positions[o + 1],
      vz = positions[o + 8] - positions[o + 2];
    const nx = uy * vz - uz * vy,
      ny = uz * vx - ux * vz,
      nzr = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nzr) || 1;
    const a = (Math.acos(Math.min(1, Math.abs(nzr / len))) * 180) / Math.PI;
    out[i] = Math.min(90, Math.max(10, a));
  }
  return out;
}

interface Props {
  model: LoadedModel;
  mode: ViewMode;
  assignments: ColorAssignment[];
}

export function Viewer({ model, mode, assignments }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const colorAttr = useRef<THREE.BufferAttribute | null>(null);
  const render = useRef<() => void>(() => {});
  const angles = useMemo(() => faceAngles(model.positions), [model]);

  useEffect(() => {
    const el = host.current!;
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setClearColor(0xf1f0ec);
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 10000);
    camera.up.set(0, 0, 1);
    scene.add(new THREE.AmbientLight(0xffffff, Math.PI * 0.68));
    const dir = new THREE.DirectionalLight(0xffffff, Math.PI * 0.32);
    scene.add(dir, dir.target);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(model.positions, 3));
    geo.computeVertexNormals();
    const ca = new THREE.BufferAttribute(
      new Float32Array(model.positions.length),
      3,
    );
    geo.setAttribute('color', ca);
    colorAttr.current = ca;
    geo.computeBoundingBox();
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(
      geo,
      new THREE.MeshLambertMaterial({ vertexColors: true }),
    );
    scene.add(mesh);

    const bs = geo.boundingSphere!;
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
      renderer.render(scene, camera);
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
      (mesh.material as THREE.Material).dispose();
      renderer.dispose();
      renderer.domElement.remove();
      colorAttr.current = null;
    };
  }, [model]);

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
      let r: number, g: number, b: number;
      if (mode === 'predicted' && t) {
        const k = Math.round(angles[i] - 10) * 3;
        r = t[k];
        g = t[k + 1];
        b = t[k + 2];
      } else {
        const c =
          rgbOf.get(e) ?? hexToLin(model.sourcePalette[e - 1] ?? '#cccccc');
        r = c[0];
        g = c[1];
        b = c[2];
      }
      const o = i * 9;
      arr[o] = arr[o + 3] = arr[o + 6] = r;
      arr[o + 1] = arr[o + 4] = arr[o + 7] = g;
      arr[o + 2] = arr[o + 5] = arr[o + 8] = b;
    }
    ca.needsUpdate = true;
    render.current();
  }, [model, mode, assignments, angles]);

  return <div className="viewer" ref={host} />;
}
