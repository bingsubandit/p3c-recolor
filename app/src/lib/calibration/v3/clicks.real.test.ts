// Scheme v2 check corners on real photos: APC_0010 to 0012, pieces A and B (T). The camera comes from the frozen
// set D clicks (scheme v1); both v2 checks (the back base corners) must snap, from several starting points, to one
// point. Skipped when the LFS photos or the click file are absent.
import { realLfsFile } from '../../../../tests/helpers/lfsFile';
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readDngFile } from '../raw/file';
import { fitCamera, project } from './camera';
import { checkTargets } from './clicks';
import { fitCorner } from './cornerFit';
import { clickTargets } from './layout';
import { cmykwPlan } from './synth';

const root = new URL('../../../../../', import.meta.url);
const clicksPath = new URL('data/measurements/plate_v3_A/clicks_D.json', root);
const photo = (n: string) => new URL(`data/photos/${n}.dng`, root);
const have = (n: string) => realLfsFile(photo(n));
const plan = cmykwPlan();

describe('scheme v2 checks snap on APC_0010 to 0012', () => {
  for (const n of ['APC_0010', 'APC_0011', 'APC_0012'])
    it.skipIf(!have(n) || !existsSync(clicksPath))(
      `${n}: pieces A and B`,
      async () => {
        const img = (
          await readDngFile(
            new Blob([new Uint8Array(readFileSync(photo(n)))]),
            2400,
          )
        ).image;
        const all = JSON.parse(readFileSync(clicksPath, 'utf8')) as {
          file: string;
          view: string;
          piece: number;
          clicks: number[][];
        }[];
        for (const piece of [0, 1]) {
          const e = all.find(
            (x) => x.file.includes(n) && x.view === 'T' && x.piece === piece,
          )!;
          const tg = clickTargets(plan, 'T', piece);
          const cam = fitCamera(
            e.clicks.map((c, i) => ({
              world: tg[i],
              px: { x: c[0], y: c[1] },
            })),
            { principal: { x: img.width / 2, y: img.height / 2 } },
          );
          for (const w of checkTargets(plan, 'T', piece, 'v2')) {
            const p = project(cam, w);
            const snaps = [
              [3, -2],
              [-3, 3],
              [2, 3],
              [-2, -3],
              [0, 0],
            ].map(([dx, dy]) => fitCorner(img, { x: p.x + dx, y: p.y + dy }));
            expect(snaps.every(Boolean)).toBe(true);
            const xs = snaps.map((q) => q!.point.x),
              ys = snaps.map((q) => q!.point.y);
            expect(
              Math.hypot(
                Math.max(...xs) - Math.min(...xs),
                Math.max(...ys) - Math.min(...ys),
              ),
            ).toBeLessThan(0.6);
          }
        }
      },
      120_000,
    );
});
