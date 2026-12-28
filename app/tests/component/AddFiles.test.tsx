// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import JSZip from 'jszip';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { installNodeImageDecoder } from '../../src/lib/textured/nodeImage';
import {
  makeCubeGltf,
  makeCubeObj,
  makePng,
  layoutColor,
} from '../../src/lib/textured/testAssets';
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

const png = makePng(32, 32, (x, y) => layoutColor(x, y, 32));
const fileOf = (f: { name: string; data: Uint8Array }) =>
  new File([f.data as Uint8Array<ArrayBuffer>], f.name);
const [obj, mtl, tex] = makeCubeObj(png).map(fileOf);

function start() {
  const user = userEvent.setup();
  const r = render(<App />);
  const give = (...files: File[]) =>
    user.upload(
      r.container.querySelector(
        'input[type="file"]:not([accept*="json"])',
      ) as HTMLInputElement,
      files,
    );
  const rows = () => r.container.querySelectorAll('.palette .row').length;
  const undo = () => screen.getByRole('button', { name: 'Undo' });
  return { user, give, rows, undo, ...r };
}
const warning = (name: string) =>
  screen.findByRole('button', { name: `Warning: ${name}` });
const noWarning = () =>
  expect(screen.queryByRole('button', { name: /^Warning:/ })).toBeNull();

/** Press a warning's button; the chooser it opens is the page's one. */
async function press(app: ReturnType<typeof start>, label: string) {
  await app.user.click(await warning(label));
  await app.user.click(screen.getByRole('button', { name: label }));
}

describe('a model that lacks files', () => {
  it('is asked for them by kind, one step each, and undone by one', async () => {
    const app = start();
    await app.give(obj);
    await warning('Add MTL');
    expect(app.rows()).toBe(1);
    expect(screen.queryByText(/cube\.mtl/)).toBeNull();

    await press(app, 'Add MTL');
    await app.give(mtl);
    await warning('Add images');
    expect(app.undo().getAttribute('data-step')).toBe('Add files');

    await press(app, 'Add images');
    await app.give(tex);
    await waitFor(() => expect(app.rows()).toBeGreaterThan(1));
    noWarning();

    await app.user.click(app.undo());
    await warning('Add images');
    expect(app.rows()).toBe(1);
  });

  it('keeps the warning and makes no step for files that do not help', async () => {
    const app = start();
    await app.give(obj);
    await warning('Add MTL');
    await press(app, 'Add MTL');
    await app.give(tex);
    // the export waits while the model is being read again
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /^Export 3MF/ })).toBeEnabled(),
    );
    await warning('Add MTL');
    expect(app.undo().getAttribute('data-step')).toBe('Open model');
    // and the image is kept: the MTL is all that is asked for
    await press(app, 'Add MTL');
    await app.give(mtl);
    await waitFor(() => expect(app.rows()).toBeGreaterThan(1));
    noWarning();
  });

  it('that cannot open offers the button in the failure message', async () => {
    const app = start();
    const [gltf, bin, image] = makeCubeGltf(png, 'gltf').files.map(fileOf);
    await app.give(gltf, image);
    await screen.findByText('cube.gltf could not be read');
    await app.user.click(screen.getByRole('button', { name: 'Add BIN' }));
    await app.give(bin);
    await waitFor(() => expect(app.rows()).toBeGreaterThan(1));
    noWarning();
  });

  it('opens from a ZIP, and a ZIP without a model is refused', async () => {
    const zipOf = async (name: string, files: File[]) => {
      const zip = new JSZip();
      for (const f of files)
        zip.file(`m/${f.name}`, new Uint8Array(await f.arrayBuffer()));
      return new File([await zip.generateAsync({ type: 'arraybuffer' })], name);
    };
    const app = start();
    await app.give(await zipOf('images.zip', [tex]));
    await screen.findByText('images.zip is not a model');
    await app.give(await zipOf('cube.zip', [obj, mtl, tex]));
    await waitFor(() => expect(app.rows()).toBeGreaterThan(1));
    noWarning();
    expect(screen.getAllByText(/cube/).length).toBeGreaterThan(0);
  });
});
