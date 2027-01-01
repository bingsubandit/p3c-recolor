// Which card each photo shows, and whether it reads. Prints per photo: letter, found, side, accepted cells, blocking
// issue names. No colour, score or image is printed or written.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { LIVE_FINDER } from '../src/lib/benchmark/evalFinder';
import { cardPiece } from '../src/lib/benchmark/evalSet';
import { published3a } from '../src/lib/benchmark/evalSet3a';
import { decodeDngPhoto, intakePhoto, MEASURE_VERSION } from '../src/lib/benchmark/intake';
import { job1Measure } from '../src/lib/benchmark/job1Reader';
import { sidePlan, sideOfReading } from '../src/lib/benchmark/job1Side';
import { memoryCache, sha256Hex } from '../src/lib/benchmark/registrationCache';
import { rebuildCardPlan, serializeCardPlan, type CardPlan } from '../src/lib/calibration/card';
import { acceptedRecipeCells, acceptedSet } from '../src/lib/calibration/cardCells';
import { outlineFault } from '../src/lib/calibration/cardEnds';
import { cardQuality, cardReadings, measureCard, type CardMeasurement, type CardShot } from '../src/lib/calibration/cardMeasure';
import { cardSide } from '../src/lib/calibration/cardSide';
import { calibrationInputs } from '../src/lib/calibration/inputs';
import { currentModel } from '../src/lib/calibration/store';
import { hexToLin, linToHex, linToLab, type RGB } from '../src/lib/color';
import { predictedLin, setTable } from '../src/lib/optimizer';
import { decodePng } from '../tests/helpers/platePhoto';
import { renderCardPhoto } from '../tests/helpers/cardPhoto';
import { ROOT, setup3a } from './freeze3a';

const NAMES = ['calibration', 'A', 'B'] as const;

