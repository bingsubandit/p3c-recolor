import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import {
  droppedFiles,
  intake,
  IntakeError,
  keptPath,
  MAX_ENTRIES,
  MAX_UNPACKED_BYTES,
  withCompanions,
} from './intake';

async function zipOf(files: Record<string, string>, name = 'model.zip') {
  const zip = new JSZip();
  for (const [path, text] of Object.entries(files)) zip.file(path, text);
  return new File(
    [await zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' })],
    name,
  );
}
const names = (files: File[]) => files.map((f) => f.name);
const limits = { bytes: MAX_UNPACKED_BYTES, entries: MAX_ENTRIES };

/** A directory entry as a drop gives it, handing its children out two at a time. */
function dir(name: string, children: unknown[]): unknown {
  return {
    name,
    isDirectory: true,
    createReader() {
      let at = 0;
      return {
        readEntries(done: (b: unknown[]) => void) {
          done(children.slice(at, (at += 2)));
        },
      };
    },
  };
}
const fileEntry = (name: string, text = 'x') => ({
  name,
  isDirectory: false,
  file: (done: (f: File) => void) => done(new File([text], name)),
});
const dropOf = (...entries: unknown[]) =>
  ({
    files: [],
    items: entries.map((e) => ({ kind: 'file', webkitGetAsEntry: () => e })),
  }) as unknown as DataTransfer;

describe('a ZIP', () => {
  it('gives its files by path, fewest folders first, without what the app does not read', async () => {
    const zip = await zipOf({
      'sub/deep/b.obj': 'b',
      'a.obj': 'a',
      'sub/t.png': 't',
      '__MACOSX/a.obj': 'junk',
      '.hidden.png': 'junk',
      'sub/.DS_Store': 'junk',
      'readme.txt': 'junk',
      'inner.zip': 'junk',
    });
    const got = await intake([zip]);
    expect(got.container).toBe('model.zip');
    expect(names(got.files)).toEqual(['a.obj', 'sub/t.png', 'sub/deep/b.obj']);
    expect(await got.files[1].text()).toBe('t');
  });
  it('keeps by name alone a model the app cannot read', async () => {
    const zip = await zipOf({ 'part.STL': 'solid', LICENSE: 'junk' });
    const { files } = await intake([zip]);
    expect(names(files)).toEqual(['part.STL']);
    expect(files[0].size).toBe(0);
  });
  it('that cannot be read is collected and the other files go on', async () => {
    const lost: IntakeError[] = [];
    const got = await intake(
      [new File(['no'], 'x.zip'), await zipOf({ 'a.obj': 'a' })],
      undefined,
      lost,
    );
    expect(names(got.files)).toEqual(['a.obj']);
    expect(lost.map((e) => e.what)).toEqual(['x.zip']);
  });
  it('whose bytes cannot be read is collected by name', async () => {
    const gone = new File(['x'], 'gone.zip');
    gone.arrayBuffer = () => Promise.reject(new Error('NotReadableError'));
    const lost: IntakeError[] = [];
    await intake([gone], undefined, lost);
    expect(lost.map((e) => e.what)).toEqual(['gone.zip']);
  });
  it('keeps no path that leads outside', () => {
    expect(keptPath('../../etc/a.png')).toBeNull();
    expect(keptPath('/a/b.png')).toBe('a/b.png');
    expect(keptPath('C:\\a\\b.png')).toBe('a/b.png');
  });
  it('is refused over the size limit, counted while unpacking, and over the entry limit', async () => {
    const zip = await zipOf({ 'a.obj': 'x'.repeat(100_000) });
    expect(zip.size).toBeLessThan(1000);
    await expect(intake([zip], { ...limits, bytes: 1000 })).rejects.toThrow(
      'Too large',
    );
    const many = await zipOf({ 'a.obj': 'a', 'b.obj': 'b' });
    await expect(intake([many], { ...limits, entries: 1 })).rejects.toThrow(
      'too many',
    );
  });
  it('that is not one is refused by name', async () => {
    await expect(intake([new File(['no'], 'x.zip')])).rejects.toMatchObject({
      what: 'x.zip',
    });
  });
});

describe('a dropped folder', () => {
  it('is read through every batch and folder', async () => {
    const got = await intake(
      droppedFiles(
        dropOf(
          dir('model', [
            fileEntry('a.obj'),
            fileEntry('.DS_Store'),
            fileEntry('notes.txt'),
            dir('__MACOSX', [fileEntry('a.obj')]),
            dir('tex', [fileEntry('1.png'), fileEntry('2.png')]),
          ]),
          fileEntry('loose.mtl'),
        ),
      ),
    );
    expect(got.container).toBe('model');
    expect(names(got.files)).toEqual([
      'loose.mtl',
      'model/a.obj',
      'model/tex/1.png',
      'model/tex/2.png',
    ]);
  });
  it('keeps a file dropped beside it, and its models the app cannot read', async () => {
    const got = await droppedFiles(
      dropOf(dir('model', [fileEntry('a.step')]), fileEntry('loose.txt')),
    );
    expect(names(got)).toEqual(['loose.txt', 'model/a.step']);
  });
  it('holding nothing the app reads stands for itself', async () => {
    const got = await droppedFiles(
      dropOf(dir('docs', [fileEntry('a.txt', 'a')])),
    );
    expect(names(got)).toEqual(['docs']);
  });
  it('is refused over the limits', async () => {
    const drop = dropOf(dir('big', [fileEntry('a.obj', 'x'.repeat(100))]));
    await expect(
      droppedFiles(drop, { ...limits, bytes: 10 }),
    ).rejects.toMatchObject({ what: 'big' });
  });
  it('without a folder the files are given at once', () => {
    const file = new File(['a'], 'a.obj');
    const data = {
      files: [file],
      items: [{ kind: 'file', webkitGetAsEntry: () => fileEntry('a.obj') }],
    } as unknown as DataTransfer;
    expect(droppedFiles(data)).toEqual([file]);
  });
});

describe('withCompanions', () => {
  it('adds what is not a model, a new file in place of one at the same path', () => {
    const f = (name: string, text = '') => new File([text], name);
    const got = withCompanions(
      [f('a.obj'), f('t.png', 'old')],
      [f('a.mtl'), f('b.obj'), f('T.png', 'new'), f('a.txt')],
    );
    expect(names(got)).toEqual(['a.obj', 'a.mtl', 'T.png']);
  });
});
