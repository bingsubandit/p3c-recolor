// S3 v2 profile of ln mu_t at the box bounds (pre-declaration section 4). MAT=m: for each channel and each side of the
// box, the (material, channel) parameter is pinned at the bound, every other parameter is refitted (same fit as the
// primary one, starting from the accepted point of the first primary fit read from SIM_IN) and the objective is
// reported. Writes s3v2_prof_<m>.json. Reads only the Prusa fitting set and the shard of the first primary fit.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { labToLin, type Lab } from '../src/lib/color';
import { fitAll, type Observation } from '../src/lib/lightmodel/calibrate';
import { loadS3Data } from './s3Data';
import { S3V2_CONFIG } from './s3v2Config';
import { fitOpts, lnMid, startModel } from './s3v2Lib';

const OUT = process.env.SIM_OUT ?? '/tmp/s3v2';
const IN = process.env.SIM_IN ?? '/tmp/s3v2in';
const SMOKE = process.env.SMOKE === '1';
const MAT = Number(process.env.MAT ?? 0);
const MU_BOX = 32;

it('s3v2 profile', () => {
  mkdirSync(OUT, { recursive: true });
  const data = loadS3Data();
  const mats = data.materials;
  const rows = [...data.solos, ...data.mixes].filter(
    (r) => !SMOKE || r.palette === '1',
  );
  const free = mats
    .filter((m) => !SMOKE || m.palette === '1')
    .map((m) => m.index);
  const seed = S3V2_CONFIG.seeds.profile;
  const full = JSON.parse(
    readFileSync(
      join(IN, `s3v2_full_mid_${S3V2_CONFIG.seeds.mid[0]}.json`),
      'utf8',
    ),
  ) as {
    fit: { keys: [number, number][]; theta: number[]; rss: number; nu: number };
  };
  const start = startModel(mats, 'mid', SMOKE);
  full.fit.keys.forEach(([f, c], k) => {
    start.filaments[f].mut[c] = Math.exp(full.fit.theta[k]);
  });
  const obs: Observation[] = rows.map((r) => ({
    slots: r.materials,
    ratios: r.ratios,
    angle: 90,
    measuredLin: labToLin(r.lab as Lab),
  }));
  const centre = lnMid(mats[MAT]);
  const out: unknown[] = [];
  if (!SMOKE || free.includes(MAT))
    for (const c of [0, 1, 2])
      for (const side of ['lo', 'hi'] as const) {
        const theta = centre + (side === 'lo' ? -1 : 1) * Math.log(MU_BOX);
        const t0 = Date.now();
        const r = fitAll(start, obs, {
          ...fitOpts(mats, seed, free, SMOKE),
          pin: [{ f: MAT, c, theta }],
        });
        const L = r.laplace!;
        out.push({
          f: MAT,
          c,
          side,
          theta,
          rss: L.rss,
          nu: L.nu,
          p: L.p,
          rounds: L.rounds,
          noise: L.noise,
          seconds: (Date.now() - t0) / 1000,
        });
        console.log('profile', MAT, c, side, L.rss, (Date.now() - t0) / 1000);
      }
  writeFileSync(
    `${OUT}/s3v2_prof_${MAT}.json`,
    JSON.stringify({
      commit: process.env.GITHUB_SHA ?? 'local',
      runId: process.env.GITHUB_RUN_ID ?? 'local',
      smoke: SMOKE,
      optimum: { rss: full.fit.rss, nu: full.fit.nu },
      profile: out,
    }),
  );
}, 21600000);
