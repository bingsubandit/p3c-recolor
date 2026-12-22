import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decode } from 'jpeg-js';
import { describe, expect, it } from 'vitest';
import { MAX_PX } from '../../src/lib/calibration/photoLoad';
import { readDngFile } from '../../src/lib/calibration/raw/file';
import { blackVDescriptor } from '../../src/lib/calibration/v3/clicks';
import {
  DEV_DECODE_MAX_PX,
  devPlate,
  preloadPoints,
  SCHEMATICS,
  type DevManifest,
  type ReviewClicks,
} from '../../src/lib/devTasks';
import { renderDevJpeg } from '../../scripts/render_dev_photos';

const here = dirname(fileURLToPath(import.meta.url));
const DEV = join(here, '..', '..', '..', 'data', 'dev-marking');
const manifest = JSON.parse(
  readFileSync(join(DEV, 'tasks.json'), 'utf8'),
) as DevManifest;
const fixture = readFileSync(
  join(here, '..', 'fixtures', 'dng', 'iphone12pro-crop.dng'),
);

describe('dev task photos: pipeline equivalence', () => {
  it('decodes at the size the marker and the black_v scripts use', () => {
    expect(manifest.decode.maxPx).toBe(DEV_DECODE_MAX_PX);
    expect(DEV_DECODE_MAX_PX).toBe(MAX_PX);
  });
  it('the rendered JPEG has exactly the decoder output grid for the fixture', async () => {
    const dec = await readDngFile(
      new Blob([new Uint8Array(fixture)]),
      DEV_DECODE_MAX_PX,
    );
    const r = await renderDevJpeg(fixture);
    expect([r.width, r.height]).toEqual([dec.image.width, dec.image.height]);
    const back = decode(r.jpeg, { useTArray: true });
    expect([back.width, back.height]).toEqual([
      dec.image.width,
      dec.image.height,
    ]);
    // no metadata: a baseline JPEG from jpeg-js has no APP1 (EXIF / GPS) segment
    const hasApp1 = r.jpeg.some(
      (b, i) => b === 0xff && r.jpeg[i + 1] === 0xe1 && i < 64,
    );
    expect(hasApp1).toBe(false);
  });
  it('every committed photo has the grid the manifest says and stays small', () => {
    for (const [name, p] of Object.entries(manifest.photos)) {
      const path = join(DEV, p.file);
      if (!existsSync(path)) {
        // only a staged photo may be absent
        const t = manifest.tasks.filter((x) => x.photo === name);
        expect(t.length > 0 && t.every((x) => x.staged)).toBe(true);
        continue;
      }
      const bytes = readFileSync(path);
      const d = decode(bytes, { useTArray: true });
      expect([d.width, d.height]).toEqual([p.width, p.height]);
      expect(bytes.length).toBe(p.bytes);
      expect(bytes.length).toBeLessThan(1_500_000);
      expect(Math.max(p.width, p.height)).toBeLessThanOrEqual(
        manifest.decode.maxPx,
      );
    }
  });
});

