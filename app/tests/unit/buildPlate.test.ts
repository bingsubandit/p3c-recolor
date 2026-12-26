import * as THREE from 'three';
import { expect, test } from 'vitest';
import {
  createBuildPlate,
  FRONT_MM,
  gridLines,
} from '../../src/components/buildPlate';
import { bedOf } from '../../src/lib/printers/bed';
import { emptySession, parseSession } from '../../src/lib/state/session';

const COLOURS = {
  fill: '#ffffff',
  line: '#888888',
  major: '#555555',
  front: '#bf3199',
};

test('lines every 10 mm, the multiples of 50 stronger', () => {
  const [minor, major] = gridLines(128);
  expect(major).toEqual([50, 100]);
  expect(minor).toEqual([10, 20, 30, 40, 60, 70, 80, 90, 110, 120]);
});

test('the P3C plate covers the bed in export coordinates, its bar in front of the lowest y', () => {
  const [x0, y0, x1, y1] = bedOf().bbox;
  const plate = createBuildPlate(
    { origin: [x0, y0], size: [x1 - x0, y1 - y0] },
    COLOURS,
  );
  plate.under(0);
  plate.group.updateMatrixWorld(true);
  const box = (name: string) =>
    new THREE.Box3().setFromObject(plate.group.getObjectByName(name)!);
  expect([box('plate').min.x, box('plate').min.y]).toEqual([0, 0]);
  expect([box('plate').max.x, box('plate').max.y]).toEqual([256, 256]);
  expect(box('front').max.y).toBeCloseTo(0);
  expect(box('front').min.y).toBeCloseTo(-FRONT_MM);
  // under the model, never in its bottom face
  expect(box('plate').max.z).toBeLessThan(0);
});

test('it is not drawn for a camera below it', () => {
  const plate = createBuildPlate({ origin: [0, 0], size: [10, 10] }, COLOURS);
  plate.under(5);
  expect(plate.seenFrom(20)).toBe(true);
  expect(plate.seenFrom(0)).toBe(false);
  expect(plate.group.visible).toBe(false);
});

test('the plate is shown unless the stored preferences say it was switched off', () => {
  const stored = (prefs: object) =>
    parseSession({ ...emptySession(), prefs }).prefs.plate;
  expect(stored({})).toBeUndefined();
  expect(stored({ plate: false })).toBe(false);
  expect(stored({ plate: 'no' })).toBeUndefined();
});
