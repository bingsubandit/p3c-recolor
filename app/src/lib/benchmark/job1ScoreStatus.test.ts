// The status check before scoring, on the synthetic inputs of tests/helpers/job1ScoreSetup.ts.
import { describe, expect, it } from 'vitest';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { decodePng } from '../../../tests/helpers/platePhoto';
import {
  photos,
  plateDir,
  freezeDir,
  useJob1Fixture,
} from '../../../tests/helpers/job1ScoreSetup';
import { checkJob1Photos, statusText, runJob1Score } from './job1Score';

useJob1Fixture();

describe('the status check before scoring (Amendment 6)', () => {
  const folder = (files: [string, Uint8Array][]) => {
    const root = mkdtempSync(join(tmpdir(), 'job1score-status-'));
    cpSync(freezeDir, join(root, 'freeze'), { recursive: true });
    const d = join(root, 'photos');
    mkdirSync(d);
    for (const [n, b] of files) writeFileSync(join(d, n), b);
    return {
      freezeDir: join(root, 'freeze'),
      plateDir,
      photoDir: d,
      decode: decodePng,
      extensions: ['.png'],
      repoRoot: null,
      allowRehearsal: true,
    };
  };
  const all = (): [string, Uint8Array][] =>
    photos.map((p) => [p.name, p.bytes]);
  /** an image in which no card is found */
  const blank = () => {
    const png = new PNG({ width: 200, height: 200 });
    png.data.fill(200);
    return new Uint8Array(PNG.sync.write(png));
  };
  const scored = (dir: string) =>
    existsSync(join(dir, '..', 'score', 'job1_score.json'));

  it('says ready for 3 accepted photos per card, leaves grey photos out and writes nothing', () => {
    const o = folder([...all(), ['grey_A.png', blank()]]);
    const s = checkJob1Photos(o);
    expect(s.ready).toBe(true);
    expect(s.cards.A.photos.map((p) => p.name)).toEqual([
      'A_1.png',
      'A_2.png',
      'A_3.png',
    ]);
    expect(statusText(s).split('\n').pop()).toBe('ready');
    // Amendment 8: the five black strips of every photo, as % of its white, and no number about a patch
    for (const card of [s.cards.A, s.cards.B])
      for (const p of card.photos) {
        expect(p.blackStrips).toHaveLength(5);
        for (const v of p.blackStrips!) expect(v).toBeLessThan(40);
      }
    expect(statusText(s)).toMatch(/black strips, % of white: \d/);
    expect(scored(o.photoDir)).toBe(false);
  }, 600_000);

  it('more than 3 accepted photos of a card are all used (Amendment 9)', () => {
    const again = photos.find((p) => p.name === 'A_1.png')!.bytes;
    const png = PNG.sync.read(Buffer.from(again));
    png.data[0] ^= 1; // another file, the same picture
    const o = folder([
      ...all(),
      ['A_4.png', new Uint8Array(PNG.sync.write(png))],
    ]);
    const s = checkJob1Photos(o);
    expect(s.cards.A.accepted).toBe(4);
    expect(s.ready).toBe(true);
    expect(statusText(s)).not.toMatch(/move accepted/);
  }, 600_000);

  it('one refused photo: take again, and the scorer refuses to score the other two; the retake makes it ready', () => {
    const files = all().filter(([n]) => n !== 'A_2.png');
    const o = folder([...files, ['A_2.png', blank()]]);
    const s = checkJob1Photos(o);
    expect(s.ready).toBe(false);
    expect(s.cards.A.accepted).toBe(2);
    expect(statusText(s)).toMatch(/A_2\.png: refused \(.+\)/);
    expect(statusText(s).split('\n').pop()).toBe('take again');
    expect(() => runJob1Score(o)).toThrow(/not scored[\s\S]*take again/);
    expect(scored(o.photoDir)).toBe(false);
    writeFileSync(
      join(o.photoDir, 'A_4.png'),
      photos.find((p) => p.name === 'A_2.png')!.bytes,
    );
    expect(checkJob1Photos(o).ready).toBe(true);
  }, 600_000);

  it('stops on a duplicate, an unregistered grey name and any other unknown file', () => {
    const a1 = photos[0].bytes;
    expect(() => checkJob1Photos(folder([...all(), ['A_4.png', a1]]))).toThrow(
      /A_4\.png is the same photo as A_1\.png/,
    );
    for (const name of ['A_grey.png', 'A-1.png', 'notes.txt', 'IMG_1.png'])
      expect(() => runJob1Score(folder([...all(), [name, blank()]]))).toThrow(
        `unknown file ${name}`,
      );
  });

  it('names the cells that no photo reads, without a number from a reading', () => {
    const s = checkJob1Photos(
      folder(all().filter(([n]) => n.startsWith('A_'))),
    );
    expect(s.ready).toBe(false);
    expect(s.cards.B.unread).toHaveLength(16);
    expect(statusText(s)).toMatch(/no photo reads cell1, /);
  }, 600_000);
});
