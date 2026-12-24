// cloth1.json made by the real builder from synthetic card photos on a dark background. No real photo is read.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PNG } from 'pngjs';
import { planCard } from '../../src/lib/calibration/card';
import {
  CLOTH1_PHOTOS,
  buildCloth1,
  type Cloth1Options,
} from '../../src/lib/benchmark/cloth1';
import { renderCardPhoto } from './cardPhoto';

const ROOT = resolve(__dirname, '../../..');
export const registryText = () =>
  readFileSync(resolve(ROOT, 'data/benchmark/production/pieces.json'), 'utf8');
export const decodePng: NonNullable<Cloth1Options['decode']> = (bytes) => {
  const p = PNG.sync.read(Buffer.from(bytes));
  return {
    image: { width: p.width, height: p.height, data: p.data },
    warnings: [],
  };
};

/** The rendered photos under the registered names (the bytes are PNG, read with `decodePng`). */
export const clothPhotos = (n = 2) =>
  CLOTH1_PHOTOS.slice(0, n).map((name, i) => ({
    name,
    bytes: new Uint8Array(
      renderCardPhoto(planCard(), {
        background: 0.25,
        gradientX: 0.1 + 0.02 * i,
      }).png,
    ),
  }));

export function syntheticCloth1(): string {
  return JSON.stringify(
    buildCloth1(clothPhotos(), {
      registryText: registryText(),
      decode: decodePng,
    }),
  );
}
