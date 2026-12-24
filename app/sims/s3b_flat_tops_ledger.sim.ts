// Ledger rows of the nine photos of the flat top print (data/measurements), after its one scoring (scores.json). It
// reads the same windows with the same code, appends one row per photo and tile plus one combined row per tile, writes
// every window of every photo (white strips and black lines too) to flat_tops/windows.json, and checks that the
// combined values are the ones that were scored. It scores nothing.
//   cd app && PHOTO_DIR=<photos, click files, manifest.json> npx vitest run -c sims/vitest.sims.config.ts sims/s3b_flat_tops_ledger.sim.ts
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';
import { deltaE00, linToLab } from '../src/lib/color';
import { BUILTIN_SET } from '../src/lib/filaments';
import { checkFlatOrientation } from '../src/lib/calibration/tops/flatOrientation';
import {
  ARMS,
  FLAT_LAYOUT as L,
  blackId,
  combineFlat,
  normaliseFlat,
  readFlatWindows,
  whiteId,
  type ArmName,
  type FlatReading,
} from '../src/lib/calibration/tops/flatReadout';
import {
  loadFlatPhoto,
  type FlatManifest,
  type FlatPredictionFile,
} from '../src/lib/calibration/tops/flatScore';

const ROOT = resolve(__dirname, '../..');
const DIR = join(ROOT, 'project/test-prints/s3b-flat-tops');
const LEDGER = join(ROOT, 'data/measurements/measurements.json');
const PRINT = 'P3C flat tops print (stage 3B)';
const SOURCE = [
  'data/measurements/flat_tops/windows.json',
  'project/test-prints/s3b-flat-tops/scores.json',
];
const json = <T>(f: string) => JSON.parse(readFileSync(f, 'utf8')) as T;
const recipe = (p: [number, number][]) =>
  p
    .map(
      ([s, r]) =>
        `${BUILTIN_SET.filaments[s - 1].name} ${Math.round(100 * r)}%`,
    )
    .join(' · ');

