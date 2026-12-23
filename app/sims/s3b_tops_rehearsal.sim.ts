// Rehearsal of the stage 3B tops runner on synthetic renders (project/rehearsals/tops-2026-12-21.md). Two planted worlds:
//  "A": the frozen S top, adding-doubling R top and the shipped wall are the truth (so D1 accuracy and continuity pass,
//       the rule wins D2, adding-doubling wins D3);
//  "B": every decision is planted the other way (S top far from its prediction, no advantage over R, the engine's 45 degree
//       face, the 10 degree entry for the A top).
// Per world: 2 pieces x 3 views x k = 3 captures rendered with topsSynth (pinhole camera, per capture camera shift and light
// gain, pixel noise), every face clicked twice with 1 px click noise from the true corners, written as the dev task's
// clicks files, then read by the runner in scratch mode. No real photo or click file is involved; the runner refuses a
// rehearsal in real mode, which is asserted here too. Worlds A and B are run a second time marked as AMENDMENT4 marks them:
// 8 corners once per photo, on their own seeds, every photo from its 8-corner file. Output goes to REHEARSAL_DIR (default a temp folder); no colour value is printed.
//   cd app && npx vitest run -c sims/vitest.sims.config.ts sims/s3b_tops_rehearsal.sim.ts
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
  readFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { RGB } from '../src/lib/color';
import {
  buildClicksFile,
  type MarkedPoint,
} from '../src/lib/calibration/v3/clicks';
import {
  DEFAULT_BLACK_BASE,
  DEFAULT_WHITE_BASE,
} from '../src/lib/calibration/measure';
import {
  VIEW_FACES,
  type ViewId,
} from '../src/lib/calibration/tops/topsReadout';
import { RESECTION_SCHEME } from '../src/lib/calibration/tops/topsResection';
import {
  projectCam,
  render,
  rng,
  type Paint,
} from '../src/lib/calibration/tops/topsSynth';
import {
  TOPS_MANIFEST_SCHEMA,
  encodeLinF32,
  runTopsScore,
  sha256,
} from '../src/lib/calibration/tops/topsScore';
import {
  TOPS_GEOMETRY as geom,
  TOPS_PIECES,
  TOPS_PLATE_NAME,
  TOPS_VIEWS,
  resectionSteps,
  slotKey,
  topsDescriptor,
  topsSteps,
  topsViewCamera,
} from '../src/lib/devTops';

const ROOT = resolve(__dirname, '../..');
const W = 1000,
  H = 750,
  K = 3,
  CLICK_SIGMA = 1;
const KV = 0.02,
  WV = 0.7;
const preds = (
  JSON.parse(
    readFileSync(
      join(ROOT, 'project/test-prints/s3b-tops/predictions.json'),
      'utf8',
    ),
  ) as { units: Record<string, number[] & string>[] }
).units as unknown as {
  label: string;
  wall_app: RGB;
  R45_mc: RGB;
  Rtop_ad: RGB;
  Rtop_app: RGB;
  Stop_ad: RGB;
}[];
const predOf = (label: string) =>
  preds.find((p) => p.label === label.replace(' thin', ''))!;
// model-scale target -> raw linear value under the pins' references (inverse of the frozen 'kw' normalisation)
const raw = (t: RGB): RGB =>
  t.map(
    (v, c) =>
      KV +
      ((v - DEFAULT_BLACK_BASE[c]) /
        (DEFAULT_WHITE_BASE[c] - DEFAULT_BLACK_BASE[c])) *
        (WV - KV),
  ) as RGB;

type World = 'A' | 'B';
/** The planted truth (model scale) of a unit window: face, half (A, B or AB). */
function truth(world: World, label: string, face: string, half: 'A' | 'B') {
  const p = predOf(label);
  const thin = label.endsWith(' thin');
  const lift = (c: RGB): RGB => c.map((v) => v * 1.2) as RGB;
  if (face === 'wall') return p.wall_app;
  if (face === 'slope45') return world === 'A' ? p.wall_app : p.R45_mc;
  if (face === 'slope20') return p.wall_app;
  // top
  if (half === 'A') return world === 'A' ? p.Rtop_ad : p.Rtop_app;
  const b = world === 'A' ? p.Stop_ad : p.Rtop_ad;
  return thin ? lift(b) : b;
}

