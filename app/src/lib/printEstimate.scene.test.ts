// The estimate of several objects over plates (project/research/multi-object.md, "Estimate").
import { describe, expect, it } from 'vitest';
import p3c from '../assets/p3c_project_settings.json';
import {
  FIT,
  estimateFromGeometry,
  estimatePlates,
  objectLayers,
  processOf,
  sliceGeometry,
} from './printEstimate';
import type { Recipe } from './types';

const P = processOf(p3c as unknown as Record<string, unknown>);

/** a closed box, extruder 1 */
function box(w: number, d: number, h: number) {
  const v = (i: number) => [i & 1 ? w : 0, i & 2 ? d : 0, i & 4 ? h : 0];
  const quads = [
    [0, 2, 3, 1],
    [4, 5, 7, 6],
    [0, 1, 5, 4],
    [2, 6, 7, 3],
    [0, 4, 6, 2],
    [1, 3, 7, 5],
  ];
  const positions = Float32Array.from(
    quads.flatMap(([a, b, c, e]) => [a, b, c, a, c, e].flatMap(v)),
  );
  return sliceGeometry(positions, new Uint16Array(12).fill(1), 1, P);
}

const mix: Recipe = { slots: [1, 5], ratios: [0.5, 0.5] };
const other: Recipe = { slots: [2, 3], ratios: [0.5, 0.5] };
const tall = box(20, 20, 20);
const low = box(20, 20, 10);
const of = (g: typeof tall, r: Recipe) =>
  objectLayers(g, { recipes: { 1: r }, process: P });

describe('estimate over plates', () => {
  const single = estimateFromGeometry(tall, {
    recipes: { 1: mix },
    process: P,
  });

  it('one object on one plate is its own estimate', () => {
    expect(estimatePlates([[of(tall, mix)]], P)).toEqual(single);
  });

  it('on one plate the changes are those of the filaments of each layer, not the sum of the objects', () => {
    const two = estimatePlates([[of(tall, mix), of(tall, mix)]], P);
    expect(two.switches.total).toBe(single.switches.total);
    expect(two.layers).toBe(single.layers);
    expect(two.grams).toBeGreaterThan(1.8 * single.modelGrams);
    expect(two.seconds).toBeLessThan(2 * single.seconds - FIT.prepareSeconds);
    // other filaments on the plate are changed into in every layer they share
    const apart = estimatePlates([[of(tall, mix), of(low, other)]], P);
    expect(apart.switches.total).toBeGreaterThan(two.switches.total);
    expect(apart.switches.perLayer[apart.layers - 1]).toBeLessThan(
      apart.switches.perLayer[1],
    );
  });

  it('plates add up, each with its own start and tower', () => {
    const b = estimateFromGeometry(low, { recipes: { 1: other }, process: P });
    const two = estimatePlates([[of(tall, mix)], [of(low, other)]], P);
    expect(two.layers).toBe(single.layers + b.layers);
    expect(two.switches.total).toBe(single.switches.total + b.switches.total);
    expect(two.seconds).toBeCloseTo(single.seconds + b.seconds, 6);
    expect(two.grams).toBeCloseTo(single.grams + b.grams, 6);
    expect(two.switches.perLayer).toHaveLength(two.layers);
  });
});
