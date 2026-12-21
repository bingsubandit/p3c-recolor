import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { VIEW_FACES } from '../../src/lib/calibration/tops/topsReadout';
import { faceCornersPx } from '../../src/lib/calibration/tops/topsSynth';
import { devPlate, type DevManifest } from '../../src/lib/devTasks';
import {
  TOPS_GEOMETRY as geom,
  TOPS_PIECES,
  TOPS_VIEWS,
  elementName,
  parseSlotKey,
  slotKey,
  topsDescriptor,
  topsElements,
  topsSteps,
  topsViewCamera,
} from '../../src/lib/devTops';
import { exampleStep } from '../../src/lib/devTopsExample';

const here = dirname(fileURLToPath(import.meta.url));
const manifest = JSON.parse(
  readFileSync(
    join(here, '..', '..', '..', 'data', 'dev-marking', 'tasks.json'),
    'utf8',
  ),
) as DevManifest;

describe('tops marking task: the slots, steps and instructions come from the frozen geometry', () => {
  const desc = topsDescriptor(geom);
  it('one slot per piece and view', () => {
    expect(TOPS_PIECES(geom)).toEqual([1, 2]);
    expect(desc.slots.map((s) => s.key)).toEqual(
      TOPS_PIECES(geom).flatMap((p) => TOPS_VIEWS.map((v) => slotKey(p, v))),
    );
    expect(parseSlotKey('P2_perp45')).toEqual({ piece: 2, view: 'perp45' });
    expect(parseSlotKey('P2_side')).toBeNull();
  });
  it("every face of the slot is clicked in two rounds of 4 corners, the corners being the geometry's own", () => {
    for (const s of desc.slots) {
      const k = parseSlotKey(s.key)!;
      const els = topsElements(geom, k.piece);
      const faces = VIEW_FACES[k.view];
      const steps = topsSteps(geom, k.piece, k.view);
      expect(steps).toHaveLength(els.length * faces.length * 4 * 2);
      expect(desc.targets(s)).toHaveLength(steps.length);
      for (const st of steps) {
        const el = els.find((e) => e.id === st.element)!;
        expect(st.world).toEqual(el.faces[st.face].corners[st.corner]);
      }
      // each face once per round, left to right as seen from the front
      const round1 = steps.filter((x) => x.pass === 1 && x.corner === 0);
      expect(round1.map((x) => `${x.element}/${x.face}`)).toEqual(
        faces.flatMap((f) => els.map((e) => `${e.id}/${f}`)),
      );
      expect(els.map((e) => e.x0)).toEqual(
        [...els.map((e) => e.x0)].sort((a, b) => a - b),
      );
    }
  });
  it('each step says which face of which element, which corner and which round; no two steps read alike', () => {
    for (const s of desc.slots) {
      const labels = desc.targetLabels(s);
      expect(new Set(labels).size).toBe(labels.length);
      const k = parseSlotKey(s.key)!;
      topsSteps(geom, k.piece, k.view).forEach((st, i) => {
        expect(labels[i]).toContain(`Round ${st.pass} of 2`);
        expect(labels[i]).toContain(`corner ${st.corner + 1} of 4`);
        expect(labels[i]).toContain(elementName(geom, k.piece, st.element));
        expect(labels[i]).not.toMatch(/\bundefined\b/);
      });
    }
  });
  it('the example of a step outlines the face with the same camera that makes the image', () => {
    const e = exampleStep(geom, 'P1_overhead', 5);
    const cam = topsViewCamera(geom, 1, 'overhead', 960, 720);
    const st = topsSteps(geom, 1, 'overhead')[5];
    const el = topsElements(geom, 1).find((x) => x.id === st.element)!;
    expect(e!.quad).toEqual(faceCornersPx(cam, el.faces[st.face]));
    expect(e!.current).toEqual(e!.quad[st.corner]);
    // every corner of every face of every slot lies inside the example image
    for (const s of desc.slots) {
      const k = parseSlotKey(s.key)!;
      topsSteps(geom, k.piece, k.view).forEach((_, i) => {
        const x = exampleStep(geom, s.key, i)!;
        for (const p of x.quad) {
          expect(p.x).toBeGreaterThan(0);
          expect(p.x).toBeLessThan(960);
          expect(p.y).toBeGreaterThan(0);
          expect(p.y).toBeLessThan(720);
        }
      });
    }
  });
  it("the manifest's tops task names a real slot and a committed photo", () => {
    const t = manifest.tasks.filter((x) => x.plate === 'TOPS');
    expect(t.length).toBeGreaterThan(0);
    for (const x of t) {
      const slot = devPlate(x).slots.find((s) => s.key === x.slot);
      expect(slot).toBeTruthy();
      expect(manifest.photos[x.photo]).toBeTruthy();
      expect(x.rank).toBeLessThan(0);
    }
  });
});
