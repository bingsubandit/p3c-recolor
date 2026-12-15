import { createHash, randomBytes } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  DEV_MARKING_DIR,
  devFileFor,
  devMarkingServe,
  devPhotosIn,
  noDevPhotosInDist,
} from '../../devMarking';

const APP = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

let tmp: string;
let dev: string;
let dist: string;
// a fake photo: the JPEG start marker, then 12 kB of random bytes (distinctive in the middle)
const photo = () =>
  Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), randomBytes(12000)]);
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'devguard-'));
  dev = join(tmp, 'dev-marking');
  dist = join(tmp, 'dist');
  mkdirSync(join(dev, 'photos'), { recursive: true });
  mkdirSync(dist);
  writeFileSync(join(dist, 'index.html'), '<html>app</html>');
});
afterEach(() => rmSync(tmp, { recursive: true, force: true }));

describe('dev photos in dist are found by content, not by name', () => {
  it('a clean dist passes', () => {
    writeFileSync(join(dev, 'photos', 'APC_1.jpg'), photo());
    expect(devPhotosIn(dist, dev)).toEqual([]);
  });
  it('a renamed copy (same bytes, another name and extension) is found by its hash', () => {
    const p = photo();
    writeFileSync(join(dev, 'photos', 'APC_1.jpg'), p);
    writeFileSync(join(dist, 'logo.bin'), p);
    expect(devPhotosIn(dist, dev).join()).toMatch(/logo\.bin is a dev photo/);
  });
  it('a photo kept as an LFS pointer is compared by its oid (the SHA-256 of the content)', () => {
    const p = photo();
    const oid = createHash('sha256').update(p).digest('hex');
    writeFileSync(
      join(dev, 'photos', 'APC_1.jpg'),
      `version https://git-lfs.github.com/spec/v1\noid sha256:${oid}\nsize ${p.length}\n`,
    );
    writeFileSync(join(dist, 'x.dat'), p);
    expect(devPhotosIn(dist, dev).join()).toMatch(/x\.dat is a dev photo/);
  });
  it('a photo inlined as base64 into the page is found by a fragment of it', () => {
    const p = photo();
    writeFileSync(join(dev, 'photos', 'APC_1.jpg'), p);
    writeFileSync(
      join(dist, 'index.html'),
      `<img src="data:image/png;base64,${p.toString('base64')}">`,
    );
    expect(devPhotosIn(dist, dev).join()).toMatch(/piece of a dev photo/);
  });
  it('a base64 JPEG in the page is found even when the photos are not present to take fragments from', () => {
    writeFileSync(
      join(dist, 'index.html'),
      `<img src="data:image/jpeg;base64,${photo().toString('base64')}">`,
    );
    expect(devPhotosIn(dist, dev).join()).toMatch(/inlined JPEG/);
  });
  it('dist/dev is refused', () => {
    mkdirSync(join(dist, 'dev'));
    expect(devPhotosIn(dist, dev).join()).toMatch(/dist\/dev exists/);
  });
  it('the build plugin throws on a finding', () => {
    writeFileSync(join(dist, 'a.bin'), photo());
    const plugin = noDevPhotosInDist() as unknown as {
      configResolved: (c: unknown) => void;
      closeBundle: () => void;
    };
    plugin.configResolved({ root: tmp, build: { outDir: 'dist' } });
    // the real data/dev-marking is the reference: a dist file that is no dev photo passes
    expect(() => plugin.closeBundle()).not.toThrow();
    writeFileSync(join(dist, 'b.jpg'), `/9j/${'A'.repeat(3000)}`);
    expect(() => plugin.closeBundle()).toThrow(/dev photos would be published/);
  });
});

