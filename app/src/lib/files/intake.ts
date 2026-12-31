// What a dropped folder or a ZIP holds, as plain files named by their path inside it.
import JSZip from 'jszip';
import { extOf, isSupportedName, isTexturedName } from '../textured/read';
import { parts } from './names';

/**
 * Most bytes taken out of one ZIP or folder. Assumption: a browser tab has about 2 GB to work with, and a model's
 * bytes are held about three times while it opens (as given, unpacked, and the copy kept for the next start).
 */
export const MAX_UNPACKED_BYTES = 512 * 1024 * 1024;
/** Most entries of one ZIP or folder: far beyond a model with its textures. */
export const MAX_ENTRIES = 5000;

export interface Limits {
  bytes: number;
  entries: number;
}
/** Formats of 3D models the app cannot read: one of these in a ZIP or folder is named, anything else there is not. */
const UNREADABLE_MODELS = [
  'stl',
  'step',
  'stp',
  'dae',
  '3ds',
  'blend',
  'amf',
  'usdz',
];
const unreadable = (name: string) => UNREADABLE_MODELS.includes(extOf(name));

const LIMITS: Limits = {
  bytes: MAX_UNPACKED_BYTES,
  entries: MAX_ENTRIES,
};

/** A ZIP or folder that was not read; `what` is its name. */
export class IntakeError extends Error {
  what: string;
  constructor(what: string, message: string) {
    super(message);
    this.what = what;
  }
}
const tooBig = (what: string) =>
  new IntakeError(what, 'Too large or too many files.');

/**
 * The path to keep a file of a ZIP or folder under; null: neither read by the app nor a model to name. No part can
 * lead outside it. A model the app cannot read is kept by name alone, without its bytes.
 */
export function keptPath(path: string): string | null {
  const p = parts(path);
  if (!p.length || p.some((s) => s.startsWith('.') || s === '__MACOSX'))
    return null;
  const name = p[p.length - 1];
  return isSupportedName(name) || unreadable(name) ? p.join('/') : null;
}