it('identify', async () => {
  const s = await setup3a();
  setTable(s.estimate);
  const bases = calibrationInputs(currentModel(), s.set).bases;
  const plans: Record<string, CardPlan> = {
    calibration: s.card,
    A: rebuildCardPlan(readFileSync(join(ROOT, 'project/test-prints/s3a/plan_A.json'), 'utf8')),
    B: rebuildCardPlan(readFileSync(join(ROOT, 'project/test-prints/s3a/plan_B.json'), 'utf8')),
  };
  const pub = published3a();
  // nominal: the ratio-weighted mean of the filaments' published colours, not a prediction of the model
  const nominal = (slots: number[], ratios: number[]) =>
    linToLab([0, 1, 2].map((c) => slots.reduce((t, sl, i) => t + ratios[i] * hexToLin(pub[sl].hex)[c], 0)) as RGB);
  const mirror = (p: CardPlan, i: number) => {
    const n = p.nubs[i];
    return p.nubs.slice(0, p.cells).findIndex((m) => m.row === n.row && m.col === p.cols - 1 - n.col);
  };
  const out = (x: string) => process.stdout.write(`RESULT3 ${x}\n`);

  const synth = !process.env.PHOTO_PATHS;
  const pictures: { name: string; bytes: Uint8Array }[] = [];
  if (synth) {
    // truth = the estimate; each card front, A and B also from the back
    for (const [name, back] of [['calibration', false], ['A', false], ['B', false], ['calibration', true], ['A', true], ['B', true]] as const) {
      const p = structuredClone(plans[name]);
      const hex = plans[name].nubs.map((n) => linToHex(predictedLin({ slots: n.recipe.slots, ratios: n.recipe.ratios }, 90) as RGB));
      p.nubs.forEach((n, i) => { n.hex = hex[back && i < p.cells ? mirror(plans[name], i) : i]; });
      pictures.push({ name: `synthetic-${name}-${back ? 'back' : 'front'}`, bytes: new Uint8Array(renderCardPhoto(p, { gradientX: 0.05 }).png) });
    }
  } else
    for (const p of process.env.PHOTO_PATHS!.split(','))
      pictures.push({ name: p.split('/').pop()!, bytes: new Uint8Array(readFileSync(p)) });

  for (const p of pictures) {
    let decoded: ReturnType<typeof decodeDngPhoto> | undefined;
    const decode = (b: Uint8Array) => (decoded ??= (synth ? decodePng : decodeDngPhoto)(b));
    const got: Record<string, { usableRead: boolean; found: boolean; why: string[]; m?: CardMeasurement; shot?: CardShot; status?: string; cells?: Parameters<typeof cardSide>[0] }> = {};
    const scores: { card: string; back: boolean; r: number }[] = [];
    for (const name of NAMES) {
      const plan = plans[name];
      const seen: { shot?: CardShot; m?: CardMeasurement } = {};
      try {
        const r = intakePhoto(cardPiece(`card-${name}`, plan, sha256Hex(serializeCardPlan(plan)), 'confirmation'), { name: p.name, storedSha256: sha256Hex(p.bytes) }, p.bytes, {
          plan, cache: memoryCache(), decode, ...(name === 'calibration' ? { bases } : {}), ...LIVE_FINDER,
          measure: (shot, pl, b) => {
            seen.shot = shot;
            seen.m = job1Measure(measureCard)(shot, pl, b, {});
            return seen.m;
          },
          measureVersion: `${MEASURE_VERSION}+own-black`,
        });
        got[name] = { usableRead: r.status === 'accepted', found: !!r.registration.corners, why: r.registration.corners ? [] : r.registration.reasons, m: seen.m, shot: seen.shot, status: r.status };
      } catch {
        got[name] = { usableRead: false, found: !!seen.shot, why: ['the reading fails'], m: seen.m, shot: seen.shot };
      }
      if (!seen.m) continue;
      const nubs = cardReadings(seen.m, plan).filter((n) => n.index < plan.cells);
      if (nubs.length < 8) continue;
      for (const back of [false, true]) {
        const a = nubs.map((n) => linToLab(n.lin.map((v) => Math.max(0, v)) as RGB));
        const b = nubs.map((n) => {
          const c = plan.nubs[back ? mirror(plan, n.index) : n.index].recipe;
          return nominal(c.slots, c.ratios);
        });
        let ab = 0, aa = 0, bb = 0;
        for (let k = 0; k < 3; k++) {
          const ma = a.reduce((t, x) => t + x[k], 0) / a.length;
          const mb = b.reduce((t, x) => t + x[k], 0) / b.length;
          a.forEach((x, i) => { const u = x[k] - ma, v = b[i][k] - mb; ab += u * v; aa += u * u; bb += v * v; });
        }
        scores.push({ card: name, back, r: ab / Math.sqrt(aa * bb) });
      }
    }
    if (!NAMES.some((n) => got[n]?.found)) {
      const why = [...new Set(NAMES.flatMap((n) => got[n]?.why ?? []))].map((w) => w.replace(/[0-9]+(\.[0-9]+)?/g, 'N'));
      out(`${p.name}: card unknown, found no, ${why.join(' | ')}`);
      continue;
    }
    scores.sort((x, y) => y.r - x.r);
    const best = scores[0];
    const other = scores.find((x) => x.card !== best?.card);
    const clear = !!best && best.r >= 0.6 && (!other || best.r - other.r >= 0.2);
    if (!clear) {
      out(`${p.name}: card unknown (not clear), found yes`);
      continue;
    }
    const name = best.card;
    const plan = plans[name];
    const g = got[name];
    const m = g.m!;
    const nubs = cardReadings(m, plan);
    let side: string;
    if (name === 'calibration') side = cardSide(nubs, plan).side;
    else {
      const recipes = plan.nubs.slice(0, plan.cells).map((n) => n.recipe);
      const strip = (k: string) => plan.nubs.find((n) => n.kind === k)!.recipe;
      const lin = (x: { slots: number[]; ratios: number[] }) => predictedLin({ slots: x.slots, ratios: x.ratios }, 90) as RGB;
      const expected = sidePlan(plan, recipes.map((_, i) => i), { lin: recipes.map(lin), refK: lin(strip('black')), refW: lin(strip('white')) });
      // the registered side check reads cells relative to the strips
      const cells = nubs.filter((n) => n.index < plan.cells && n.rel && n.relSe).map((n) => ({ planIndex: n.index, rel: n.rel!, relSe: n.relSe! }));
      side = sideOfReading({ cells: cells as never }, expected).side;
    }
    const q = cardQuality(m, plan);
    const blocks = [...new Set(q.filter((i) => i.severity === 'block').map((i) => i.code))];
    const off = !!outlineFault(g.shot!.image, g.shot!.corners, plan);
    const usable = g.usableRead && side === 'front' && !(name === 'calibration' && (off || q.some((i) => i.severity === 'block' && !i.nubs.length)));
    const n = usable ? acceptedRecipeCells(plan, name === 'calibration' ? acceptedSet(nubs, q, false) : new Set(nubs.map((x) => x.index))) : 0;
    out(`${p.name}: card ${name} (clear), found yes, side ${side === 'unknown' ? 'cannot be told' : side}, accepted cells ${n}/${plan.cells}, blocking ${blocks.join(' ') || 'none'}${off ? ' outline-off-card' : ''}${g.usableRead ? '' : ' no-usable-white-reference'}`);
  }
});
