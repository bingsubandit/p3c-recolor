import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { load } from '../src/lib/threemf/load';
import { exportP3C } from '../src/lib/threemf/export';
import type { ColorAssignment } from '../src/lib/types';

const model = await load(
  readFileSync('/home/claude/fs-app/reference/samples/sea_slug_H2C.3mf'),
);
// Dummy assignment: first two used extruders -> single physical slots, the rest -> mixed recipes.
const mixes: [number[], number[]][] = [
  [
    [1, 3],
    [0.9, 0.1],
  ],
  [
    [2, 4],
    [0.8, 0.2],
  ],
  [
    [1, 2],
    [0.5, 0.5],
  ],
  [
    [3, 5],
    [0.7, 0.3],
  ],
  [
    [1, 4],
    [0.95, 0.05],
  ],
  [
    [2, 3],
    [0.6, 0.4],
  ],
  [
    [4, 5],
    [0.2, 0.8],
  ],
  [
    [1, 5],
    [0.5, 0.5],
  ],
  [
    [3, 4],
    [0.9, 0.1],
  ],
];
const assignments: ColorAssignment[] = model.usedExtruders.map((e, i) => {
  if (i < 2)
    return {
      sourceExtruder: e,
      recipe: { slots: [i === 0 ? 5 : 4], ratios: [1] },
      previewHex: '#808080',
    };
  const [slots, ratios] = mixes[(i - 2) % mixes.length];
  return {
    sourceExtruder: e,
    recipe: { slots, ratios },
    previewHex: model.sourcePalette[e - 1] ?? '#808080',
  };
});
const out = await exportP3C(model, assignments);
mkdirSync('/home/claude/fs-app/out', { recursive: true });
writeFileSync('/home/claude/fs-app/out/slug_test_export.3mf', out);
console.log('wrote', out.length, 'bytes');
