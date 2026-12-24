import { describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PNG } from 'pngjs';
import { planCard } from '../calibration/card';
import type { ImageLike } from '../calibration/measure';
import type { RGB } from '../color';
import { renderCardPhoto } from '../../../tests/helpers/cardPhoto';
import { loadRegistry } from './registry';
import type { Decoder } from './intake';
import {
  LEAK_THRESHOLD,
  RELEASE_TARGET,
  VARIATION_SHARE,
  PHOTOS_PER_CONDITION,
  cellTypeOf,
  checkCoverage,
  conditionChanges,
  decideCondition,
  outcomeOf,
  parseName,
  parseSheet,
  type CaptureCells,
  type Condition,
  type FileLabel,
} from './photoSession';
import {
  hasGps,
  originalPrefixes,
  runPhotoSession,
} from './photoSessionFolder';

const ROOT = resolve(__dirname, '../../../..');
const registryText = readFileSync(
  resolve(ROOT, 'data/benchmark/production/pieces.json'),
  'utf8',
);
const card = loadRegistry(registryText).pieces.find(
  (p) => p.pieceId === 'card-2026-12-13',
)!;
const regions = card.regions!;

describe('names and the sheet', () => {
  it('parses the protocol names and rejects the rest', () => {
    expect(parseName('s2_back_1.dng')).toMatchObject({
      session: 2,
      condition: 'back',
      shot: 1,
    });
    expect(parseName('/x/y/S4_TOP_2.DNG')).toMatchObject({
      session: 4,
      condition: 'top',
      shot: 2,
    });
    expect(parseName('IMG_0012.dng')).toBeNull();
    expect(parseName('s0_normal_1.dng')).toBeNull();
  });

  it('parses the sheet, numbering shots per session and condition, and refuses a bad line', () => {
    const l = parseSheet(
      'file,session,condition\nIMG_1.dng,1,normal\nIMG_2.dng,1,normal\n# c\nIMG_3.dng,1,top\n',
    );
    expect(l.map((x) => [x.file, x.shot])).toEqual([
      ['IMG_1.dng', 1],
      ['IMG_2.dng', 2],
      ['IMG_3.dng', 1],
    ]);
    expect(() => parseSheet('a.dng,1,sideways')).toThrow(/line 1/);
  });

  it('checks the coverage: the full protocol is clean, a short session is named', () => {
    const full: FileLabel[] = [];
    for (let s = 1; s <= 4; s++)
      for (const c of ['normal', 'back', 'top'] as Condition[])
        for (let i = 1; i <= PHOTOS_PER_CONDITION[c]; i++)
          full.push({
            file: `s${s}_${c}_${i}.dng`,
            session: s,
            condition: c,
            shot: i,
          });
    expect(checkCoverage(full).problems).toEqual([]);
    expect(checkCoverage(full).usableSessions).toEqual([1, 2, 3, 4]);
    const short = full.filter(
      (l) => !(l.session === 3 && l.condition === 'back'),
    );
    expect(checkCoverage(short).problems.join()).toMatch(/session 3 back: 0/);
    expect(checkCoverage(short.slice(0, 8)).problems.join()).toMatch(
      /sessions found/,
    );
  });
});

describe('cell types of the Dec 13 card', () => {
  it('3 pure, 5 CMY mixes, 2 with white, 6 with black', () => {
    const t = regions.filter((r) => r.kind === 'cell').map(cellTypeOf);
    const n = (x: string) => t.filter((v) => v === x).length;
    expect([n('pure'), n('mix'), n('white'), n('black')]).toEqual([3, 5, 2, 6]);
  });
});

// ---- the rule on constructed readings ------------------------------------------------------------------------------

const cellIds = regions.filter((r) => r.kind === 'cell').map((r) => r.regionId);
const typeOf = (id: string) =>
  cellTypeOf(regions.find((r) => r.regionId === id)!);
/** deterministic noise in [-1, 1] */
const rng =
  (seed: number) =>
  () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed / 2 ** 32) * 2 - 1;
  };

/**
 * Four sessions. The normal rel of a cell differs per session by a shared lighting factor; an occluded capture of a
 * cell is the same session's reading times `factor(type)` (+ small noise). `se` is the pixel error.
 */
