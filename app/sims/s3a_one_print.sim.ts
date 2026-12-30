// The 3A set's calibration card and its two evaluation cards in ONE print file (amendment of the registration,
// project/research/s3a-prereg-2026-12-29.md). Built by the same card builder from the three committed card plans;
// each card is its own object, placed by the app's plate placement. Nothing is drawn or planned again, and no photo,
// measurement or frozen prediction is read. The separate files stay as they are.
// Env: SIM_OUT = output folder (without it the test is skipped). Run (from app/):
//   SIM_OUT=... npx vitest run -c sims/vitest.sims.config.ts sims/s3a_one_print.sim.ts
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import JSZip from 'jszip';
import { expect, it } from 'vitest';
import {
  buildCardPrint,
  buildCardsPrint,
  CARD_PLAN_FILE,
  rebuildCardPlan,
} from '../src/lib/calibration/card';
import { sha256Hex } from '../src/lib/benchmark/registrationCache';
import { boxOf } from '../src/lib/scene/position';
import {
  exportScene,
  TEST_PRINT_PROJECT_OVERRIDES,
} from '../src/lib/threemf/export';
import type { ColorAssignment } from '../src/lib/types';
import { bedCenter } from '../src/lib/textured';
import { ROOT, setup3a } from './freeze3a';

const NAME = 'brown-skin-cyan-one-print.3mf';

it.skipIf(!process.env.SIM_OUT)(
  'one print file of the 3A cards',
  async () => {
    const out = resolve(process.env.SIM_OUT!);
    mkdirSync(out, { recursive: true });
    const { file, card } = await setup3a();
    const cards = [
      { key: 'calibration', plan: card, inFile: CARD_PLAN_FILE },
      // the plate fills from the back: B before A keeps A in front of B, as in the evaluation file
      ...['B', 'A'].map((k) => ({
        key: k,
        plan: rebuildCardPlan(file(`plan_${k}.json`)),
        inFile: CARD_PLAN_FILE.replace('.json', `_${k}.json`),
      })),
    ];

    const objects = [];
    const assignments: ColorAssignment[] = [];
    let offset = 0;
    for (const c of cards) {
      // the card as buildCardPrint makes it: one card, front tab on, its own extruder numbers
      const built = await buildCardsPrint([c.plan], { frontMark: true });
      const colours = Object.fromEntries(
        built.model.usedExtruders.map((e) => [e, offset + e]),
      );
      for (const a of built.assignments)
        assignments.push({
          ...a,
          sourceExtruder: offset + a.sourceExtruder,
        });
      offset += built.assignments.length;
      objects.push({
        model: built.model,
        colours,
        name: c.key === 'calibration' ? c.key : `card ${c.key}`,
      });
    }
    const zip = await JSZip.loadAsync(
      await exportScene(objects, assignments, {
        projectOverrides: { ...TEST_PRINT_PROJECT_OVERRIDES },
      }),
    );
    // placement puts the cards at the back right; move the group, as a whole, to the middle of the bed, where the
    // separate files print theirs
    const root = '3D/3dmodel.model';
    const xml = await zip.file(root)!.async('string');
    const item = /(<item [^>]*transform="1 0 0 0 1 0 0 0 1 )(\S+) (\S+)/g;
    const at = [...xml.matchAll(item)].map((m) => [+m[2], +m[3]]);
    expect(at.length).toBe(cards.length);
    const centre = bedCenter();
    const shift = [0, 1].map((i) => {
      const v = at.map((p) => p[i]);
      // the card models are built around the bed's middle, so the items' offsets are their moves from there
      return -(Math.min(...v) + Math.max(...v)) / 2;
    });
    zip.file(
      root,
      xml.replace(
        item,
        (_, head, x, y) => `${head}${+x + shift[0]} ${+y + shift[1]}`,
      ),
    );
    console.log('moved', JSON.stringify({ centre, at, shift }));
    for (const c of cards) zip.file(c.inFile, file(`plan_${c.key}.json`));
    const bytes = await zip.generateAsync({
      type: 'uint8array',
      compression: 'DEFLATE',
    });
    writeFileSync(join(out, NAME), bytes);
    expect(
      execFileSync(
        'python3',
        [join(ROOT, 'tools/check_3mf.py'), join(out, NAME)],
        { encoding: 'utf8' },
      ),
    ).toMatch(/^OK/);

    // the builder still makes the committed calibration card: same entries, byte for byte
    const again = await JSZip.loadAsync((await buildCardPrint(card)).bytes);
    const frozen = await JSZip.loadAsync(
      new Uint8Array(
        readFileSync(
          join(ROOT, 'project/test-prints/s3a/s3a-calibration-card.3mf'),
        ),
      ),
    );
    for (const name of Object.keys(frozen.files))
      if (!frozen.files[name].dir)
        expect(await again.files[name]?.async('string'), name).toBe(
          await frozen.files[name].async('string'),
        );
    console.log(
      'sha256',
      sha256Hex(bytes),
      JSON.stringify(objects.map((o) => [o.name, boxOf(o.model.positions)])),
    );
  },
  3_600_000,
);