function paintOf(world: World): Paint {
  const units = new Map(geom.units.map((u) => [u.id, u]));
  return {
    colour: (el, face, u) => {
      const un = units.get(el);
      if (!un) return el.includes('K') ? [KV, KV, KV] : [WV, WV, WV];
      const half = u < un.uSplit ? 'A' : 'B';
      return raw(truth(world, un.label, face, half));
    },
  };
}

const gauss = (rnd: () => number) =>
  Math.sqrt(-2 * Math.log(Math.max(1e-12, rnd()))) *
  Math.cos(2 * Math.PI * rnd());

function renderWorld(world: World, dir: string, eight = false) {
  mkdirSync(dir, { recursive: true });
  const rnd = rng(
    (world === 'A' ? 11 : 12) +
      // 8 corners: seeds of the second validation (first: 933_000, spent); DEBUG_SEED replaces them for a trial run
      (eight ? Number(process.env.DEBUG_SEED ?? 935_000) : 0),
  );
  const captures: {
    photo: string;
    clicks: string;
    view: ViewId;
    capture: number;
  }[] = [];
  const desc = topsDescriptor(geom, eight);
  let clickDiff = 0,
    nDiff = 0;
  for (const piece of TOPS_PIECES(geom))
    for (const view of TOPS_VIEWS)
      for (let k = 1; k <= K; k++) {
        const base = topsViewCamera(geom, piece, view, W, H);
        const own = {
          ...geom,
          units: geom.units.filter((u) => u.piece === piece),
          pins: geom.pins.filter((p) => p.piece === piece),
        };
        // 8 corners: a camera that cuts off part of the piece is drawn again (such a photo shows no pixels of an end
        // pin and would be retaken however it is marked). Found on a trial seed, before the run.
        const whole = (c: typeof base) =>
          [...own.units, ...own.pins].every((e) =>
            VIEW_FACES[view].every((f) =>
              e.faces[f].corners.every((X) => {
                const q = projectCam(c, X);
                return q.x >= 0 && q.y >= 0 && q.x <= W && q.y <= H;
              }),
            ),
          );
        let cam = base;
        do {
          const jit = [0, 1, 2].map(() => (rnd() - 0.5) * 6) as [
            number,
            number,
            number,
          ];
          cam = {
            ...base,
            pos: base.pos.map((v, i) => v + jit[i]) as typeof base.pos,
          };
        } while (eight && !whole(cam));
        const gain = [0.9, 1.0, 1.1][k - 1];
        const img = render(
          own,
          cam,
          W,
          H,
          VIEW_FACES[view],
          paintOf(world),
          gain,
          rnd,
          0.002,
        );
        const name = `P${piece}_${view}_${k}`;
        const bytes = encodeLinF32(img);
        writeFileSync(join(dir, `${name}.linf32`), bytes);
        const slot = desc.slots.find((s) => s.key === slotKey(piece, view))!;
        const steps = (eight ? resectionSteps : topsSteps)(geom, piece, view);
        const pts: MarkedPoint[] = steps.map((s) => {
          const t = projectCam(cam, s.world);
          const p = {
            x: t.x + CLICK_SIGMA * gauss(rnd),
            y: t.y + CLICK_SIGMA * gauss(rnd),
          };
          return { raw: p, pt: p, status: 'manual' as const };
        });
        for (let i = 0; i < (eight ? 0 : steps.length / 2); i++)
          for (const c of ['x', 'y'] as const) {
            clickDiff +=
              (pts[i].raw[c] - pts[i + steps.length / 2].raw[c]) ** 2;
            nDiff++;
          }
        const file = buildClicksFile({
          appVersion: 'rehearsal',
          plate: TOPS_PLATE_NAME,
          slot,
          image: {
            name: `${name}.linf32`,
            sha256: sha256(bytes),
            width: W,
            height: H,
          },
          targets: steps.map((s) => s.world),
          points: pts,
          checkWorlds: [],
          checks: [],
          camera: null,
          exclusions: [],
          ...(eight
            ? { scheme: RESECTION_SCHEME, overlayConfirmed: true }
            : {}),
        });
        writeFileSync(join(dir, `${name}.clicks.json`), JSON.stringify(file));
        captures.push({
          photo: `${name}.linf32`,
          clicks: `${name}.clicks.json`,
          view,
          capture: k,
        });
      }
  const manifest = { schema: TOPS_MANIFEST_SCHEMA, rehearsal: true, captures };
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  return {
    manifest: join(dir, 'manifest.json'),
    clickSigma: Math.sqrt(clickDiff / nDiff / 2),
  };
}

