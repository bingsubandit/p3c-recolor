import * as THREE from 'three';
import { createBuildPlate, MINOR_MM } from '../src/components/buildPlate';

const SIZE = 256;
const W = 640;
const H = 480;

/**
 * The plate seen as the viewer frames a small model (near = dist / 100), most of it running on behind the camera.
 * Returns how many places on the grid lines in view show no line, and how many places between them show something.
 */
export function run() {
  const renderer = new THREE.WebGLRenderer({ preserveDrawingBuffer: true });
  renderer.setSize(W, H);
  renderer.setClearColor(0xffffff);
  const plate = createBuildPlate(
    { origin: [-SIZE / 2, -SIZE / 2], size: [SIZE, SIZE] },
    { fill: '#ffffff', line: '#000000', major: '#000000', front: '#ffffff' },
  );
  plate.under(0);
  const scene = new THREE.Scene();
  scene.add(plate.group);
  const camera = new THREE.PerspectiveCamera(35, W / H, 0.6, 1200);
  camera.up.set(0, 0, 1);
  camera.position.set(-30, -40, 32);
  camera.lookAt(0, 0, 8);
  camera.updateMatrixWorld();
  renderer.render(scene, camera);
  const gl = renderer.getContext();
  const px = new Uint8Array(W * H * 4);
  gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
  renderer.dispose();

  /** the darkest pixel within `r` of where the point of the plate shows, undefined out of view */
  const darkest = (x: number, y: number, r: number) => {
    const p = new THREE.Vector3(x, y, plate.group.position.z);
    if (p.clone().applyMatrix4(camera.matrixWorldInverse).z > -1) return;
    p.project(camera);
    const col = Math.round(((p.x + 1) / 2) * W);
    const row = Math.round(((p.y + 1) / 2) * H);
    if (col < r || row < r || col >= W - r || row >= H - r) return;
    let low = 255;
    for (let j = row - r; j <= row + r; j++)
      for (let i = col - r; i <= col + r; i++)
        low = Math.min(low, px[4 * (j * W + i)]);
    return low;
  };
  const found = { lines: 0, missing: 0, between: 0, stray: 0 };
  const cells = Math.floor(SIZE / MINOR_MM);
  for (let i = 1; i < cells; i++)
    for (let j = 0; j < cells; j++) {
      const at = -SIZE / 2 + i * MINOR_MM;
      const mid = -SIZE / 2 + (j + 0.5) * MINOR_MM;
      for (const v of [darkest(at, mid, 2), darkest(mid, at, 2)]) {
        if (v === undefined) continue;
        found.lines++;
        if (v > 240) found.missing++;
      }
    }
  // the middles of the near cells, wide enough on screen to hold nothing of a line
  const middle = (j: number) => -SIZE / 2 + (j + 0.5) * MINOR_MM;
  for (let i = 9; i < 16; i++)
    for (let j = 9; j < 16; j++) {
      const v = darkest(middle(i), middle(j), 3);
      if (v === undefined) continue;
      found.between++;
      if (v < 250) found.stray++;
    }
  return found;
}
