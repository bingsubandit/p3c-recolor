// Node-only image decoding (tests and scripts). Not imported by the app bundle.
import { PNG } from 'pngjs';
import jpeg from 'jpeg-js';
import { setImageDecoder } from './image';

export function installNodeImageDecoder(): void {
  // three's GLTFLoader references `self` (a browser global)
  (globalThis as { self?: unknown }).self ??= globalThis;
  (globalThis as { ProgressEvent?: unknown }).ProgressEvent ??=
    class ProgressEvent extends Event {
      constructor(t: string, o?: object) {
        super(t);
        Object.assign(this, o);
      }
    };
  setImageDecoder(async (bytes, mime) => {
    if (mime === 'image/png') {
      const p = PNG.sync.read(Buffer.from(bytes));
      return { w: p.width, h: p.height, data: p.data };
    }
    if (mime === 'image/jpeg') {
      const j = jpeg.decode(Buffer.from(bytes), {
        useTArray: true,
        formatAsRGBA: true,
      });
      return { w: j.width, h: j.height, data: j.data };
    }
    throw new Error('node decoder supports png/jpeg only, got ' + mime);
  });
}
