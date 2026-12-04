// Printers with 6+ physical slots: the extra physical slots must stay plain (not copies of the template's mixed entries).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { check3mf, hasPython } from '../../../tests/check3mf';
import { P3C_PROFILE } from '../printers';
import type { ColorAssignment } from '../types';
import { exportP3C, planSlots } from './export';
import { load } from './load';

const FIX = fileURLToPath(
  new URL('../../../tests/fixtures/files/', import.meta.url),
);
const cube = () =>
  load(new Uint8Array(readFileSync(join(FIX, 'painted_cube.3mf'))));

/** First used extruder gets a mix of slots 1 and P (when mixed), the others one physical slot each. */
const assign = (used: number[], P: number, mixed: boolean): ColorAssignment[] =>
  used.map((e, i) => ({
    sourceExtruder: e,
    recipe:
      mixed && i === 0
        ? { slots: [P, 1], ratios: [0.3, 0.7] }
        : { slots: [(i % P) + 1], ratios: [1] },
    previewHex: '#808080',
  }));

describe.each([6, 7, 8])('%i physical slots', (P) => {
  it.each([false, true])(
    'mixed slot: %s',
    async (mixed) => {
      const model = await cube();
      const as = assign(model.usedExtruders, P, mixed);
      const plan = planSlots(as, P, model.usedExtruders);
      const M = mixed ? 1 : 0;
      expect(plan.total).toBe(P + M);
      const printer = { ...P3C_PROFILE, physicalSlots: P };
      const out = await exportP3C(model, as, { printer });
      const zip = await JSZip.loadAsync(out);
      const s = JSON.parse(
        await zip.file('Metadata/project_settings.config')!.async('string'),
      );
      const N = P + M;
      expect(s.filament_is_mixed).toEqual([
        ...Array<string>(P).fill('0'),
        ...Array<string>(M).fill('1'),
      ]);
      expect(s.filament_mixed_components).toEqual([
        ...Array<string>(P).fill(''),
        ...(mixed ? ['1,' + P] : []),
      ]);
      expect(s.filament_mixed_sublayer_ratios.slice(0, P)).toEqual(
        Array<string>(P).fill(''),
      );
      for (const k of [
        'filament_colour',
        'filament_multi_colour',
        'filament_type',
        'filament_settings_id',
        'filament_is_mixed',
        'filament_mixed_components',
        'filament_map',
      ])
        expect(s[k], k).toHaveLength(N);
      expect(s.flush_volumes_matrix).toHaveLength(N * N);
      expect(s.different_settings_to_system).toHaveLength(N + 2);
      expect(s.filament_self_index).toHaveLength(2 * N);
      // extra physical slots are copies of the template's 5th (physical) filament
      for (const k of ['filament_type', 'filament_settings_id'])
        for (let i = 5; i < P; i++) expect(s[k][i]).toBe(s[k][4]);
      if (hasPython()) expect(check3mf(out)).toContain('OK');
    },
    60000,
  );
});
