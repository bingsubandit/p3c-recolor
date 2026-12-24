import {
  modelFromJson,
  predict,
} from '/home/claude/fs-app/app/src/lib/lightmodel/model';
import base from '/home/claude/fs-app/app/src/assets/model_cone.json';
const m = modelFromJson(base as any);
console.log(
  predict(m, [0, 4], [0.25, 0.75], 90, 20000, 7, true),
  predict(m, [0, 1, 2], [0.15, 0.35, 0.5], 90, 20000, 7, true),
);