it.skipIf(!process.env.PHOTO_DIR)(
  'ledger of the flat top photos',
  () => {
    const dir = resolve(process.env.PHOTO_DIR!);
    const preds = json<FlatPredictionFile>(join(DIR, 'predictions.json'));
    const scores = json<{
      photos: { id: string; photoSha256: string }[];
      tiles: Record<ArmName, Record<string, { used: number }>>;
      scores: {
        arms: Record<
          ArmName,
          { tiles: Record<string, { ad: number; tenDeg: number }> }
        >;
      };
    }>(join(DIR, 'scores.json'));
    const manifest = json<FlatManifest>(join(dir, 'manifest.json'));
    const photos = manifest.captures.map((c) => loadFlatPhoto(dir, c, true));
    expect(photos.map((p) => p.photoSha256)).toEqual(
      scores.photos.map((p) => p.photoSha256),
    );
    const reads = photos.map((p) => ({
      ...readFlatWindows({ id: p.id, image: p.image, clicks: p.clicks! }),
      orientation: checkFlatOrientation(p.image, p.clicks!),
    }));
    const arm = {} as Record<ArmName, FlatReading[]>;
    for (const a of ARMS)
      arm[a] = reads.map((r) => normaliseFlat(r, preds.arms[a].bases));

    const rows: object[] = [];
    reads.forEach((read, i) => {
      for (const t of L.tiles) {
        const w = (id: string) => read.windows.find((x) => x.id === id)!;
        const own = (a: ArmName) =>
          arm[a][i].windows.find((x) => x.id === t.id)!;
        const ok = own('card').ok && own('estimate').ok;
        rows.push({
          print: PRINT,
          date: '2026-12-24',
          photo: photos[i].id,
          photoSha256: photos[i].photoSha256,
          normalisation: 'own black line and white strip, per arm bases',
          swatch: t.id,
          role: t.half,
          recipe: recipe(t.recipe),
          measured: ok
            ? {
                rawLin: w(t.id).raw,
                rawSe: w(t.id).se,
                blackLineRawLin: w(blackId(t)).raw,
                whiteStripRawLin: w(whiteId(t)).raw,
                rel: own('card').rel,
                lin: {
                  estimate: own('estimate').lin,
                  card: own('card').lin,
                },
              }
            : `unreadable (${[...new Set([...own('estimate').reasons, ...own('card').reasons])].join('; ')})`,
          predicted: null,
          dE: null,
          source: SOURCE,
        });
      }
    });
    const combined = {} as Record<ArmName, ReturnType<typeof combineFlat>>;
    for (const a of ARMS) combined[a] = combineFlat(arm[a]);
    for (const t of L.tiles) {
      const dE = {} as Record<ArmName, { ad: number; tenDeg: number }>;
      for (const a of ARMS) {
        const m = combined[a][t.id];
        expect(m.used.length).toBe(scores.tiles[a][t.id].used);
        const p = preds.arms[a].tiles.find((x) => x.id === t.id)!;
        dE[a] = scores.scores.arms[a].tiles[t.id];
        // the ledger's values are the scored ones
        expect(deltaE00(linToLab(p.top_ad), m.lab!)).toBeCloseTo(dE[a].ad, 9);
        expect(deltaE00(linToLab(p.top_app), m.lab!)).toBeCloseTo(
          dE[a].tenDeg,
          9,
        );
      }
      rows.push({
        print: PRINT,
        date: '2026-12-24',
        photo: 'combined: mean of the passing captures',
        normalisation: 'own black line and white strip, per arm bases',
        swatch: t.id,
        role: t.half,
        recipe: recipe(t.recipe),
        measured: Object.fromEntries(
          ARMS.map((a) => [
            a,
            {
              lin: combined[a][t.id].lin,
              lab: combined[a][t.id].lab,
              used: combined[a][t.id].used,
              setAside: combined[a][t.id].setAside,
            },
          ]),
        ),
        predicted: 'project/test-prints/s3b-flat-tops/predictions.json',
        dE,
        source: SOURCE,
      });
    }

    mkdirSync(join(ROOT, 'data/measurements/flat_tops'), { recursive: true });
    writeFileSync(
      join(ROOT, 'data/measurements/flat_tops/windows.json'),
      `${JSON.stringify(
        {
          print: PRINT,
          photos: reads.map((r, i) => ({
            photo: photos[i].id,
            photoSha256: photos[i].photoSha256,
            windows: r.windows.map((w) => ({
              id: w.id,
              ok: w.ok,
              reasons: w.reasons,
              rawLin: w.raw,
              rawSe: w.se,
              nPixels: w.nPixels,
            })),
          })),
        },
        null,
        1,
      )}\n`,
    );
    const text = readFileSync(LEDGER, 'utf8').trimEnd();
    expect(text.includes(PRINT)).toBe(false);
    const body = rows.map((r) => JSON.stringify(r, null, 2)).join(',\n');
    writeFileSync(LEDGER, `${text.slice(0, -1).trimEnd()},\n${body}\n]\n`);

    console.log(
      '| Tile | Role | Recipe | Photos used (card) | lin, estimate bases | lin, card bases |',
    );
    console.log('| --- | --- | --- | --- | --- | --- |');
    const f = (v?: number[]) => (v ? v.map((x) => x.toFixed(4)).join(' ') : '');
    for (const t of L.tiles)
      console.log(
        `| ${t.id} | ${t.half} | ${recipe(t.recipe)} | ${combined.card[t.id].used.length} | ${f(combined.estimate[t.id].lin)} | ${f(combined.card[t.id].lin)} |`,
      );
    for (const a of ARMS)
      for (const [id, m] of Object.entries(combined[a]))
        for (const s of m.setAside)
          console.log(`SETASIDE ${a} ${id} ${s.capture} ${s.reason}`);
  },
  3_600_000,
);
