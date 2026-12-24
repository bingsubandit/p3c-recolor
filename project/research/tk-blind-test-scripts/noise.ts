import { readFileSync } from 'node:fs';
import {
  modelFromJson,
  predict,
  type ModelJson,
} from '/home/claude/fs-app/app/src/lib/lightmodel/model.ts';
import { linToLab } from '/home/claude/fs-app/app/src/lib/color.ts';
const job = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const v = job.variants[0];
const base = JSON.parse(
  readFileSync('/home/claude/fs-app/app/src/assets/model_cone.json', 'utf8'),
);
const m = modelFromJson({ ...base, mut: v.mut, albedo: v.albedo } as ModelJson);
for (const q of [
  { c: [3, 4], r: [0.05, 0.95] },
  { c: [3, 4], r: [0.1, 0.9] },
  { c: [3, 4], r: [0.5, 0.5] },
  { c: [4], r: [1] },
])
  for (const [n, s] of [
    [4000, 7],
    [4000, 99],
    [16000, 7],
    [16000, 123],
  ])
    console.log(
      q.r.join('/'),
      n,
      s,
      linToLab(predict(m, q.c, q.r, 90, n, s, false))
        .map((x) => x.toFixed(1))
        .join(' '),
    );