/** The photos are 9 MB each; once scored they are removed (the click files, manifest and scores stay). */
const dropPhotos = (dir: string) => {
  for (const f of readdirSync(dir))
    if (f.endsWith('.linf32')) rmSync(join(dir, f));
};
/** Worlds A and B from 8-corner files: the planted decisions, every window read. */
function eightWorld(world: World) {
  const r = renderWorld(world, join(out, `${world}8`), true);
  const res = runTopsScore({
    repoRoot: ROOT,
    manifestFile: r.manifest,
    scratchOut: join(out, `${world}8-scores`),
  });
  dropPhotos(join(out, `${world}8`));
  const s = res.scores;
  const j = JSON.parse(readFileSync(res.resultFile, 'utf8')) as {
    windows: Record<string, { ok: boolean; used: number }>;
    reshoot: object;
    captures: { scheme?: string; s?: { px: number }[]; problems: string[] }[];
  };
  const windows = Object.values(j.windows);
  const sPx = j.captures.flatMap((c) => c.s?.map((x) => x.px) ?? []);
  console.log(
    `world ${world}, 8 corners: ${j.captures.filter((c) => c.scheme === RESECTION_SCHEME).length} of ${j.captures.length} photos from 8 corners, problems ${j.captures.flatMap((c) => c.problems).length}, s px ${Math.min(...sPx).toFixed(2)} to ${Math.max(...sPx).toFixed(2)}, windows ok ${windows.filter((w) => w.ok).length} of ${windows.length}, reshoot faces ${Object.keys(j.reshoot).length}, complete ${s.complete}`,
  );
  console.log(
    `world ${world}, 8 corners: D1 accuracy ${s.d1?.accuracyPass} continuity ${s.d1?.continuityPass}, D2 ${s.d2?.winner}, D3 ${s.d3?.winner}`,
  );
  expect(j.captures.every((c) => c.scheme === RESECTION_SCHEME)).toBe(true);
  expect(j.captures.flatMap((c) => c.problems)).toEqual([]);
  expect(windows.filter((w) => !w.ok || w.used !== K)).toEqual([]);
  expect(Object.keys(j.reshoot)).toEqual([]);
  expect(s.complete).toBe(true);
  expect(s.d1!.accuracyPass).toBe(world === 'A');
  expect(s.d1!.continuityPass).toBe(world === 'A');
  expect(s.d2!.winner).toBe(world === 'A' ? 'rule' : 'engine');
  expect(s.d3!.winner).toBe(world === 'A' ? 'ad' : 'tenDeg');
}

const out =
  process.env.REHEARSAL_DIR ?? mkdtempSync(join(tmpdir(), 'tops-rehearsal-'));

