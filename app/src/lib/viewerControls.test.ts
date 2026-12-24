// @vitest-environment jsdom
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BED_UP, MAX_POLAR, createTurntable } from './viewerControls';

function rig() {
  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 1000);
  const el = document.createElement('div');
  const controls = createTurntable(camera, el);
  controls.target.set(5, 5, 5);
  camera.position.set(60, -80, 50);
  controls.update();
  return { camera, controls };
}

/** Z-up spherical coordinates of the camera about the target: polar from +z, azimuth in the bed plane. */
const zSph = (c: THREE.Camera, t: THREE.Vector3) => {
  const d = c.position.clone().sub(t);
  return {
    r: d.length(),
    phi: Math.acos(d.z / d.length()),
    th: Math.atan2(d.y, d.x),
  };
};
const fromZ = (r: number, phi: number, th: number) =>
  new THREE.Vector3(
    Math.sin(phi) * Math.cos(th),
    Math.sin(phi) * Math.sin(th),
    Math.cos(phi),
  ).multiplyScalar(r);
const polar = (c: THREE.Camera, t: THREE.Vector3) => zSph(c, t).phi;

describe('turntable camera', () => {
  it('uses the bed normal as up and slicer mouse buttons', () => {
    const { camera, controls } = rig();
    expect(camera.up.toArray()).toEqual(BED_UP.toArray());
    expect(controls.mouseButtons.LEFT).toBe(THREE.MOUSE.ROTATE);
    expect(controls.mouseButtons.RIGHT).toBe(THREE.MOUSE.PAN);
    expect(controls.mouseButtons.MIDDLE).toBe(THREE.MOUSE.PAN);
    expect(controls.zoomToCursor).toBe(true);
  });

  it('never rolls: after any orbit sequence the camera right vector is horizontal and up stays bed up', () => {
    const { camera, controls } = rig();
    let seed = 7;
    const rnd = () =>
      ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
    for (let i = 0; i < 300; i++) {
      const s = zSph(camera, controls.target);
      camera.position
        .copy(controls.target)
        .add(
          fromZ(
            s.r * (1 + rnd() * 0.1),
            s.phi + rnd() * 1.2,
            s.th + rnd() * 1.5,
          ),
        );
      controls.update();
      const right = new THREE.Vector3().setFromMatrixColumn(
        camera.matrixWorld,
        0,
      );
      expect(Math.abs(right.z)).toBeLessThan(1e-6);
      expect(camera.up.toArray()).toEqual([0, 0, 1]);
    }
  });

  // Requirement changed at the owner's request (Dec 21): the camera may orbit all the way underneath (was 100 deg).
  it('reaches the bottom pole without flipping and keeps the horizon level', () => {
    const { camera, controls } = rig();
    camera.position.copy(controls.target).add(new THREE.Vector3(0, 0, 100));
    controls.update();
    expect(polar(camera, controls.target)).toBeLessThan(0.01);
    expect(MAX_POLAR).toBe(Math.PI);
    for (const dir of [
      new THREE.Vector3(0.05, 0, -100),
      new THREE.Vector3(0, 0, -100),
      new THREE.Vector3(0, 0, -100.0001),
    ]) {
      camera.position.copy(controls.target).add(dir);
      controls.update();
      const p = polar(camera, controls.target);
      expect(p).toBeGreaterThan(Math.PI - 0.01);
      expect(p).toBeLessThanOrEqual(Math.PI);
      // looking up at the target, not flipped, and no roll
      const look = new THREE.Vector3();
      camera.getWorldDirection(look);
      const toTarget = controls.target.clone().sub(camera.position).normalize();
      expect(look.dot(toTarget)).toBeGreaterThan(0.999999);
      expect(look.z).toBeGreaterThan(0.99);
      camera.updateMatrixWorld();
      const right = new THREE.Vector3().setFromMatrixColumn(
        camera.matrixWorld,
        0,
      );
      expect(Math.abs(right.z)).toBeLessThan(1e-6);
      const pos = camera.position.clone();
      controls.update();
      expect(camera.position.distanceTo(pos)).toBeLessThan(1e-6);
    }
  });
});
