// Purge volumes by the filaments' colours, from values measured with Bambu Studio's command line
// (assets/flush_volumes.json, tools/measure_flush.py). Studio uses the file's matrix as it is when a project opens.
// A pair of preset colours is its measured value; any other pair is interpolated linearly in each sRGB channel of both
// colours between the measured grid pairs (multilinear interpolation).
import DATA from '../../assets/flush_volumes.json';

const data = DATA as unknown as {
  levels: number[];
  anchors: string[];
  grid: string;
  models: Record<
    string,
    { add: number; except: Record<string, number>; anchors: number[] }
  >;
};

const grid = data.grid.split(' ').map(Number);
const side = data.levels.length;

/** The grid colours around `hex` and their weights. */
function corners(hex: string): [index: number, weight: number][] {
  let out: [number, number][] = [[0, 1]];
  for (let c = 0; c < 3; c++) {
    const v = parseInt(hex.slice(1 + 2 * c, 3 + 2 * c), 16);
    let k = 0;
    while (k < side - 2 && data.levels[k + 1] <= v) k++;
    const t = (v - data.levels[k]) / (data.levels[k + 1] - data.levels[k]);
    out = out.flatMap(([i, w]): [number, number][] => [
      [i * side + k, w * (1 - t)],
      [i * side + k + 1, w * t],
    ]);
  }
  return out;
}

/**
 * The volumes (mm3) from each filament to each other on a printer model, row by row (0 on the diagonal); undefined for
 * a model without measurements.
 */
export function flushMatrix(
  printerModel: string,
  colours: readonly string[],
): string[] | undefined {
  const model = data.models[printerModel];
  if (!model) return;
  const n = data.anchors.length;
  const cells = side ** 3;
  const hex = colours.map((c) => c.slice(0, 7).toUpperCase());
  const mixes = hex.map(corners);
  return hex.flatMap((from, i) =>
    hex.map((to, j) => {
      if (i === j) return '0';
      const a = data.anchors.indexOf(from);
      const b = data.anchors.indexOf(to);
      // the same colour in two slots takes the smallest volume, as measured (the grid's diagonal)
      if (from === to) return String(model.except[0] ?? grid[0] + model.add);
      if (a >= 0 && b >= 0) return String(model.anchors[a * n + b]);
      let sum = 0;
      for (const [x, p] of mixes[i])
        for (const [y, q] of mixes[j]) {
          const k = x * cells + y;
          sum += p * q * (model.except[k] ?? grid[k] + model.add);
        }
      return String(Math.round(sum));
    }),
  );
}
