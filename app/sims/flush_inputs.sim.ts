// Inputs of tools/measure_flush.py: per printer model a project with 32 filaments, and the preset colours.
//   FLUSH_IN=/tmp/flush npx vitest run -c sims/vitest.sims.config.ts sims/flush_inputs.sim.ts
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { BUILTIN_SET, GENERIC_SET, PRESETS } from '../src/lib/filaments';
import { P3C_PROFILE } from '../src/lib/printers';
import { PRINTER_CATALOGUE } from '../src/lib/printers/catalogue';
import { profileForModel } from '../src/lib/printers/slots';
import { exportP3C } from '../src/lib/threemf/export';
import { load } from '../src/lib/threemf/load';

const OUT = process.env.FLUSH_IN;

it.skipIf(!OUT)(
  'writes the inputs',
  async () => {
    mkdirSync(OUT!, { recursive: true });
    const anchors = [
      ...new Set(
        [BUILTIN_SET, ...PRESETS].flatMap((s) =>
          s.filaments.map((f) => f.hex.toUpperCase()),
        ),
      ),
    ];
    writeFileSync(`${OUT}/anchors.json`, JSON.stringify(anchors));
    const set = {
      id: 'f',
      name: 'f',
      filaments: Array.from({ length: 32 }, (_, i) => ({
        ...GENERIC_SET.filaments[0],
        slot: i + 1,
      })),
    };
    const cube = new URL(
      '../tests/fixtures/files/painted_cube.3mf',
      import.meta.url,
    );
    for (const m of PRINTER_CATALOGUE.models) {
      const model = await load(new Uint8Array(readFileSync(cube)));
      const plain = model.usedExtruders.map((e, i) => ({
        sourceExtruder: e,
        recipe: { slots: [i + 1], ratios: [1] },
        previewHex: '#808080',
      }));
      const printer = profileForModel(m, 32, P3C_PROFILE);
      writeFileSync(
        `${OUT}/${m.id}.3mf`,
        await exportP3C(model, plain, { printer, set }),
      );
    }
  },
  120000,
);
