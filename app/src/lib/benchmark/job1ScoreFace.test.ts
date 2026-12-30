// The card sheet and the card's other face, on the synthetic inputs of tests/helpers/job1ScoreSetup.ts.
import { describe, expect, it } from 'vitest';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { decodePng } from '../../../tests/helpers/platePhoto';
import {
  input,
  photos,
  plateDir,
  freezeDir,
  useJob1Fixture,
} from '../../../tests/helpers/job1ScoreSetup';
import { parseCardSheet, runJob1Score, scoreJob1 } from './job1Score';

useJob1Fixture();

describe("the card sheet (the phone's own photo names)", () => {
  it('maps file names to A or B in the S7 sheet format and refuses malformed lines', () => {
    const m = parseCardSheet(
      'file,card\nIMG_0012.dng,A\n# a comment\n\nIMG_0013.DNG, b\n',
    );
    expect([...m]).toEqual([
      ['IMG_0012.dng', 'A'],
      ['IMG_0013.DNG', 'B'],
    ]);
    expect(() => parseCardSheet('IMG_1.dng,C')).toThrow(/line 1/);
    expect(() => parseCardSheet('IMG_1.dng,A\nIMG_1.dng,B')).toThrow(
      /listed twice/,
    );
  });
  it('runJob1Score reads phone names through sheet.csv, and names a listed file that is missing', () => {
    const root = mkdtempSync(join(tmpdir(), 'job1score-sheet-'));
    cpSync(freezeDir, join(root, 'freeze'), { recursive: true });
    const d = join(root, 'photos');
    mkdirSync(d);
    const rows = ['file,card'];
    photos.forEach((p, i) => {
      const phone = `IMG_${String(i + 1).padStart(4, '0')}.png`;
      writeFileSync(join(d, phone), p.bytes);
      rows.push(`${phone},${p.card}`);
    });
    writeFileSync(join(d, 'sheet.csv'), rows.join('\n'));
    const base = {
      freezeDir: join(root, 'freeze'),
      plateDir,
      photoDir: d,
      decode: decodePng,
      extensions: ['.png'],
      repoRoot: null,
      allowRehearsal: true,
    };
    writeFileSync(join(d, 'sheet.csv'), `${rows.join('\n')}\nIMG_9999.png,A`);
    expect(() => runJob1Score(base)).toThrow(/not in the folder: IMG_9999/);
    writeFileSync(join(d, 'sheet.csv'), rows.join('\n'));
    const r = runJob1Score(base);
    const res = JSON.parse(readFileSync(r.resultFile, 'utf8'));
    expect(res.cards.A.photos.map((x: { name: string }) => x.name)).toEqual(
      photos
        .map((p, i) => ({ p, n: `IMG_${String(i + 1).padStart(4, '0')}.png` }))
        .filter((x) => x.p.card === 'A')
        .map((x) => x.n),
    );
  }, 600_000);
});

describe('the card other face (Amendment 4)', () => {
  /** the photo with the pixels of every row in reverse order: what the back of an 8-column card looks like */
  const mirror = (bytes: Uint8Array) => {
    const png = PNG.sync.read(Buffer.from(bytes));
    const out = new PNG({ width: png.width, height: png.height });
    for (let y = 0; y < png.height; y++)
      for (let x = 0; x < png.width; x++)
        png.data.copy(
          out.data,
          (y * png.width + x) * 4,
          (y * png.width + png.width - 1 - x) * 4,
          (y * png.width + png.width - x) * 4,
        );
    return new Uint8Array(PNG.sync.write(out));
  };
  /** the freeze with an estimate that expects the same colour everywhere: the side check cannot tell */
  const flatEstimate = () => {
    const freeze = input().freeze;
    const file = freeze.manifest.references.find((r) => r.arm === 'estimate')!
      .file;
    const p = freeze.predictions.get(file)!;
    freeze.predictions.set(file, { ...p, lin: p.lin.map(() => p.lin[0]) });
    return freeze;
  };

  it('refuses a photo of the back', () => {
    const back = {
      ...photos[0],
      name: 'A_back.dng',
      bytes: mirror(photos[0].bytes),
    };
    const s = scoreJob1(input({ photos: [...photos, back] }));
    const read = s.cards.A.photos.find((p) => p.name === 'A_back.dng')!;
    expect(read.status).toBe('refused');
    expect(read.reasons[0]).toMatch(/back of the card/);
  }, 600_000);

  it('cannot tell: the photo is invalid, so a card with no other is taken again', () => {
    expect(() => scoreJob1(input({ freeze: flatEstimate() }))).toThrow(
      /reshoot|no accepted|no photo/i,
    );
  }, 600_000);
});
