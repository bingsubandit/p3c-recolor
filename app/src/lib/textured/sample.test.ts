// Real-world check against downloaded Khronos sample models in /home/claude/fs-app/reference/samples (skipped if absent).
import { existsSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import type { ColorAssignment } from '../types';
import { exportP3C } from '../threemf/export';
import { load } from '../threemf/load';
import { convertSource, loadSource } from './index';
import { installNodeImageDecoder } from './nodeImage';
import { fileURLToPath } from 'node:url';
const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));

beforeAll(() => installNodeImageDecoder());

for (const name of ['Duck.glb', 'DamagedHelmet.glb']) {
  const path = ROOT + 'reference/samples/' + name;
  describe.skipIf(!existsSync(path))(name, () => {
    it('load -> reduce -> export -> reload', async () => {
      const bytes = readFileSync(path);
      let t = performance.now();
      const src = await loadSource([{ name, data: new Uint8Array(bytes) }]);
      const tLoad = performance.now() - t;
      t = performance.now();
      const r = convertSource(src, { sizeMm: 80, paletteSize: 8 });
      const tConv = performance.now() - t;
      const assignments: ColorAssignment[] = r.model.usedExtruders.map(
        (e, i) => ({
          sourceExtruder: e,
          recipe:
            i < 5
              ? { slots: [i + 1], ratios: [1] }
              : { slots: [1, 2], ratios: [0.5, 0.5] },
          previewHex: '#808080',
        }),
      );
      t = performance.now();
      const out = await exportP3C(r.model, assignments);
      const tExp = performance.now() - t;
      const re = await load(out);
      console.log(
        JSON.stringify({
          name,
          srcTris: r.stats.sourceTris,
          leaves: r.stats.leaves,
          depth: r.stats.depthUsed,
          palette: r.model.sourcePalette,
          areaFrac: r.stats.areaFrac.map((x) => +x.toFixed(3)),
          warnings: src.warnings,
          ms: {
            load: Math.round(tLoad),
            sample: Math.round(r.stats.ms.sample),
            cluster: Math.round(r.stats.ms.cluster),
            paint: Math.round(r.stats.ms.paint),
            convertTotal: Math.round(tConv),
            export: Math.round(tExp),
          },
          exportMB: +(out.length / 1e6).toFixed(2),
        }),
      );
      expect(re.states.length).toBe(r.model.states.length);
    }, 120000);
  });
}
