import { createHash } from 'node:crypto';
import { it, expect } from 'vitest';
import * as neu from './topsReadout';
import geomJson from './topsGeometry.json';
import type { TopsGeometry } from './topsGeometry';
import { clickFace, render, rng } from './topsSynth';
import { topsViewCamera } from '../../../../tests/helpers/topsCamera';
const geom = geomJson as unknown as TopsGeometry;
it('full click files give the readings of the code before AMENDMENT4 (hash 009c8bb2), to the last bit', () => {
  const sha = createHash('sha256');
  const rnd = rng(5);
  let n = 0,
    narrow = 0,
    ok = 0;
  for (const piece of [1, 2])
    for (const view of ['overhead', 'frontal', 'perp45'] as const)
      for (const sigma of [0.5, 2, 5]) {
        const cam = topsViewCamera(geom, piece, view, 700, 525);
        const own = {
          ...geom,
          units: geom.units.filter((u) => u.piece === piece),
          pins: geom.pins.filter((p) => p.piece === piece),
        };
        const img = render(
          own,
          cam,
          700,
          525,
          neu.VIEW_FACES[view],
          {
            colour: (el, _f, u) =>
              el.includes('K')
                ? [0.02, 0.02, 0.02]
                : el.includes('W') && !el.includes('U')
                  ? [0.8, 0.8, 0.8]
                  : [0.3, u < 9 ? 0.2 : 0.4, 0.1],
          },
          1,
          rnd,
        );
        const clicks: Record<string, neu.FaceClicks> = {};
        for (const e of [...own.units, ...own.pins])
          for (const f of neu.VIEW_FACES[view])
            clicks[`${e.id}/${f}`] = clickFace(cam, e.faces[f], rnd, sigma);
        const cap = { id: 'c', view, image: img, clicks };
        sha.update(JSON.stringify(neu.readCapture(geom, cap)));
        const j = neu.readCapture(geom, cap);
        n += j.windows.length;
        ok += j.windows.filter((w) => w.ok).length;
        narrow += j.windows.filter((w) =>
          w.reasons[0]?.startsWith('narrow'),
        ).length;
      }
  // passing, failing and narrow windows are all in the sample
  expect([n, ok, narrow]).toEqual([468, 118, 36]);
  expect(sha.digest('hex')).toBe(
    '0afc9cb2b195af2fddc39ce30a6691195d463647d82bcf11f06f1ee537ab0ece',
  );
});
