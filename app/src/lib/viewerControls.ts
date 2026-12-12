import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

/** Bed up (Z-up, like the models after loading and like Bambu Studio's scene). */
export const BED_UP = new THREE.Vector3(0, 0, 1);

/** Looking up from just below the bed is allowed (100 deg from straight down), straight down is 0. */
export const MAX_POLAR = THREE.MathUtils.degToRad(100);

/**
 * Turntable orbit as in slicers (Bambu Studio, PrusaSlicer): the camera orbits the target around the bed's
 * vertical axis and elevates, never rolls (the up vector stays the bed normal and the horizon stays level),
 * and the polar angle is clamped so it cannot flip over the pole. Left-drag orbits, right or middle drag pans,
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
