// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import JSZip from 'jszip';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { multi3mf, MULTI } from '../helpers/multi3mf';
import { installNodeImageDecoder } from '../../src/lib/textured/nodeImage';
import {
  makeCubeGltf,
  makeCubeObj,
  makePng,
} from '../../src/lib/textured/testAssets';
import './setup';
import { installFakeIdb } from '../helpers/fakeIdb';

vi.mock('../../src/components/Viewer', () => ({
  Viewer: () => <div data-testid="viewer" />,
}));

import App from '../../src/App';
import * as Sets from '../../src/lib/sets';
import * as Session from '../../src/lib/state/session';

/** Several models are read one after the other: more than the default second on a loaded machine. */
const LOAD = { timeout: 5000 };

beforeAll(() => installNodeImageDecoder());
beforeEach(() => {
  window.history.pushState({}, '', '/');
  installFakeIdb();
});
// The session is saved 400 ms after a change, also by an app already unmounted. The next test would restore it,
// which drops what is being opened: wait for the save, then clear it.
afterEach(async () => {
  await new Promise((r) => setTimeout(r, 500));
  localStorage.clear();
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

/** The painted cube with three more plates of its own, which cannot be split: it takes no other model. */
async function plates(name: string) {
  const zip = await JSZip.loadAsync(await painted().arrayBuffer());
  const config = 'Metadata/model_settings.config';
  const plate = '<plate><model_instance></model_instance></plate>';
  zip.file(
    config,
    (await zip.file(config)!.async('string')).replace(
      '</config>',
      `${plate}${plate}${plate}</config>`,
    ),
  );
  return new File(
    [
      (await zip.generateAsync({
        type: 'uint8array',
      })) as Uint8Array<ArrayBuffer>,
    ],
    name,
  );
}

/** A drop of one folder holding `folders`, as a browser hands it over. */
function dropFolder(
  zone: Element,
  folders: Record<string, ReturnType<typeof cube>>,
) {
  const dir = (name: string, children: unknown[]) => ({
    name,
    isDirectory: true,
    createReader: () => {
      let left = children;
      return {
        readEntries: (done: (b: unknown[]) => void) => {
          done(left);
          left = [];
        },
      };
    },
  });
  const root = dir(
    'pack',
    Object.entries(folders).map(([folder, files]) =>
      dir(
        folder,
        files.map((f) => ({
          name: f.name,
          isDirectory: false,
          file: (done: (file: File) => void) =>
            done(new File([f.data as Uint8Array<ArrayBuffer>], f.name)),
        })),
      ),
    ),
  );
  fireEvent.drop(zone, {
    dataTransfer: {
      types: ['Files'],
      files: [],
      items: [{ kind: 'file', webkitGetAsEntry: () => root }],
    },
  });
}

function start() {
  const user = userEvent.setup();
  const { container } = render(<App />);
  const input = () =>
    container.querySelector(
      'input[type="file"]:not([accept*="json"])',
    ) as HTMLInputElement;
  const give = (...files: File[]) => user.upload(input(), files);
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
  return { user, input, give, objects, colours, undo, container };
}

describe('several models opened at once', () => {
  it('all open from a ZIP, each with the files of its folder, in one step', async () => {
    const app = start();
    await app.give(await zipOf({ a: cube([255, 0, 0]), b: cube([0, 0, 255]) }));
    await waitFor(() => expect(app.objects()).toBe(2), LOAD);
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
    await waitFor(() => expect(app.objects()).toBe(2), LOAD);
    expect(
      screen.getByText('bad.3mf, empty.obj could not be read'),
    ).toBeInTheDocument();
  });

  it('all open from a dropped folder, each with the files of its folder', async () => {
    const app = start();
    dropFolder(app.container.querySelector('.ui-empty .zone.drop')!, {
      a: cube([255, 0, 0]),
      b: cube([0, 0, 255]),
    });
    await waitFor(() => expect(app.objects()).toBe(2), LOAD);
    expect(app.colours().join()).toMatch(/#ff0000/i);
    expect(app.colours().join()).toMatch(/#0000ff/i);
    expect(screen.queryByRole('button', { name: /^Warning:/ })).toBeNull();
  });

  it('leaves out a first file that can take no other, by name', async () => {
    const app = start();
    await app.give(
      await plates('vase.3mf'),
      await zipOf({ a: cube([255, 0, 0]), b: cube([0, 0, 255]) }),
    );
    await waitFor(() => expect(app.objects()).toBe(2), LOAD);
    expect(screen.getByText('vase.3mf has 3 plates')).toBeInTheDocument();
  });

  it('opens the first alone when none can take another, and names the rest', async () => {
    const app = start();
    await app.give(await plates('vase.3mf'), await plates('jug.3mf'));
    expect(
      await screen.findByText('jug.3mf has 3 plates', {}, LOAD),
    ).toBeInTheDocument();
    expect(screen.getByTestId('model-name')).toHaveTextContent('vase');
    expect(screen.queryByText(/vase\.3mf has/)).toBeNull();
  });

  const broken = (name: string) => new File(['not a zip'], name);
  const renamed = (name: string) =>
    new File([readFileSync('tests/fixtures/files/painted_cube.3mf')], name);
  const name = () => screen.getByTestId('model-name').textContent?.trim();

  it('a file asked for after Undo emptied the plate opens the model that lacked it', async () => {
    const app = start();
    const files = makeCubeGltf(
      makePng(8, 8, () => [255, 0, 0]),
      'gltf',
    ).files;
    const file = (f: (typeof files)[number]) =>
      new File([f.data as Uint8Array<ArrayBuffer>], f.name);
    const gltf = files.filter((f) => f.name.endsWith('.gltf')).map(file);
    const rest = files.filter((f) => !f.name.endsWith('.gltf')).map(file);
    await app.give(painted(), ...gltf);
    const add = await screen.findByRole('button', { name: /^Add BIN/ }, LOAD);
    await app.user.click(app.undo());
    expect(app.colours()).toEqual([]);
    await app.user.click(add);
    await app.give(...rest);
    await waitFor(() => expect(app.colours().join()).toMatch(/#ff0000/i), LOAD);
    expect(name()).toContain('cube');
  });

  it('a ZIP that cannot be read is named and the files beside it open', async () => {
    const app = start();
    await app.give(
      renamed('good.3mf'),
      broken('broken.zip'),
      renamed('two.3mf'),
    );
    await waitFor(() => expect(app.objects()).toBe(2), LOAD);
    expect(
      screen.getByText('broken.zip could not be read'),
    ).toBeInTheDocument();
  });

  it('Add model goes on past a ZIP that cannot be read', async () => {
    const app = start();
    await app.give(painted());
    await screen.findByTestId('model-name');
    await app.user.click(screen.getByRole('menuitem', { name: 'File' }));
    await app.user.click(screen.getByRole('menuitem', { name: /^Add model/ }));
    await app.give(broken('broken.zip'), renamed('two.3mf'));
    await waitFor(() => expect(app.objects()).toBe(2), LOAD);
    expect(
      screen.getByText('broken.zip could not be read'),
    ).toBeInTheDocument();
  });

  it('names a chosen file that is no model', async () => {
    const app = start();
    // past the picker's accept list, as a drop is
    await userEvent
      .setup({ applyAccept: false })
      .upload(app.input(), [painted(), new File(['x'], 'notes.txt')]);
    expect(
      await screen.findByText('notes.txt is not a model', {}, LOAD),
    ).toBeInTheDocument();
    expect(name()).toBe('painted_cube');
  });

  it('names the models of a ZIP it cannot read, and nothing else in it', async () => {
    const app = start();
    const zip = new JSZip();
    zip.file('cube.3mf', await painted().arrayBuffer());
    zip.file('part.stl', 'solid');
    zip.file('readme.txt', 'x');
    zip.file('LICENSE', 'x');
    await app.give(
      new File(
        [
          (await zip.generateAsync({
            type: 'uint8array',
          })) as Uint8Array<ArrayBuffer>,
        ],
        'pack.zip',
      ),
    );
    expect(
      await screen.findByText('part.stl is not a model', {}, LOAD),
    ).toBeInTheDocument();
    expect(name()).toBe('cube');
  });

  it('keeps the open project when every file fails', async () => {
    const app = start();
    await app.give(painted());
    await screen.findByTestId('model-name');
    const before = app.colours();
    await app.give(broken('a.3mf'), broken('b.3mf'), broken('c.zip'));
    expect(
      await screen.findByText(
        'c.zip, a.3mf, b.3mf could not be read',
        {},
        LOAD,
      ),
    ).toBeInTheDocument();
    expect(name()).toBe('painted_cube');
    expect(app.colours()).toEqual(before);
  });

  it('a second open while the first is still reading takes its place', async () => {
    const app = start();
    await app.give(await zipOf({ a: cube([255, 0, 0]), b: cube([0, 0, 255]) }));
    await app.give(renamed('later.3mf'));
    await waitFor(() => expect(name()).toBe('later'), LOAD);
    await new Promise((r) => setTimeout(r, 1000));
    expect(name()).toBe('later');
    expect(app.objects()).toBe(0);
  });

  it('a file with plates of its own is not split when nothing joins it', async () => {
    const app = start();
    await app.give(
      new File(
        [(await multi3mf(MULTI.plates)) as Uint8Array<ArrayBuffer>],
        'set.3mf',
      ),
      broken('broken.3mf'),
    );
    expect(
      await screen.findByText('broken.3mf could not be read', {}, LOAD),
    ).toBeInTheDocument();
    // three when split
    expect(app.objects()).toBe(1);
  });

  /** A glTF cube apart from the files it needs beside it. */
  function gltfCube() {
    const all = makeCubeGltf(
      makePng(8, 8, () => [255, 0, 0]),
      'gltf',
    ).files.map((f) => new File([f.data as Uint8Array<ArrayBuffer>], f.name));
    const main = all.find((f) => f.name.endsWith('.gltf'))!;
    return { main, rest: all.filter((f) => f !== main) };
  }
  const addButton = () =>
    screen.findByRole('button', { name: /^Add BIN/ }, LOAD);

  it('a file asked for by an open that opened nothing replaces the project', async () => {
    const app = start();
    await app.give(painted());
    await screen.findByTestId('model-name');
    const { main, rest } = gltfCube();
    const zip = new JSZip();
    zip.file(main.name, await main.arrayBuffer());
    zip.file('part.stl', 'solid');
    await app.give(
      new File(
        [
          (await zip.generateAsync({
            type: 'uint8array',
          })) as Uint8Array<ArrayBuffer>,
        ],
        'pack.zip',
      ),
    );
    await app.user.click(await addButton());
    await app.give(...rest);
    await waitFor(() => expect(name()).toBe('cube'), LOAD);
    expect(app.objects()).toBe(0);
  });

  for (const [how, addTo] of [
    ['added', true],
    ['opened', false],
  ] as const)
    it(`takes a ZIP of the files a model ${how} lacks`, async () => {
      const app = start();
      const { main, rest } = gltfCube();
      const zip = new JSZip();
      for (const f of rest) zip.file(f.name, await f.arrayBuffer());
      await app.give(painted());
      await screen.findByTestId('model-name');
      if (addTo) {
        await app.user.click(screen.getByRole('menuitem', { name: 'File' }));
        await app.user.click(
          screen.getByRole('menuitem', { name: /^Add model/ }),
        );
        await app.give(main);
      } else await app.give(main, new File(['not a zip'], 'broken.3mf'));
      await app.user.click(await addButton());
      await app.give(
        new File(
          [
            (await zip.generateAsync({
              type: 'uint8array',
            })) as Uint8Array<ArrayBuffer>,
          ],
          'rest.zip',
        ),
      );
      await waitFor(
        () => expect(app.colours().join()).toMatch(/#ff0000/i),
        LOAD,
      );
      expect(app.objects()).toBe(addTo ? 2 : 0);
    });

  it('asks for the model of loose textures and still names what is none', async () => {
    const app = start();
    await userEvent
      .setup({ applyAccept: false })
      .upload(app.input(), [
        new File(['x'], 'tex.png'),
        new File(['x'], 'notes.txt'),
      ]);
    expect(
      await screen.findByText(
        'Add the model file too. notes.txt is not a model',
      ),
    ).toBeInTheDocument();
  });

  /** `file`, whose bytes come only after `go`. */
  function held(file: File) {
    let go = () => {};
    const gate = new Promise<void>((r) => (go = r));
    const read = file.arrayBuffer.bind(file);
    file.arrayBuffer = async () => {
      await gate;
      return read();
    };
    return { file, go };
  }

  it('a model added while another is opening lands on the new plate', async () => {
    const app = start();
    await app.give(painted());
    await screen.findByTestId('model-name');
    const slow = held(renamed('new.3mf'));
    await app.give(slow.file);
    await app.user.click(screen.getByRole('menuitem', { name: 'File' }));
    await app.user.click(screen.getByRole('menuitem', { name: /^Add model/ }));
    await app.give(renamed('extra.3mf'));
    await new Promise((r) => setTimeout(r, 300));
    slow.go();
    await waitFor(() => expect(app.objects()).toBe(2), LOAD);
    await new Promise((r) => setTimeout(r, 500));
    const list = screen.getByRole('list', { name: 'Objects' });
    expect(list).toHaveTextContent('new');
    expect(list).toHaveTextContent('extra');
    expect(list).not.toHaveTextContent('painted_cube');
  });

  /** A session with the painted cube stored, as a reload finds it. */
  async function storedCube() {
    const first = render(<App />);
    await userEvent.upload(
      first.container.querySelector<HTMLInputElement>(
        'input[type="file"]:not([accept*="json"])',
      )!,
      painted(),
    );
    await screen.findByTestId('model-name', {}, LOAD);
    await new Promise((r) => setTimeout(r, 600));
    first.unmount();
  }
  /** The restore's read of the stored files does not answer, the first `times` it is asked. */
  function unanswered(times = Infinity) {
    const real = Session.loadProjectFiles;
    let n = 0;
    return vi
      .spyOn(Session, 'loadProjectFiles')
      .mockImplementation((record) =>
        n++ < times ? new Promise(() => {}) : real(record),
      );
  }

  it('an open before the stored session is read waits, and says so', async () => {
    let go = () => {};
    const gate = new Promise<void>((r) => (go = r));
    const restore = Sets.restoreSetup;
    const spy = vi.spyOn(Sets, 'restoreSetup').mockImplementation(async () => {
      await gate;
      await restore();
    });
    const app = start();
    await app.give(renamed('mine.3mf'));
    expect(screen.getAllByText('Loading…').length).toBeGreaterThan(0);
    go();
    await waitFor(() => expect(name()).toBe('mine'), LOAD);
    await new Promise((r) => setTimeout(r, 1000));
    expect(name()).toBe('mine');
    spy.mockRestore();
  });

  it('an open ends a restore that is still reading, and Undo gives the empty plate', async () => {
    await storedCube();
    const spy = unanswered();
    const app = start();
    await waitFor(() => expect(spy).toHaveBeenCalled(), LOAD);
    await app.give(renamed('mine.3mf'));
    await waitFor(() => expect(name()).toBe('mine'), LOAD);
    await app.user.click(app.undo());
    expect(app.colours()).toEqual([]);
    spy.mockRestore();
  });

  it('the stored project comes back when the file that ended its restore cannot be opened', async () => {
    await storedCube();
    const spy = unanswered(1);
    const app = start();
    await waitFor(() => expect(spy).toHaveBeenCalled(), LOAD);
    await app.give(broken('bad.3mf'));
    await waitFor(() => expect(name()).toBe('painted_cube'), LOAD);
    expect(screen.getByText('bad.3mf could not be read')).toBeInTheDocument();
    spy.mockRestore();
  });

  it('two ZIPs with the same names inside keep their own files', async () => {
    const app = start();
    const zipAs = async (as: string, rgb: [number, number, number]) => {
      const zip = new JSZip();
      for (const f of cube(rgb)) zip.file(f.name, f.data);
      return new File(
        [
          (await zip.generateAsync({
            type: 'uint8array',
          })) as Uint8Array<ArrayBuffer>,
        ],
        as,
      );
    };
    await app.give(
      await zipAs('red.zip', [255, 0, 0]),
      await zipAs('blue.zip', [0, 0, 255]),
    );
    await waitFor(() => expect(app.objects()).toBe(2), LOAD);
    expect(app.colours().join()).toMatch(/#ff0000/i);
    expect(app.colours().join()).toMatch(/#0000ff/i);
  });

  const zipped = async (files: File[]) => {
    const zip = new JSZip();
    for (const f of files) zip.file(f.name, await f.arrayBuffer());
    return new File(
      [
        (await zip.generateAsync({
          type: 'uint8array',
        })) as Uint8Array<ArrayBuffer>,
      ],
      'rest.zip',
    );
  };

  it('a model opened alone takes a ZIP of the files it lacks', async () => {
    const app = start();
    const { main, rest } = gltfCube();
    await app.give(main);
    await app.user.click(await addButton());
    await app.give(await zipped(rest));
    await waitFor(() => expect(app.colours().join()).toMatch(/#ff0000/i), LOAD);
  });

  it('names both when the files asked for fail beside an unreadable one', async () => {
    const app = start();
    const { main, rest } = gltfCube();
    await app.give(main);
    await app.user.click(await addButton());
    await app.give(
      ...rest.map((f) =>
        f.name.endsWith('.bin') ? new File(['x'], f.name) : f,
      ),
      broken('broken.zip'),
    );
    await new Promise((r) => setTimeout(r, 1500));
    const text = screen.getByText(/could not be read/).textContent;
    expect(text).toContain('broken.zip');
    expect(text).toContain(main.name);
  });
});
