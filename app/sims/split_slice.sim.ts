// U.19 step 5: every fixture of tests/helpers/multi3mf.ts split and exported, and each of its printed objects exported
// alone, to slice with bambu-studio-cli and compare (project/research/split-slice/compare.py).
import { mkdirSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import {
  MULTI,
  multi3mf,
  onlyItems,
  type FileSpec,
} from '../tests/helpers/multi3mf';
import { placedObject } from '../src/lib/scene/scene';
import { splitObject } from '../src/lib/scene/split';
import type { PaletteState } from '../src/lib/palette';
import { load } from '../src/lib/threemf/load';
import { exportScene } from '../src/lib/threemf/export';
import { ensureTopRecipes } from '../src/lib/topRecipe';

const OUT = process.env.SIM_OUT ?? 'sim-out';
// the template flushes into infill, which moves filament between objects: off to compare object by object
const FLUSH = { flush_into_infill: '0' };
const RECIPES = [
  { slots: [1], ratios: [1] },
  { slots: [1, 5], ratios: [0.3, 0.7] },
  { slots: [2, 3], ratios: [0.5, 0.5] },
  { slots: [3, 5], ratios: [0.8, 0.2] },
  { slots: [2, 5], ratios: [0.4, 0.6] },
  { slots: [5], ratios: [1] },
];
const rec = (id: number) => RECIPES[(id - 1) % RECIPES.length];
const ref = async (s: FileSpec) => ({
  loaded: await load(await multi3mf(s)),
  source: null,
  texInfo: null,
  files: null,
});

it('writes', async () => {
  mkdirSync(OUT, { recursive: true });
  await ensureTopRecipes(RECIPES);
  for (const [name, raw] of Object.entries(MULTI)) {
    // as Bambu Studio writes them: a single-part object's extruder is its part's (it prints by the object's)
    const spec: FileSpec = {
      ...raw,
      objects: raw.objects.map((o) =>
        o.parts.length === 1 && o.parts[0].extruder
          ? { ...o, extruder: o.parts[0].extruder }
          : o,
      ),
    };
    const see = name === 'seeThrough' ? [3] : [];
    const whole = placedObject(await ref(spec), name);
    const ids = whole.source.loaded.usedExtruders;
    const pal: PaletteState = {
      targets: Object.fromEntries(
        ids.map((e) => [e, whole.source.loaded.sourcePalette[e - 1]]),
      ),
      recipes: Object.fromEntries(
        ids.map((e) => [
          e,
          see.includes(e) ? { slots: [e], ratios: [1] } : rec(e),
        ]),
      ),
      locked: [],
      links: [],
      separated: [],
      ...(see.length
        ? { transparency: { 3: { kind: 'clear' as const } } }
        : {}),
    };
    const s = splitObject({ objects: [whole], pal, hidden: [] }, whole.id);
    const assign = (recipes: PaletteState['recipes']) =>
      Object.entries(recipes).map(([id, recipe]) => ({
        sourceExtruder: +id,
        recipe,
        previewHex: '#808080',
      }));
    const seeIds = Object.keys(s.pal.transparency ?? {}).map(Number);
    writeFileSync(
      `${OUT}/${name}.split.3mf`,
      await exportScene(
        s.objects.map((o) => ({
          model: o.source.loaded,
          colours: o.colours,
          name: o.name,
        })),
        assign(s.pal.recipes),
        {
          seeThroughExtruders: seeIds,
          topRecipe: true,
          projectOverrides: FLUSH,
        },
      ),
    );
    for (let i = 0; i < spec.items.length; i++) {
      const it0 = spec.items[i];
      if (it0.printable === false) continue;
      const one = onlyItems(spec, [i]);
      one.items = [{ ...one.items[0], at: [110, 110, 0], plate: 0 }];
      const r = spec.ranges?.[it0.object + 1];
      if (r) one.ranges = { 1: r.map((x) => ({ ...x, height: 0.2 })) };
      const o = placedObject(await ref(one), name);
      const own = o.source.loaded.usedExtruders;
      writeFileSync(
        `${OUT}/${name}.alone${i}.3mf`,
        await exportScene(
          [{ model: o.source.loaded, colours: o.colours, name: o.name }],
          assign(Object.fromEntries(own.map((e) => [e, pal.recipes[e]]))),
          {
            seeThroughExtruders: see.filter((e) => own.includes(e)),
            topRecipe: true,
            projectOverrides: FLUSH,
          },
        ),
      );
    }
  }
});