function build(
  factor: (type: string) => number,
  opts: { noise?: number; conditions?: ('back' | 'top')[] } = {},
): CaptureCells[] {
  const noise = opts.noise ?? 0.002;
  const r = rng(7);
  const out: CaptureCells[] = [];
  for (let s = 1; s <= 4; s++) {
    const light = 1 + 0.03 * (s - 2.5);
    const base = new Map<string, RGB>();
    cellIds.forEach((id, i) =>
      base.set(
        id,
        [
          0.2 + 0.03 * (i % 7),
          0.25 + 0.02 * (i % 5),
          0.15 + 0.04 * (i % 4),
        ].map((v) => v * light) as RGB,
      ),
    );
    const mk = (condition: Condition, f: (id: string) => number) => {
      const cells = new Map<string, { rel: RGB; se: RGB }>();
      for (const id of cellIds)
        cells.set(id, {
          rel: base.get(id)!.map((v) => v * f(id) + noise * r()) as RGB,
          se: [0.001, 0.001, 0.001],
        });
      out.push({ session: s, condition, cells, photos: [] });
    };
    mk('normal', () => 1);
    for (const c of opts.conditions ?? ['back', 'top'])
      mk(c, (id) => factor(typeOf(id)));
  }
  return out;
}
const decide = (caps: CaptureCells[], c: 'back' | 'top') =>
  decideCondition(conditionChanges(caps, c, regions));

describe('the leak threshold rule (linear budget, amendment Dec 17)', () => {
  it('a strong leak in the translucent cells (the predicted pattern) matters, signs fall, order as predicted', () => {
    const caps = build(
      (t) => ({ pure: 0.7, mix: 0.85, white: 0.97, black: 1 })[t]!,
    );
    const d = decide(caps, 'back');
    expect(d.verdict).toBe('leak matters');
    expect(d.medianDE00).toBeGreaterThanOrEqual(LEAK_THRESHOLD);
    expect(d.orderAsPredicted).toBe(true);
    const pure = d.types.find((t) => t.type === 'pure')!;
    expect(pure.nSignificantNegative).toBe(3);
    expect(pure.nSignificantPositive).toBe(0);
    expect(d.types.find((t) => t.type === 'black')!.medianDE00).toBeLessThan(
      0.5,
    );
    expect(outcomeOf([d, decide(caps, 'top')])).toBe('back skin and top cap');
  });

  it('no change at all (null control): below the threshold, outcome neither', () => {
    const caps = build(() => 1);
    const ds = (['back', 'top'] as const).map((c) => decide(caps, c));
    expect(ds.map((d) => d.verdict)).toEqual([
      'below threshold',
      'below threshold',
    ]);
    expect(outcomeOf(ds)).toBe('neither');
  });

  it('the outcome follows each occluder separately', () => {
    const caps = [
      ...build((t) => (t === 'black' ? 1 : 0.7), { conditions: ['back'] }),
      ...build(() => 1, { conditions: ['top'] }).filter(
        (c) => c.condition === 'top',
      ),
    ];
    const ds = (['back', 'top'] as const).map((c) => decide(caps, c));
    expect(ds[0].verdict).toBe('leak matters');
    expect(ds[1].verdict).toBe('below threshold');
    expect(outcomeOf(ds)).toBe('back skin');
    expect(outcomeOf([ds[1], ds[0]])).toBe('back skin');
  });

  it('a large rise contradicts the physics: inconclusive, outcome undecided', () => {
    const caps = build((t) => (t === 'pure' || t === 'mix' ? 1.4 : 1));
    const d = decide(caps, 'back');
    expect(d.verdict).toBe('inconclusive: sign contradicts the physics');
    expect(outcomeOf([d, decide(caps, 'top')])).toBe('undecided');
  });

  it('a large change that varies between sessions beyond its error is not "significant": inconclusive', () => {
    // the sessions disagree on the size and sign of the change cell by cell: noise, not a leak
    const caps = build(() => 1, { noise: 0.2 });
    const d = decide(caps, 'back');
    expect(d.medianDE00).toBeGreaterThan(LEAK_THRESHOLD);
    expect(d.verdict).not.toBe('leak matters');
  });

  it('the threshold is T (sqrt(10)/3 - 1), the declared 0.27', () => {
    expect(
      Math.abs(LEAK_THRESHOLD - RELEASE_TARGET * (Math.sqrt(10) / 3 - 1)),
    ).toBeLessThan(1e-12);
    expect(LEAK_THRESHOLD.toFixed(2)).toBe('0.27');
  });

  it('a constant leak between 0.27 and 1.67 dE00 matters (below threshold before the amendment)', () => {
    const caps = build(
      (t) => ({ pure: 0.985, mix: 0.985, white: 1, black: 1 })[t]!,
      { noise: 0.0003 },
    );
    const d = decide(caps, 'back');
    expect(d.medianDE00).toBeGreaterThan(LEAK_THRESHOLD);
    expect(d.medianDE00).toBeLessThan(5 / 3);
    expect(d.verdict).toBe('leak matters');
  });

  it('session-varying leak gives a positive variationMedian that the verdict does not read', () => {
    const caps = build(
      (t) => ({ pure: 0.7, mix: 0.85, white: 0.97, black: 1 })[t]!,
    );
    const varied = caps.map((c) => {
      if (c.condition !== 'back') return c;
      const cells = new Map(
        [...c.cells].map(([id, v]) => [
          id,
          {
            ...v,
            rel: v.rel.map((x) => x * (1 - 0.04 * (c.session - 2.5))) as RGB,
          },
        ]),
      );
      return { ...c, cells };
    });
    const d = decide(varied, 'back');
    expect(d.variationMedian).toBeGreaterThan(0);
    expect(d.variationShare).toBe(VARIATION_SHARE);
    // the verdict is a function of size, sign and significance only: blank the reported fields and recompute
    const res = conditionChanges(varied, 'back', regions);
    const blanked = {
      ...res,
      cells: res.cells.map((c) => ({ ...c, pairwiseDE00: NaN })),
    };
    const d2 = decideCondition(blanked);
    expect(d2.verdict).toBe(d.verdict);
    expect(d2.medianDE00).toBe(d.medianDE00);
  });

  it('pairwiseDE00 is NaN with one session', () => {
    const caps = build(() => 0.7).filter((c) => c.session === 1);
    const res = conditionChanges(caps, 'back', regions);
    expect(res.cells.length).toBeGreaterThan(0);
    expect(res.cells.every((c) => Number.isNaN(c.pairwiseDE00))).toBe(true);
  });

  it('a cell missing in the occluded capture is left out, not zero-filled', () => {
    const caps = build(() => 0.7);
    for (const c of caps)
      if (c.condition === 'back' && c.session === 2) c.cells.delete('cell1');
    const res = conditionChanges(caps, 'back', regions);
    expect(res.cells.find((c) => c.regionId === 'cell1')!.n).toBe(3);
    expect(res.cells).toHaveLength(16);
  });
});