/** Fewest folders first, then by path: the order "the first model" is taken in. */
const byDepth = (a: File, b: File) =>
  a.name.split('/').length - b.name.split('/').length ||
  (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

const isZip = (f: File) => extOf(f.name) === 'zip';

interface Streamed {
  internalStream(type: 'uint8array'): JSZip.JSZipStreamHelper<Uint8Array>;
}

async function unzip(file: File, limits: Limits): Promise<File[]> {
  if (file.size > limits.bytes) throw tooBig(file.name);
  const bytes = await file.arrayBuffer().catch((e: unknown) => {
    throw new IntakeError(file.name, (e as Error).message);
  });
  const zip = await JSZip.loadAsync(bytes).catch(() => {
    throw new IntakeError(file.name, 'Not a readable ZIP.');
  });
  const entries = Object.values(zip.files);
  if (entries.length > limits.entries) throw tooBig(file.name);
  let total = 0;
  const out: File[] = [];
  for (const entry of entries) {
    const path = entry.dir ? null : keptPath(entry.name);
    if (!path) continue;
    if (unreadable(path)) {
      out.push(new File([], path));
      continue;
    }
    // counted while unpacking: the sizes a ZIP states need not be true
    const chunks = await new Promise<Uint8Array<ArrayBuffer>[]>((res, rej) => {
      const got: Uint8Array<ArrayBuffer>[] = [];
      // JSZip's typings leave out its documented internalStream
      const stream = (entry as unknown as Streamed).internalStream(
        'uint8array',
      );
      stream
        .on('data', (c: Uint8Array) => {
          total += c.length;
          if (total > limits.bytes) {
            stream.pause();
            rej(tooBig(file.name));
          } else got.push(c as Uint8Array<ArrayBuffer>);
        })
        .on('error', () =>
          rej(new IntakeError(file.name, 'Not a readable ZIP.')),
        )
        .on('end', () => res(got))
        .resume();
    });
    out.push(new File(chunks, path));
  }
  return out.sort(byDepth);
}

/** Files that were dropped or chosen, or a folder still being read. */
export type Given = File[] | Promise<File[]>;

/** Whether `given` needs no reading first. */
export const isReady = (given: Given): given is File[] =>
  Array.isArray(given) && !given.some(isZip);

/**
 * `given` with every ZIP replaced by its files; `container` names the first ZIP or folder. A ZIP that cannot be read
 * goes into `lost` and the rest go on; without `lost` it throws.
 */
export async function intake(
  given: Given,
  limits = LIMITS,
  lost?: IntakeError[],
): Promise<{ files: File[]; container?: string }> {
  const out: File[] = [];
  let container: string | undefined;
  const files = await given;
  const folders = new Set(
    files
      .filter((f) => !isZip(f) && f.name.includes('/'))
      .map((f) => f.name.split('/')[0]),
  );
  /** what each readable ZIP holds */
  const zips: { name: string; inside: File[] }[] = [];
  for (const f of files) {
    if (isZip(f)) {
      container ??= f.name;
      try {
        zips.push({ name: f.name, inside: await unzip(f, limits) });
      } catch (e) {
        if (!lost) throw e;
        lost.push(e as IntakeError);
      }
    } else {
      if (f.name.includes('/')) container ??= f.name.split('/')[0];
      out.push(f);
    }
  }
  // of several ZIPs or folders, each keeps its files under its own name, so that same names stay apart
  const apart = folders.size + zips.length > 1;
  const taken = new Set(folders);
  for (const { name, inside } of zips) {
    let own = name;
    for (let n = 2; taken.has(own); n++) own = `${name} ${n}`;
    taken.add(own);
    out.push(
      ...(apart
        ? inside.map((f) => new File([f], `${own}/${f.name}`))
        : inside),
    );
  }
  return { files: out, container };
}

export const isModelName = (name: string) =>
  extOf(name) === '3mf' || isTexturedName(name);

/** The files of a model with more added: a new one takes the place of an old one at the same path. */
export function withCompanions(had: File[], more: File[]): File[] {
  const added = more.filter(
    (f) => isSupportedName(f.name) && !isModelName(f.name),
  );
  const names = new Set(added.map((f) => f.name.toLowerCase()));
  return [...had.filter((f) => !names.has(f.name.toLowerCase())), ...added];
}

const fileOf = (entry: FileSystemFileEntry) =>
  new Promise<File>((res, rej) => entry.file(res, rej));
const batchOf = (reader: FileSystemDirectoryReader) =>
  new Promise<FileSystemEntry[]>((res, rej) => reader.readEntries(res, rej));

async function walk(roots: FileSystemEntry[], limits: Limits): Promise<File[]> {
  const name = roots.find((e) => e.isDirectory)!.name;
  const out: File[] = [];
  let seen = 0;
  let total = 0;
  const visit = async (entry: FileSystemEntry, path: string) => {
    if (++seen > limits.entries) throw tooBig(name);
    if (entry.isDirectory) {
      if (entry.name.startsWith('.') || entry.name === '__MACOSX') return;
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      // handed out in batches, until an empty one
      for (let b = await batchOf(reader); b.length; b = await batchOf(reader))
        for (const e of b) await visit(e, `${path}/${e.name}`);
      return;
    }
    // a ZIP beside the model is opened like one dropped by itself; a file dropped itself is kept, to be named
    const kept =
      extOf(entry.name) === 'zip' && !entry.name.startsWith('.')
        ? path
        : (keptPath(path) ?? (path === entry.name ? path : null));
    if (!kept) return;
    if (!isSupportedName(kept) && extOf(kept) !== 'zip') {
      out.push(new File([], kept));
      return;
    }
    const file = await fileOf(entry as FileSystemFileEntry);
    total += file.size;
    if (total > limits.bytes) throw tooBig(name);
    out.push(new File([file], kept));
  };
  for (const e of roots) await visit(e, e.name);
  // nothing in it the app reads: the folder itself is what was given
  return out.length ? out.sort(byDepth) : [new File([], name)];
}

/**
 * The files of a drop. With a folder in it they are read afterwards; the entries have to be taken here, while the
 * drop event lasts.
 */
export function droppedFiles(data: DataTransfer, limits = LIMITS): Given {
  const entries = Array.from(data.items ?? [])
    .filter((i) => i.kind === 'file')
    .map((i) => i.webkitGetAsEntry?.() ?? null)
    .filter((e) => e !== null);
  return entries.some((e) => e.isDirectory)
    ? walk(entries, limits)
    : Array.from(data.files);
}
