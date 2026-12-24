import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Every control and every look comes from the design system (docs/design-system.md). Files not yet migrated are
 * listed with their counts in design-debt.json, which `npm run design:debt` writes: it only ever lowers it.
 */
const APP = join(import.meta.dirname, '../..');
const DEBT = join(APP, 'design-debt.json');

type Kind = 'control' | 'look';
type Debt = Record<string, Partial<Record<Kind, number>>>;
interface Finding {
  kind: Kind;
  line: number;
  what: string;
}

const COMPONENT: Record<string, string> = {
  button: 'Button, IconButton or LinkButton',
  input:
    'TextField, Checkbox, Radio, Segmented, Slider, ColorPicker, FilePicker or FileButton',
  select: 'SelectField',
  textarea: 'TextField (extend it)',
  details: 'Fold, Disclosure or Section',
  summary: 'Fold, Disclosure or Section',
  dialog: 'Dialog or a floating Panel',
};
const ROLES =
  /\b(button|checkbox|switch|slider|radio|radiogroup|menu|menubar|menuitem\w*|tab|tablist|listbox|option|combobox|textbox|spinbutton|searchbox|dialog|alertdialog)\b/;
const LOOK_KEYS =
  /\b(color|background\w*|fontSize|fontWeight|borderRadius|boxShadow|padding\w*|margin\w*|gap)\s*:\s*[^,}\n]*?(#[0-9a-fA-F]{3,8}\b|rgba?\(|\b[1-9]\d*(px|rem)\b|(?<=:\s)[1-9]\d*(?=\s*[,}]))/g;

const blank = (s: string) => s.replace(/[^\n]/g, ' ');
const lineOf = (s: string, at: number) => s.slice(0, at).split('\n').length;

function scanScript(source: string): Finding[] {
  const s = source
    .replace(/\/\*[\s\S]*?\*\//g, blank)
    .replace(/(^|\s)\/\/.*$/gm, blank);
  const found: Finding[] = [];
  const add = (kind: Kind, at: number, what: string) =>
    found.push({ kind, line: lineOf(s, at), what });
  for (const m of s.matchAll(
    /(?:<|createElement\(\s*['"])(button|input|select|textarea|details|summary|dialog)(?=[\s/>'"])/g,
  ))
    add('control', m.index, `<${m[1]}>: use ${COMPONENT[m[1]]}`);
  for (const m of s.matchAll(/\brole=(\{[^}]*\}|"[^"]*"|'[^']*')/g)) {
    const role = ROLES.exec(m[1]);
    if (role)
      add(
        'control',
        m.index,
        `role ${role[1]}: use the component that has it (src/ui)`,
      );
  }
  // click handlers on plain elements are controls in disguise (an opening tag runs to the first `>` that is
  // not part of `=>`)
  for (const m of s.matchAll(
    /<(div|span|li|svg|g|path|circle|rect|p|td|tr|img|i|b)\b(?:=>|[^>])*?\bonClick=/g,
  ))
    add('control', m.index, `onClick on <${m[1]}>: use Button or a component`);
  for (const style of s.matchAll(/style=\{\{[\s\S]*?\}\}/g))
    for (const m of style[0].matchAll(LOOK_KEYS))
      add(
        'look',
        style.index + m.index,
        `inline ${m[1]}: use a class or a component`,
      );
  return found;
}

const SPACING = /^(padding|margin)(-\w+)*$|^(row-|column-)?gap$/;
const CONTROL = /button|input|select|summary|textarea|btn|field|chip|\btab\b/i;
const LITERAL = /(?<![-\w.])-?(?!0(?![.\d]))\d*\.?\d+(px|rem|em)\b/;
const COLOUR =
  /#[0-9a-fA-F]{3,8}\b|\b(rgba?|hsla?|oklch|oklab|color-mix)\(|(?<![-\w])(white|black)(?![-\w])/;

function scanCss(source: string): Finding[] {
  const s = source.replace(/\/\*[\s\S]*?\*\//g, blank);
  const found: Finding[] = [];
  let selector = '';
  for (const m of s.matchAll(
    /([^{};]*)(\{)|([\w-]+)\s*:\s*([^;{}]+)(?=[;}])/g,
  )) {
    if (m[2]) {
      selector = m[1].trim();
      continue;
    }
    const [, , , prop, value] = m;
    const bare = value.replace(/var\(--[\w-]+\)/g, '');
    let what = '';
    if (COLOUR.test(value)) what = 'colour: use a token';
    else if (/^font(-size|-weight)?$/.test(prop) && /\d/.test(bare))
      what = `${prop}: use --fs-* and --fw-*`;
    else if (/radius$/.test(prop) && LITERAL.test(bare))
      what = 'radius: use --r-*';
    else if (prop === 'box-shadow' && LITERAL.test(bare))
      what = 'shadow: use --e-* or --ring';
    else if (SPACING.test(prop) && LITERAL.test(bare))
      what = `${prop}: use --s-*`;
    else if (
      /^(min-)?height$/.test(prop) &&
      CONTROL.test(selector) &&
      LITERAL.test(bare)
    )
      what = 'control height: use --h-* or --tap, or a component size';
    if (what) found.push({ kind: 'look', line: lineOf(s, m.index), what });
  }
  return found;
}

function scan(): Map<string, Finding[]> {
  const out = new Map<string, Finding[]>();
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, e.name);
      const name = relative(APP, path).replaceAll('\\', '/');
      if (e.isDirectory()) {
        if (name !== 'src/ui') walk(path);
        continue;
      }
      if (name === 'src/styles/tokens.css' || /\.test\.tsx?$/.test(name))
        continue;
      const found = name.endsWith('.css')
        ? scanCss(readFileSync(path, 'utf8'))
        : /\.tsx?$/.test(name)
          ? scanScript(readFileSync(path, 'utf8'))
          : [];
      if (found.length) out.set(name, found);
    }
  };
  walk(join(APP, 'src'));
  return out;
}

const count = (f: Finding[] | undefined, kind: Kind) =>
  f?.filter((x) => x.kind === kind).length ?? 0;
const KINDS: Kind[] = ['control', 'look'];

const read = (): Debt | null => {
  try {
    return JSON.parse(readFileSync(DEBT, 'utf8')) as Debt;
  } catch {
    return null;
  }
};

const git = (...args: string[]) =>
  execFileSync('git', args, {
    cwd: APP,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });

/**
 * The list that may not be exceeded: the one of `DESIGN_BASE` (CI: the commit before the push) or of origin/main.
 * A base that cannot be read is an error. A base from before the guard has nothing to compare with.
 */
function baseDebt(
  base = process.env.DESIGN_BASE || 'origin/main',
): Debt | null {
  try {
    git('rev-parse', '--verify', `${base}^{commit}`);
  } catch {
    throw new Error(
      `design guard: the base commit "${base}" cannot be read; fetch it (git fetch origin main) or set DESIGN_BASE`,
    );
  }
  const has = (path: string) =>
    git('ls-tree', '--full-tree', base, path).trim() !== '';
  if (has('app/design-debt.json'))
    return JSON.parse(git('show', `${base}:app/design-debt.json`)) as Debt;
  return has('app/tests/unit/designGuard.test.ts') ? {} : null;
}

function write(found: Map<string, Finding[]>, old: Debt | null) {
  const next: Debt = {};
  for (const file of [...(old ? Object.keys(old) : found.keys())].sort())
    for (const kind of KINDS) {
      const now = count(found.get(file), kind);
      const n = old ? Math.min(old[file]?.[kind] ?? 0, now) : now;
      if (n) (next[file] ??= {})[kind] = n;
    }
  writeFileSync(DEBT, `${JSON.stringify(next, null, 2)}\n`);
}

describe('design system guard', () => {
  const found = scan();
  if (process.env.UPDATE_DESIGN_DEBT) write(found, read());
  const debt = read() ?? {};

  it('no file has more raw controls or hand-written look than listed, and new files have none', () => {
    const over: string[] = [];
    for (const [file, f] of found)
      for (const kind of KINDS)
        if (count(f, kind) > (debt[file]?.[kind] ?? 0))
          over.push(
            `${file}: ${count(f, kind)} ${kind} findings, ${debt[file]?.[kind] ?? 0} allowed\n` +
              f
                .filter((x) => x.kind === kind)
                .map((x) => `  ${file}:${x.line} ${x.what}`)
                .join('\n'),
          );
    expect(
      over.join('\n'),
      'Build screens from src/ui (docs/design-system.md); if a component lacks something, extend it.',
    ).toBe('');
  });

  it('the list is up to date', () => {
    const stale = Object.entries(debt).flatMap(([file, kinds]) =>
      KINDS.filter((k) => (kinds[k] ?? 0) > count(found.get(file), k)).map(
        (k) => `${file} (${k})`,
      ),
    );
    expect(stale, 'run `npm run design:debt` and commit the list').toEqual([]);
  });

  it('the list only shrinks', () => {
    const base = baseDebt();
    if (!base) return;
    const grown = Object.entries(debt).flatMap(([file, kinds]) =>
      KINDS.filter((k) => (kinds[k] ?? 0) > (base[file]?.[k] ?? 0)).map(
        (k) => `${file} (${k})`,
      ),
    );
    expect(grown, 'design-debt.json may not grow').toEqual([]);
  });
});

describe('the guard itself', () => {
  const kinds = (code: string) => scanScript(code).map((f) => f.kind);
  const css = (code: string) => scanCss(code).length;

  it('reports raw controls, role-made ones and clickable plain elements', () => {
    expect(kinds('<button>x</button>')).toEqual(['control']);
    expect(kinds('<input type="file" hidden />')).toEqual(['control']);
    expect(kinds('<div role="button" />')).toEqual(['control']);
    expect(kinds('<li onClick={() => pick(a > b)} />')).toEqual(['control']);
    expect(kinds('<p style={{ fontSize: 13 }} />')).toEqual(['look']);
  });

  it('leaves components, comments and data colours alone', () => {
    expect(kinds('<Button onClick={f}>x</Button>')).toEqual([]);
    expect(kinds('// <button> in a comment\n<div role="group" />')).toEqual([]);
    expect(kinds('<p style={{ background: hex, width: 40 }} />')).toEqual([]);
  });

  it('reports hand-written look in screen CSS, not tokens or layout', () => {
    expect(css('.a { color: #fff; padding: 9px; border-radius: 7px; }')).toBe(
      3,
    );
    expect(
      css('.a { padding: var(--s-2); width: 312px; display: grid; }'),
    ).toBe(0);
  });

  it('fails when the base cannot be read', () => {
    expect(() => baseDebt('no-such-commit')).toThrow(/cannot be read/);
  });
});
