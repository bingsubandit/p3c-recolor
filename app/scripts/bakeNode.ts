// Node bake / timing harness: npx tsx scripts/bakeNode.ts [photons=4000] [threads=4] [out.json] [onlySlot0]
import { readFileSync, writeFileSync } from 'node:fs';
import {
  Worker,
  isMainThread,
  parentPort,
  workerData,
} from 'node:worker_threads';
import { bakeRecipes, selectRecipes } from '../src/lib/lightmodel/bakeCore';
import { modelFromJson } from '../src/lib/lightmodel/model';

const model = modelFromJson(
  JSON.parse(
    readFileSync(
      new URL('../src/assets/model_cone.json', import.meta.url),
      'utf8',
    ),
  ),
);
const angles = [90, 60, 30, 10];

if (!isMainThread) {
  parentPort!.on('message', (m: { id: number; from: number; to: number }) => {
    const specs = selectRecipes(workerData.onlySlot).slice(m.from, m.to);
    parentPort!.postMessage({
      id: m.id,
      recipes: bakeRecipes(model, specs, {
        photons: workerData.photons,
        angles,
      }),
    });
  });
} else {
  const photons = Number(process.argv[2] ?? 4000);
  const threads = Number(process.argv[3] ?? 4);
  const out = process.argv[4];
  const onlySlot =
    process.argv[5] !== undefined ? Number(process.argv[5]) : undefined;
  const total = selectRecipes(onlySlot).length;
  const chunk = 24;
  const results: unknown[][] = [];
  let next = 0;
  let doneN = 0;
  const t0 = Date.now();
  let live = 0;
  for (let i = 0; i < threads; i++) {
    const w = new Worker(new URL(import.meta.url), {
      workerData: { photons, onlySlot },
      execArgv: ['--import', 'tsx'],
    });
    const feed = () => {
      if (next >= total) {
        if (--live === 0) finish();
        return w.terminate();
      }
      w.postMessage({
        id: next / chunk,
        from: next,
        to: Math.min(total, next + chunk),
      });
      next += chunk;
    };
    w.on('message', (m: { id: number; recipes: unknown[] }) => {
      results[m.id] = m.recipes;
      doneN += m.recipes.length;
      if (doneN % 240 < chunk)
        console.log(
          `${doneN}/${total} ${((Date.now() - t0) / 1000).toFixed(0)}s`,
        );
      feed();
    });
    live++;
    feed();
  }
  function finish() {
    const s = (Date.now() - t0) / 1000;
    console.log(
      `bake ${total} recipes, ${photons} photons, ${threads} threads: ${s.toFixed(1)} s`,
    );
    if (out)
      writeFileSync(
        out,
        JSON.stringify({
          photons,
          angles_deg: angles,
          recipes: results.flat(),
        }),
      );
  }
}