describe('the dev server path check is relative, not a string prefix', () => {
  it('serves a file inside the folder and refuses a sibling folder, traversal and directories', () => {
    writeFileSync(join(dev, 'tasks.json'), '{}');
    mkdirSync(join(tmp, 'dev-marking-x'));
    writeFileSync(join(tmp, 'dev-marking-x', 'secret.txt'), 'x');
    expect(devFileFor('tasks.json', dev)).toBe(join(dev, 'tasks.json'));
    // "dev-marking-x/secret.txt" starts with the string "dev-marking": the old prefix test accepted it
    expect(devFileFor('../dev-marking-x/secret.txt', dev)).toBeNull();
    expect(devFileFor('..%2Fdev-marking-x%2Fsecret.txt', dev)).toBeNull();
    expect(devFileFor('../../etc/passwd', dev)).toBeNull();
    expect(devFileFor('photos', dev)).toBeNull();
    expect(devFileFor('%E0%A4%A', dev)).toBeNull();
  });
});

// ---- import graph: nothing that ships can reach data/dev-marking --------------------------------------------------
const walkFiles = (d: string): string[] =>
  readdirSync(d, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? walkFiles(join(d, e.name))
      : /\.(tsx?|mjs|js|cjs)$/.test(e.name)
        ? [join(d, e.name)]
        : [],
  );

/**
 * String literals of a source file (import specifiers, `new URL('..', import.meta.url)`, paths); comments are not
 * code and are skipped. A small lexer (the TypeScript 7 package has no JS API): it knows line and block comments and
 * the three quote kinds; the text of a template literal counts as one literal, `${}` parts included.
 */
function literals(file: string): string[] {
  const src = readFileSync(file, 'utf8');
  const out: string[] = [];
  for (let i = 0; i < src.length;) {
    const c = src[i];
    if (c === '/' && src[i + 1] === '/') {
      while (i < src.length && src[i] !== '\n') i++;
    } else if (c === '/' && src[i + 1] === '*') {
      const e = src.indexOf('*/', i + 2);
      i = e < 0 ? src.length : e + 2;
    } else if (c === "'" || c === '"' || c === '`') {
      let j = i + 1;
      while (j < src.length && src[j] !== c) j += src[j] === '\\' ? 2 : 1;
      out.push(src.slice(i + 1, j));
      i = j + 1;
    } else i++;
  }
  return out;
}

const refersToDev = (file: string): string[] =>
  literals(file).filter((l) => {
    if (/dev-marking/.test(l)) return true;
    if (!l.startsWith('.')) return false;
    // a relative specifier or URL that lands in the folder or in devMarking.ts
    const t = resolve(dirname(file), l.split('?')[0]);
    return (
      !relative(DEV_MARKING_DIR, t).startsWith('..') ||
      /(^|\/)devMarking(\.ts)?$/.test(t)
    );
  });

describe('no shipped module references data/dev-marking', () => {
  it('no module under src does (comments excepted)', () => {
    const hits = walkFiles(join(APP, 'src'))
      .filter((f) => !/\.test\.tsx?$/.test(f))
      .map((f) => [relative(APP, f), refersToDev(f)] as const)
      .filter(([, h]) => h.length);
    expect(hits).toEqual([]);
  });
  it('index.html and public/ hold no reference or copy', () => {
    expect(existsSync(join(APP, 'public', 'dev'))).toBe(false);
    expect(readFileSync(join(APP, 'index.html'), 'utf8')).not.toMatch(
      /dev-marking/,
    );
  });
  it('the vite config reaches the folder only through devMarking.ts, whose serve plugin is dev-server only', () => {
    const cfg = join(APP, 'vite.config.ts');
    const lits = literals(cfg);
    expect(lits.filter((l) => /dev-marking/.test(l))).toEqual([]);
    expect(lits.filter((l) => /devMarking/.test(l))).toEqual([
      './devMarking.ts',
    ]);
    expect((devMarkingServe() as { apply?: unknown }).apply).toBe('serve');
    expect((noDevPhotosInDist() as { apply?: unknown }).apply).toBe('build');
    // the module that serves it is the only one of the app's own root scripts that names the folder
    const roots = readdirSync(APP)
      .filter((f) => /\.(ts|mjs)$/.test(f) && f !== 'devMarking.ts')
      .map((f) => join(APP, f))
      .filter((f) => literals(f).some((l) => /dev-marking/.test(l)));
    expect(roots.map((f) => relative(APP, f))).toEqual([]);
  });
});