describe('dev tasks manifest', () => {
  it('the photos are binary, not LFS and not line-ending converted (.gitattributes)', () => {
    const ga = readFileSync(
      join(here, '..', '..', '..', '.gitattributes'),
      'utf8',
    );
    expect(ga).toContain('data/dev-marking/** -filter -diff -merge -text');
  });
  it('every task names a real slot, photo and clicks file', () => {
    for (const t of manifest.tasks) {
      const plate = devPlate(t);
      const slot = plate.slots.find((s) => s.key === t.slot);
      expect(slot, t.id).toBeTruthy();
      expect(slot!.view).toBe(t.view);
      expect(slot!.piece).toBe(t.piece);
      expect(manifest.photos[t.photo], t.id).toBeTruthy();
      if (t.clicks) expect(existsSync(join(DEV, t.clicks))).toBe(true);
      if (t.mode === 'review') expect(t.clicks).toBeTruthy();
    }
  });
  it('list order: T1 primary, other T1, 7 set N priority tasks (labelled), the rest optional, earlier tasks last', () => {
    const rank = (t: { rank?: number }) => t.rank ?? 0;
    // the tops task (stage 3B, rank -1) is listed before all of these and has its own tests (devTops.test.ts)
    const sorted = manifest.tasks
      .filter((t) => t.plate !== 'TOPS')
      .sort((a, b) => rank(a) - rank(b));
    expect(sorted[0].id).toBe('t1-APC_0048-dng');
    expect(sorted.slice(1, 6).every((t) => t.id.startsWith('t1-'))).toBe(true);
    const pr = sorted.filter(
      (t) => t.id.startsWith('setn-') && t.label === 'priority',
    );
    expect(pr.map((t) => t.id).sort()).toEqual([
      'setn-A_F-0032',
      'setn-A_F-0033',
      'setn-B_F-0024',
      'setn-B_F-0030',
      'setn-B_T-0023',
      'setn-C_T-0028',
      'setn-C_T-0029',
    ]);
    expect(sorted.slice(6, 13).map((t) => t.label)).toEqual(
      Array(7).fill('priority'),
    );
    expect(sorted.slice(13, 20).every((t) => t.label === 'optional')).toBe(
      true,
    );
    expect(
      sorted
        .slice(20)
        .every((t) => t.label?.startsWith('optional, not needed')),
    ).toBe(true);
  });
  it("the set N tasks are plate A' tasks, one per photo, under one heading", () => {
    const n = manifest.tasks.filter((t) => t.id.startsWith('setn-'));
    expect(n.length).toBe(14);
    expect(new Set(n.map((t) => t.group)).size).toBe(1);
    expect(n[0].group).toBe("Set N (robustness set, plate A')");
    expect(new Set(n.map((t) => t.photo)).size).toBe(n.length);
    for (const t of n) {
      expect(t.plate).toBe('A');
      expect(t.mode).toBe('place');
      if (t.view === 'F')
        expect(t.notes?.map((x) => x.text).join(' ')).toMatch(/BACK edge/);
    }
    // the 6 corners and 2 checks of the slot are the registered ones
    const t = n.find((x) => x.slot === 'A_F')!;
    const plate = devPlate(t);
    const slot = plate.slots.find((s) => s.key === t.slot)!;
    expect(plate.targets(slot)).toHaveLength(6);
    expect(plate.checks(slot)).toHaveLength(2);
  });
  it('every task has a goal, a schematic and consistent steps', () => {
    for (const t of manifest.tasks) {
      expect(t.goal, t.id).toBeTruthy();
      expect(SCHEMATICS[t.schematic], t.id).toBeTruthy();
      const plate = devPlate(t);
      const slot = plate.slots.find((s) => s.key === t.slot)!;
      const nFit = plate.targets(slot)?.length ?? 0;
      if (t.corners) expect(t.corners, t.id).toHaveLength(nFit);
      if (t.checks)
        expect(t.checks, t.id).toHaveLength(plate.checks(slot).length);
      for (const x of t.notes ?? [])
        for (const i of x.at ?? [0])
          expect(i, t.id).toBeLessThan(nFit + plate.checks(slot).length);
    }
    expect(
      manifest.tasks.filter((t) => !t.staged && t.plate !== 'TOPS'),
    ).toHaveLength(28);
    expect(
      manifest.tasks.filter((t) => !t.staged && t.plate === 'TOPS'),
    ).toHaveLength(1);
  });
  it('review clicks preload every F corner and the shared T corners', () => {
    const plate = blackVDescriptor();
    for (const t of manifest.tasks.filter((x) => x.mode === 'review')) {
      const slot = plate.slots.find((s) => s.key === t.slot)!;
      const rc = JSON.parse(
        readFileSync(join(DEV, t.clicks!), 'utf8'),
      ) as ReviewClicks;
      const pts = preloadPoints(plate, slot, rc);
      const filled = pts.filter(Boolean).length;
      if (t.view === 'F') {
        expect(filled).toBe(8);
        expect(pts[0]!.pt).toEqual({ x: rc.clicks[0][0], y: rc.clicks[0][1] });
      } else expect(filled).toBeGreaterThanOrEqual(2);
    }
  });
});
