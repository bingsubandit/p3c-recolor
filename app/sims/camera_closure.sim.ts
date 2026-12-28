// Line A0 of project/research/camera-model-2026-12.md: flat colours written by tools/cardrender/camera/closure.py,
// read by the app's own DNG decoder, must be within 0.1 % of white.
// Run: CAMERA_CLOSURE=<dir of closure.py> npx vitest run -c sims/vitest.sims.config.ts sims/camera_closure.sim.ts
import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { decodeDng } from '../src/lib/calibration/raw/dng';

type Patch = { box: number[]; rgb: number[] };

it('camera chain closure', () => {
  const dir = process.env.CAMERA_CLOSURE!;
  const expected = JSON.parse(
    readFileSync(join(dir, 'expected.json'), 'utf8'),
  ) as Record<string, Patch[]>;
  for (const [label, patches] of Object.entries(expected)) {
    const b = readFileSync(join(dir, `${label}.dng`));
    const r = decodeDng(
      b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer,
    );
    expect(r.opcodesApplied).toContain('OpcodeList3:FixVignetteRadial');
    expect(r.warnings).toEqual([]);
    const { width, dataF32 } = r.image;
    const step = r.sourceSize.width / width;
    let worst = 0;
    for (const { box, rgb } of patches) {
      const [x0, y0, x1, y1] = box.map((v) => Math.round(v / step));
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        for (let y = y0; y < y1; y++)
          for (let x = x0; x < x1; x++) sum += dataF32[(y * width + x) * 4 + c];
        const mean = sum / ((x1 - x0) * (y1 - y0));
        worst = Math.max(worst, Math.abs(mean - rgb[c]));
      }
    }
    console.log(
      `A0 ${label}: worst patch error ${(100 * worst).toFixed(4)} % of white`,
    );
    expect(worst).toBeLessThan(0.001);
  }
});
