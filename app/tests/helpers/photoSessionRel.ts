// A rel.json written by the photo-session intake's own code path (runPhotoSession) from synthetic card photos.
// No real photo is read.
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PNG } from 'pngjs';
import { planCard } from '../../src/lib/calibration/card';
import type { ImageLike } from '../../src/lib/calibration/measure';
import type { Decoder } from '../../src/lib/benchmark/intake';
import { runPhotoSession } from '../../src/lib/benchmark/photoSessionFolder';
import { renderCardPhoto } from './cardPhoto';

const ROOT = resolve(__dirname, '../../..');
const decodePng: Decoder = (bytes) => {
  const p = PNG.sync.read(Buffer.from(bytes));
  const image: ImageLike = { width: p.width, height: p.height, data: p.data };
  return { image, warnings: [] };
};

/** The intake's rel.json text for synthetic sessions (normal, back and top capture each, as the protocol asks). */
export function syntheticRel(sessions: number[]): string {
  const plan = planCard();
  const registryText = readFileSync(
    resolve(ROOT, 'data/benchmark/production/pieces.json'),
    'utf8',
  );
  const dir = mkdtempSync(join(tmpdir(), 'cs-photos-'));
  const out = mkdtempSync(join(tmpdir(), 'cs-out-'));
  const sheet = ['file,session,condition'];
  let k = 0;
  for (const s of sessions)
    for (const [c, occ] of [
      ['normal', undefined],
      ['back', 'behind'],
      ['top', 'top'],
    ] as const) {
      const { png } = renderCardPhoto(plan, {
        gradientX: 0.1 + 0.05 * s + 0.01 * k++,
        occluder: occ,
      });
      const name = `IMG_${100 + k}.png`;
      writeFileSync(join(dir, name), png);
      sheet.push(`${name},${s},${c}`);
    }
  writeFileSync(join(dir, 'sheet.csv'), sheet.join('\n'));
  const r = runPhotoSession({
    dir,
    out,
    decode: decodePng,
    extensions: ['.png'],
    registryText,
  });
  return readFileSync(r.relFile, 'utf8');
}
