import { createReadStream, existsSync, readdirSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

/** The marking-task photos (tasks.json, clicks, JPEGs of Maia's prints). Kept in the repo, never published. */
export const DEV_MARKING_DIR = fileURLToPath(
  new URL('../data/dev-marking', import.meta.url),
);

const TYPES: Record<string, string> = {
  '.json': 'application/json',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.md': 'text/markdown',
};

/**
 * Serves data/dev-marking at /dev/ in the dev server only (`apply: 'serve'`), so the `?dev` page works locally.
 * Nothing is copied into dist: the folder is outside `public/` and no module imports it.
 */
export function devMarkingServe(): Plugin {
  return {
    name: 'dev-marking-serve',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = (req.url ?? '').split('?')[0];
        const m = /^\/(?:[^/]+\/)?dev\/(.+)$/.exec(url);
        if (!m) return next();
        const file = normalize(join(DEV_MARKING_DIR, decodeURIComponent(m[1])));
        if (
          !file.startsWith(DEV_MARKING_DIR) ||
          !existsSync(file) ||
          !statSync(file).isFile()
        )
          return next();
        res.setHeader(
          'Content-Type',
          TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream',
        );
        createReadStream(file).pipe(res);
      });
    },
  };
}

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)],
  );
}

/**
 * Production guard: the build fails when dist/dev exists or any .jpg/.jpeg/.dng with the name of a dev photo
 * (data/dev-marking/photos) is in dist. Runs after every `vite build`.
 */
export function noDevPhotosInDist(): Plugin {
  let outDir = '';
  return {
    name: 'no-dev-photos-in-dist',
    apply: 'build',
    configResolved(c) {
      outDir = join(c.root, c.build.outDir);
    },
    closeBundle() {
      if (!existsSync(outDir)) return;
      const photos = join(DEV_MARKING_DIR, 'photos');
      const names = new Set(
        existsSync(photos)
          ? readdirSync(photos).map((n) =>
              n.replace(/\.[^.]+$/, '').toLowerCase(),
            )
          : [],
      );
      const bad: string[] = [];
      if (existsSync(join(outDir, 'dev'))) bad.push('dist/dev exists');
      for (const f of walk(outDir)) {
        const m = /^(.*)\.(jpe?g|dng)$/i.exec(f.split('/').pop()!);
        if (m && names.has(m[1].toLowerCase())) bad.push(f);
      }
      if (bad.length)
        throw new Error(
          `dev photos would be published: ${bad.slice(0, 5).join('; ')}`,
        );
    },
  };
}
