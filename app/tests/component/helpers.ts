import { readFileSync } from 'node:fs';
import { FIXTURE_DIR } from '../helpers';

/** A browser File (jsdom) from a checked-in fixture; `as` overrides the file name (sidecars use base names). */
export function fixtureFile(path: string, as?: string): File {
  const type = path.endsWith('.png') ? 'image/png' : '';
  return new File(
    [new Uint8Array(readFileSync(FIXTURE_DIR + path))],
    as ?? path.split('/').pop()!,
    { type },
  );
}

export const TEXTURED_FILES: Record<string, () => File[]> = {
  glb: () => [fixtureFile('textured_cube.glb')],
  gltf: () => [
    fixtureFile('textured_cube_gltf/cube.gltf'),
    fixtureFile('textured_cube_gltf/cube.bin'),
    fixtureFile('textured_cube_gltf/tex one.png'),
  ],
  obj: () => [
    fixtureFile('textured_cube_obj/cube.obj'),
    fixtureFile('textured_cube_obj/cube.mtl'),
    fixtureFile('textured_cube_obj/tex.png'),
  ],
  fbx: () => [fixtureFile('textured_cube_fbx/cube.fbx')],
  ply: () => [fixtureFile('cube_vertex_colors.ply')],
};

/** Capture downloads made through lib/download (anchor + object URL path). */
export function captureDownloads() {
  const blobs = new Map<string, Blob>();
  let n = 0;
  (URL as unknown as { createObjectURL: (b: Blob) => string }).createObjectURL =
    (b: Blob) => {
      const u = `blob:test/${n++}`;
      blobs.set(u, b);
      return u;
    };
  // jsdom has no blob: fetching; the GLB reader fetches the blob URLs three.js creates for embedded images
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (u: unknown, init?: unknown) => {
    const b = blobs.get(String(u));
    if (b) return { ok: true, arrayBuffer: () => b.arrayBuffer() } as Response;
    return realFetch(u as string, init as RequestInit);
  }) as typeof fetch;
  (URL as unknown as { revokeObjectURL: () => void }).revokeObjectURL =
    () => {};
  const saved: { filename: string; blob: Blob }[] = [];
  const orig = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
    if (this.download)
      saved.push({ filename: this.download, blob: blobs.get(this.href)! });
    else orig.call(this);
  };
  return {
    saved,
    restore() {
      HTMLAnchorElement.prototype.click = orig;
      globalThis.fetch = realFetch;
    },
  };
}

export async function blobBytes(b: Blob): Promise<Uint8Array> {
  return new Uint8Array(await b.arrayBuffer());
}
