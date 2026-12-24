import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// string form of import.meta.url: jsdom replaces the global URL class, so avoid `new URL` here
export const FIXTURE_DIR =
  join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'files') + '/';

export const fixtureBytes = (name: string): Uint8Array =>
  new Uint8Array(readFileSync(FIXTURE_DIR + name));

/** A fixture file set (main model plus sidecars) as InputFile[] with base names. */
export const fixtureSet = (
  names: string[],
): { name: string; data: Uint8Array }[] =>
  names.map((n) => ({ name: n.split('/').pop()!, data: fixtureBytes(n) }));

export const TEXTURED_SETS: Record<string, string[]> = {
  glb: ['textured_cube.glb'],
  gltf: [
    'textured_cube_gltf/cube.gltf',
    'textured_cube_gltf/cube.bin',
    'textured_cube_gltf/tex one.png',
  ],
  obj: [
    'textured_cube_obj/cube.obj',
    'textured_cube_obj/cube.mtl',
    'textured_cube_obj/tex.png',
  ],
  fbx: ['textured_cube_fbx/cube.fbx'],
  ply: ['cube_vertex_colors.ply'],
};