describe('tops runner rehearsal on synthetic renders', () => {
  it('world A: planted decisions come out', () => {
    const r = renderWorld('A', join(out, 'A'));
    const res = runTopsScore({
      repoRoot: ROOT,
      manifestFile: r.manifest,
      scratchOut: join(out, 'A-scores'),
    });
    const s = res.scores;
    dropPhotos(join(out, 'A'));
    console.log(
      `world A: click sigma (from the repeats) ${r.clickSigma.toFixed(2)} px`,
    );
    console.log(`world A: complete ${s.complete}, missing ${s.missing.length}`);
    expect(s.complete).toBe(true);
    expect(s.d1!.accuracyPass).toBe(true);
    expect(s.d1!.continuityPass).toBe(true);
    expect(s.d2!.winner).toBe('rule');
    expect(s.d3!.winner).toBe('ad');
    console.log(
      `world A: D1 median error ${s.d1!.medianError.toFixed(2)}, accuracy ${s.d1!.accuracyPass}, median gain ${s.d1!.medianGain.toFixed(2)}, p ${s.d1!.p.toFixed(4)}, continuity ${s.d1!.continuityPass}`,
    );
    console.log(
      `world A: D2 rule ${s.d2!.rule.toFixed(2)} engine ${s.d2!.engine.toFixed(2)} winner ${s.d2!.winner} (tie ${s.d2!.tiedWithinMDE})`,
    );
    console.log(
      `world A: D3 ad ${s.d3!.ad.toFixed(2)} tenDeg ${s.d3!.tenDeg.toFixed(2)} winner ${s.d3!.winner} (tie ${s.d3!.tiedWithinMDE})`,
    );
    console.log(
      `world A: D4 ${s.d4?.toFixed(2)} (planted: thin B top 1.2 x the twin's)`,
    );
    const j = JSON.parse(readFileSync(res.resultFile, 'utf8'));
    console.log(
      `world A: reshoot faces ${Object.keys(j.reshoot).length}, windows ok ${Object.values(j.windows as Record<string, { ok: boolean }>).filter((w) => w.ok).length} of ${Object.keys(j.windows).length}`,
    );
    expect(JSON.stringify(j)).not.toMatch(/"(lab|lin|rgb)"/i);
    // guards: second run, real mode, scratch at the real folder, scratch on a non-rehearsal manifest
    expect(() =>
      runTopsScore({
        repoRoot: ROOT,
        manifestFile: r.manifest,
        scratchOut: join(out, 'A-scores'),
      }),
    ).toThrow(/done once/);
    expect(() =>
      runTopsScore({ repoRoot: ROOT, manifestFile: r.manifest }),
    ).toThrow(/REHEARSAL/);
    expect(() =>
      runTopsScore({
        repoRoot: ROOT,
        manifestFile: r.manifest,
        scratchOut: join(ROOT, 'project/test-prints/s3b-tops'),
      }),
    ).toThrow(/scratch mode may not write/);
    const m = JSON.parse(readFileSync(r.manifest, 'utf8'));
    writeFileSync(
      join(out, 'A', 'notrehearsal.json'),
      JSON.stringify({ ...m, rehearsal: false }),
    );
    expect(() =>
      runTopsScore({
        repoRoot: ROOT,
        manifestFile: join(out, 'A', 'notrehearsal.json'),
        scratchOut: join(out, 'A-x'),
      }),
    ).toThrow(/rehearsal manifest only/);
  }, 1_800_000);

  it('world B: every decision planted the other way', () => {
    const r = renderWorld('B', join(out, 'B'));
    const res = runTopsScore({
      repoRoot: ROOT,
      manifestFile: r.manifest,
      scratchOut: join(out, 'B-scores'),
    });
    const s = res.scores;
    dropPhotos(join(out, 'B'));
    expect(s.complete).toBe(true);
    console.log(
      `world B: D1 median error ${s.d1!.medianError.toFixed(2)}, accuracy ${s.d1!.accuracyPass}, median gain ${s.d1!.medianGain.toFixed(2)}, p ${s.d1!.p.toFixed(4)}, continuity ${s.d1!.continuityPass}`,
    );
    console.log(
      `world B: D2 rule ${s.d2!.rule.toFixed(2)} engine ${s.d2!.engine.toFixed(2)} winner ${s.d2!.winner} (tie ${s.d2!.tiedWithinMDE})`,
    );
    console.log(
      `world B: D3 ad ${s.d3!.ad.toFixed(2)} tenDeg ${s.d3!.tenDeg.toFixed(2)} winner ${s.d3!.winner} (tie ${s.d3!.tiedWithinMDE})`,
    );
    expect(s.d1!.accuracyPass).toBe(false);
    expect(s.d1!.continuityPass).toBe(false);
    expect(s.d2!.winner).toBe('engine');
    expect(s.d3!.winner).toBe('tenDeg');
  }, 1_800_000);

  it('world A, 8 corners per photo', () => eightWorld('A'), 1_800_000);
  it('world B, 8 corners per photo', () => eightWorld('B'), 1_800_000);
});
