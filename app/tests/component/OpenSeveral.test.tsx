// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import JSZip from 'jszip';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { installNodeImageDecoder } from '../../src/lib/textured/nodeImage';
import { makeCubeObj, makePng } from '../../src/lib/textured/testAssets';
import './setup';
import { installFakeIdb } from '../helpers/fakeIdb';

vi.mock('../../src/components/Viewer', () => ({
  Viewer: () => <div data-testid="viewer" />,
}));

import App from '../../src/App';

beforeAll(() => installNodeImageDecoder());
beforeEach(() => {
  window.history.pushState({}, '', '/');
  installFakeIdb();
});

/** An OBJ cube of one colour with its MTL and texture, under the same names whatever the colour. */
const cube = (rgb: [number, number, number]) =>
  makeCubeObj(makePng(8, 8, () => rgb));

async function zipOf(folders: Record<string, ReturnType<typeof cube>>) {
  const zip = new JSZip();
  for (const [dir, files] of Object.entries(folders))
    for (const f of files) zip.file(`${dir}/${f.name}`, f.data);
  return new File(
    [
      (await zip.generateAsync({
        type: 'uint8array',
      })) as Uint8Array<ArrayBuffer>,
    ],
    'two.zip',
  );
}

const painted = () =>
  new File(
    [readFileSync('tests/fixtures/files/painted_cube.3mf')],
    'painted_cube.3mf',
  );

function start() {
  const user = userEvent.setup();
  const { container } = render(<App />);
  const give = (...files: File[]) =>
    user.upload(
      container.querySelector(
        'input[type="file"]:not([accept*="json"])',
      ) as HTMLInputElement,
      files,
    );
  const objects = () =>
    screen.queryByRole('list', { name: 'Objects' })
      ? within(screen.getByRole('list', { name: 'Objects' })).getAllByRole(
          'listitem',
        ).length
      : 0;
  const colours = () =>
    [...container.querySelectorAll('.palette .row [role="img"]')].map((e) =>
      e.getAttribute('aria-label'),
    );
  const undo = () => screen.getByRole('button', { name: 'Undo' });
  return { user, give, objects, colours, undo, container };
}

describe('several models opened at once', () => {
  it('all open from a ZIP, each with the files of its folder, in one step', async () => {
    const app = start();
    await app.give(await zipOf({ a: cube([255, 0, 0]), b: cube([0, 0, 255]) }));
    await waitFor(() => expect(app.objects()).toBe(2));
    expect(app.colours().join()).toMatch(/#ff0000/i);
    expect(app.colours().join()).toMatch(/#0000ff/i);
    expect(screen.queryByRole('button', { name: /^Warning:/ })).toBeNull();
    expect(app.undo().getAttribute('data-step')).toBe('Open model');
    await app.user.click(app.undo());
    expect(app.objects()).toBe(0);
    expect(app.container.querySelectorAll('.palette .row')).toHaveLength(0);
  });

  it('names those that fail and opens the others', async () => {
    const app = start();
    const [obj, mtl, tex] = cube([255, 0, 0]).map(
      (f) => new File([f.data as Uint8Array<ArrayBuffer>], f.name),
    );
    await app.give(
      new File(['not a zip'], 'bad.3mf'),
      painted(),
      obj,
      mtl,
      tex,
      new File(['nothing'], 'empty.obj'),
    );
    await waitFor(() => expect(app.objects()).toBe(2));
    expect(
      screen.getByText('bad.3mf, empty.obj could not be read'),
    ).toBeInTheDocument();
  });
});
