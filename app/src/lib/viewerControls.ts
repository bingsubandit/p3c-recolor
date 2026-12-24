import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

/** Bed up (Z-up, like the models after loading and like Bambu Studio's scene). */
export const BED_UP = new THREE.Vector3(0, 0, 1);

/**
 * The whole polar range is allowed: 0 is straight down, pi is straight up from underneath (Maia, Dec 21: orbit all
 * the way under the model). OrbitControls keeps the camera a hair (EPS) inside both poles so the look-at never
 * degenerates against the up vector, hence no flip or jitter at the bottom pole.
 */
export const MAX_POLAR = Math.PI;

/**
 * Turntable orbit as in slicers (Bambu Studio, PrusaSlicer): the camera orbits the target around the bed's
 * vertical axis and elevates, never rolls (the up vector stays the bed normal and the horizon stays level),
 * and the polar angle is clamped to [0, pi] so it cannot flip over either pole (the camera may look from underneath). Left-drag orbits, right or middle drag pans,
 * wheel and trackpad scroll or pinch zoom toward the pointer, one finger orbits and two fingers pinch and pan.
 * (Bambu Studio's documented mouse scheme: left rotate, right or middle pan, wheel zoom.)
 */
export function createTurntable(
  camera: THREE.Camera,
  dom: HTMLElement,
): OrbitControls {
  // OrbitControls reads camera.up once, in its constructor: set it first
  camera.up.copy(BED_UP);
  const controls = new OrbitControls(camera, dom);
  controls.minPolarAngle = 0;
  controls.maxPolarAngle = MAX_POLAR;
  controls.enableRotate = true;
  controls.enablePan = true;
  controls.screenSpacePanning = true;
  controls.zoomToCursor = true;
  controls.enableDamping = false;
  controls.mouseButtons = {
    LEFT: THREE.MOUSE.ROTATE,
    MIDDLE: THREE.MOUSE.PAN,
    RIGHT: THREE.MOUSE.PAN,
  };
  controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
  return controls;
}