describe('original hashes', () => {
  it('keeps the first 8 and last 4 hex digits per file name', () => {
    const h = `${'ab12cd34'}${'0'.repeat(52)}${'9f8e'}`;
    expect(
      originalPrefixes(`${h}  dir/IMG_1.dng\nnot a line\n`).get('IMG_1.dng'),
    ).toBe('ab12cd34…9f8e');
  });
});

describe('GPS detection', () => {
  it('finds the GPSInfo tag in IFD0 of a little-endian TIFF and not in a plain one', () => {
    const mk = (tag: number) => {
      const b = new Uint8Array(32);
      const dv = new DataView(b.buffer);
      b[0] = 0x49;
      b[1] = 0x49;
      dv.setUint16(2, 42, true);
      dv.setUint32(4, 8, true);
      dv.setUint16(8, 1, true);
      dv.setUint16(10, tag, true);
      return b;
    };
    expect(hasGps(mk(0x8825))).toBe(true);
    expect(hasGps(mk(0x0100))).toBe(false);
    expect(hasGps(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]))).toBeNull();
  });
});

// ---- the whole route on synthetic photos (no DNG) ------------------------------------------------------------------

describe('folder intake end to end on synthetic card photos', () => {
  const decodePng: Decoder = (bytes) => {
    const p = PNG.sync.read(Buffer.from(bytes));
    const image: ImageLike = { width: p.width, height: p.height, data: p.data };
    return { image, warnings: [] };
  };
  const plan = planCard();
  it('reads normal, back-occluded and top-occluded captures, measures every cell, applies the rule, writes hashes', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ps-photos-'));
    const out = mkdtempSync(join(tmpdir(), 'ps-out-'));
    // translucent cells lose 25 % of their light behind a black occluder in session 1 and 2 (back) and nothing on top
    const leak = (slots: number[]) => (slots.some((s) => s > 3) ? 1 : 0.75);
    const sheet = ['file,session,condition'];
    let k = 0;
    for (const s of [1, 2])
      for (const [c, occ] of [
        ['normal', undefined],
        ['back', 'behind'],
        ['top', 'top'],
      ] as const) {
        const { png } = renderCardPhoto(plan, {
          gradientX: 0.1 + 0.05 * s + 0.01 * k++,
          occluder: occ,
          cellScale: c === 'back' ? leak : undefined,
        });
        const name = `IMG_${100 + k}.png`;
        writeFileSync(join(dir, name), png);
        sheet.push(`${name},${s},${c}`);
      }
    writeFileSync(join(dir, 'sheet.csv'), sheet.join('\n'));
    const r = runPhotoSession({
      dir,
      out,
      decode: decodePng,
      extensions: ['.png'],
      registryText,
    });
    // two sessions and one photo per condition: the protocol's counts are reported, nothing is repaired
    expect(r.problems.join('\n')).toMatch(/2 sessions found/);
    expect(r.problems.join('\n')).not.toMatch(/refused|readable/);
    const rel = JSON.parse(readFileSync(r.relFile, 'utf8'));
    expect(rel.schema).toBe('photo-session-rel-v1');
    expect(rel.captures).toHaveLength(6);
    for (const cap of rel.captures) {
      expect(cap.cells).toHaveLength(16);
      for (const p of cap.photos) expect(p.sha256).toMatch(/^[0-9a-f]{64}$/);
    }
    expect(rel.captureSets.map((c: { id: string }) => c.id)).toEqual([
      'session1',
      'session2',
    ]);
    const dec = JSON.parse(readFileSync(join(out, 'decision.json'), 'utf8'));
    const back = dec.decisions.find(
      (d: { condition: string }) => d.condition === 'back',
    );
    const top = dec.decisions.find(
      (d: { condition: string }) => d.condition === 'top',
    );
    expect(back.medianDE00).toBeGreaterThan(LEAK_THRESHOLD);
    expect(
      back.types.find((t: { type: string }) => t.type === 'black').medianDE00,
    ).toBeLessThan(0.5);
    // the top capture changed nothing but its framing: far below the back one
    expect(top.medianDE00).toBeLessThan(back.medianDE00);
    expect(readFileSync(r.decisionFile, 'utf8')).toMatch(/Outcome:/);
  }, 600_000); // takes about 60 s alone, over 120 s on the shared box at load 20+ (pre-push hook timeouts, Dec 21)

  it('a dark band above the card no longer turns it: that capture is read upright', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ps-flip-'));
    const out = mkdtempSync(join(tmpdir(), 'ps-flipout-'));
    writeFileSync(
      join(dir, 's1_normal_1.png'),
      renderCardPhoto(plan, { gradientX: 0.2 }).png,
    );
    writeFileSync(
      join(dir, 's1_back_1.png'),
      renderCardPhoto(plan, { gradientX: 0.2, occluder: 'above' }).png,
    );
    const r = runPhotoSession({
      dir,
      out,
      decode: decodePng,
      extensions: ['.png'],
      registryText,
    });
    expect(r.problems.join('\n')).not.toMatch(/upside down|refused|readable/);
    const rel = JSON.parse(readFileSync(r.relFile, 'utf8'));
    const back = rel.captures.find(
      (c: { condition: string }) => c.condition === 'back',
    );
    expect(back.cells).toHaveLength(16);
  }, 120_000);

  it('an occluded photo in which the card stands on its head is refused with its reason, never read', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ps-head-'));
    const out = mkdtempSync(join(tmpdir(), 'ps-headout-'));
    writeFileSync(
      join(dir, 's1_normal_1.png'),
      renderCardPhoto(plan, { gradientX: 0.2 }).png,
    );
    const p = PNG.sync.read(renderCardPhoto(plan, { gradientX: 0.2 }).png);
    const turned = new PNG({ width: p.width, height: p.height });
    for (let i = 0; i < p.width * p.height; i++)
      p.data.copy(
        turned.data,
        4 * (p.width * p.height - 1 - i),
        4 * i,
        4 * i + 4,
      );
    writeFileSync(join(dir, 's1_back_1.png'), PNG.sync.write(turned));
    const r = runPhotoSession({
      dir,
      out,
      decode: decodePng,
      extensions: ['.png'],
      registryText,
    });
    expect(r.problems.join('\n')).toMatch(
      /s1_back_1\.png: the card was found upside down/,
    );
    const rel = JSON.parse(readFileSync(r.relFile, 'utf8'));
    const back = rel.captures.find(
      (c: { condition: string }) => c.condition === 'back',
    );
    expect(back.cells).toHaveLength(0);
    expect(back.photos[0].status).toBe('refused (card upside down)');
    expect(r.outcome).toBe('undecided');
  }, 120_000);

  it('refuses unnamed files without a sheet', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ps-bad-'));
    writeFileSync(join(dir, 'IMG_1.png'), Buffer.from('x'));
    expect(() =>
      runPhotoSession({
        dir,
        out: join(dir, 'o'),
        extensions: ['.png'],
        registryText,
      }),
    ).toThrow(/not named/);
  });
});
