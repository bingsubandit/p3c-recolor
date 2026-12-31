/**
 * Models coming onto the plate and leaving it: opening, adding, converting a texture, restoring the stored
 * project, splitting and removing. What is still being read is dropped here too.
 *
 * Invariants:
 * - A load is current only while its number in `loadSeq` (opening) or `texSeq` (converting) is; undo, redo and
 *   Clear raise both.
 * - A restore at startup is the first state of the timeline, not a step: it is marked in `installed`. An open
 *   ends one that is still reading; if nothing comes of that open, the restore runs again. Until one of the two is
 *   on the plate the session is not settled and nothing is saved over the stored one.
 * - Adding and completing take turns in `addQueue`, after every open asked for before them. Cancel, undo, redo and
 *   Clear take what is in it out (a read that never ends would hold it): the numbers above keep it from acting.
 * - A model is installed only once the stored setup's table is in effect (`setupRestored`).
 */
import { LoadError } from '../lib/load/job';
import { convertInWorker, readTextured, readThreemf } from '../lib/load/run';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';
import { fetchExample, withGlass, type ExampleModel } from '../lib/examples';
import { createRecordSync } from '../lib/state/persist';
import type { ModelRef, TexParams } from '../lib/undo/modelRef';
import {
  identityColours,
  placedObject,
  sceneAreas,
  sceneColours,
  type PlacedObject,
} from '../lib/scene/scene';
import { apartNote } from '../lib/scene/outline';
import { splitObject } from '../lib/scene/split';
import { isShare, shareOf } from '../lib/scene/share';
import {
  coversModel,
  restoredObject,
  storedFits,
  stem,
} from '../lib/scene/project';
import { joinObject, objectHasEdits, removeObject } from '../lib/scene/join';
import {
  keptFiles,
  modelsIn,
  platesIn,
  type ModelFiles,
  readModel,
  type ReadModel,
} from '../lib/scene/read';
import {
  createProjectHistory,
  emptyDoc,
  type ProjectDoc,
} from '../lib/undo/store';
import type { Token } from '../lib/undo/history';
import { loadPrepared } from '../lib/orient/run';
import * as Sets from '../lib/sets';
import { freshPalette } from '../lib/paletteFresh';
import { deepEqual } from '../lib/undo/equal';
import {
  solve,
  type SeeThroughSlotFn,
  type PaletteState,
} from '../lib/palette';
import { seeMatchOf } from '../lib/sheetOf';
import { addFilesLabel } from '../lib/warnings';
import {
  intake,
  isModelName,
  isReady,
  withCompanions,
  type Given,
  type IntakeError,
} from '../lib/files/intake';
import { takerOf } from '../lib/files/taker';
import { leaf } from '../lib/files/names';
import type { MissingKind } from '../lib/textured/types';
import {
  DEFAULT_CONVERT,
  extOf,
  isSupportedName,
  isTexturedName,
  type InputFile,
  type SourceMesh,
} from '../lib/io';
import {
  DEFAULT_PARAMS,
  type MatchMode,
  type OptimizerParams,
} from '../lib/optimizer';
import {
  FILES_KEY,
  loadProjectFiles,
  type ProjectState,
  type StoredFile,
} from '../lib/state/session';
function latch() {
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  return { released, release };
}
const toFile = (f: StoredFile) => new File([f.data], f.name);
const NOT_A_MODEL = 'Use 3MF, GLB, glTF, OBJ, PLY, FBX or ZIP.';
/** Each file that is neither a model nor a file of one, named. */
const notModels = (files: readonly File[]) =>
  files
    .filter((f) => !isSupportedName(f.name))
    .map((f) => `${leaf(f.name)} is not a model`);
export const tick = () => new Promise<void>((r) => setTimeout(r, 30));

/** A message about a file that could not be taken. */
export interface Problem {
  text: string;
  /** the raw reason, folded away */
  detail?: string;
  /** offer the file picker */
  openAnother: boolean;
  /** or a picker for the files the model lacks, which tries again with them */
  addFiles?: {
    label: string;
    kinds: readonly MissingKind[];
    /** `lost` names the ZIPs given with them that could not be read */
    take: (files: File[], lost?: IntakeError[]) => void;
  };
}

/** Fresh palette state for a plate, with its recipes solved; see `freshPalette` for what is kept from `keep`. */
export function initPalette(
  objects: readonly PlacedObject[],
  params: OptimizerParams,
  keep?: PaletteState,
  seeThroughSlot?: SeeThroughSlotFn,
  glass?: string,
): PaletteState {
  const base = withGlass(
    freshPalette(sceneColours(objects), keep),
    objects[0],
    glass,
  );
  return {
    ...base,
    recipes: solve(base, sceneAreas(objects), params, {
      force: true,
      seeThroughSlot,
      see: seeMatchOf(objects),
    }).recipes,
  };
}

/**
 * The object `id` with its source replaced by a new conversion of it. Alone it takes the file's own numbers again; of
 * several its colours leave the palette and join it anew (their mixes are left for `solve`).
 */
export function withSource(
  d: Pick<ProjectDoc, 'objects' | 'pal'>,
  id: number,
  source: ModelRef,
  tex: TexParams | undefined,
): Pick<ProjectDoc, 'objects' | 'pal'> {
  const at = d.objects.findIndex((o) => o.id === id);
  if (at < 0) return d;
  const next = {
    ...d.objects[at],
    source,
    tex,
    colours: identityColours(source.loaded),
  };
  if (d.objects.length === 1) return { objects: [next], pal: d.pal };
  const r = removeObject(d.objects, d.pal, id);
  return joinObject(r.objects, r.pal, next, at);
}

export function useOpenModels({
  history,
  fileSync,
  installed,
  seeFn,
  fail,
  setProblem,
  setInfo,
  pendingAddFiles,
  setRotating,
  setPick,
  object,
  source,
  onUndo,
}: {
  history: ReturnType<typeof createProjectHistory>;
  fileSync: ReturnType<typeof createRecordSync>;
  /** the document a load, an undo or a redo installed */
  installed: RefObject<ProjectDoc | null>;
  seeFn: SeeThroughSlotFn;
  fail: (
    text: string,
    detail?: string,
    openAnother?: boolean,
    addFiles?: Problem['addFiles'],
  ) => void;
  setProblem: (problem: Problem | null) => void;
  setInfo: (
    text: string | null,
    o?: { sticky?: boolean; warn?: boolean; undo?: () => void },
  ) => void;
  /** what the message now shown asks for */
  pendingAddFiles: Problem['addFiles'];
  setRotating: (rotating: boolean) => void;
  setPick: (pick: { id: number; filter: boolean } | null) => void;
  /** the object the texture controls act on */
  object: PlacedObject | null;
  /** the textured source those controls convert again */
  source: SourceMesh | null;
  onUndo: () => void;
}) {
  const modelRef = object?.source ?? null;
  // objects being read for the plate
  const [adding, setAdding] = useState(0);
  const addQueue = useRef(Promise.resolve());
  const addAbort = useRef(new AbortController());
  const cancelled = useRef(latch());
  const unlessCancelled = (p: Promise<unknown>) =>
    Promise.race([p, cancelled.current.released]).then(() => {});
  /** What is being added is not wanted: it is aborted and leaves the queue. */
  const dropAdds = () => {
    addAbort.current.abort();
    addAbort.current = new AbortController();
    cancelled.current.release();
    cancelled.current = latch();
  };
  /** stored project state applied by the next setLoaded (restore on load) */
  const restoreRef = useRef<ProjectState | null>(null);
  const [busy, setBusy] = useState(false);
  const [tex, setTex] = useState<TexParams>({
    sizeMm: DEFAULT_CONVERT.sizeMm,
    paletteSize: DEFAULT_CONVERT.paletteSize,
  });
  const [processing, setProcessing] = useState(false);
  const texSeq = useRef(0);
  // the conversion running in the worker; a new one, another model or undo ends it
  const converting = useRef<AbortController | null>(null);
  const cancelConversion = useCallback(() => converting.current?.abort(), []);
  const convert = useCallback(
    (src: SourceMesh, p: TexParams, mode: MatchMode | undefined) => {
      cancelConversion();
      converting.current = new AbortController();
      return convertInWorker(src, p, mode, converting.current.signal);
    },
    [cancelConversion],
  );
  /** counts opens: an undo, a redo or a Clear while a file is still loading drops that load */
  const loadSeq = useRef(0);
  /**
   * The texture sliders' undo step. A drag (or a key held down) is one step however many re-reductions it
   * triggers: while the input is held, or a re-reduction is waiting or running, the next result amends the
   * step the first one made. `token` is valid until anything else changes the document.
   */
  const texStep = useRef<{
    token: Token | null;
    held: boolean;
    queued: boolean;
    running: boolean;
  }>({ token: null, held: false, queued: false, running: false });
  const settleTexStep = () => {
    const t = texStep.current;
    if (!t.held && !t.queued && !t.running) t.token = null;
  };
  useEffect(() => {
    const release = () => {
      texStep.current.held = false;
      settleTexStep();
    };
    const ev = ['pointerup', 'pointercancel', 'keyup', 'focusout'];
    for (const e of ev) document.addEventListener(e, release);
    return () => {
      for (const e of ev) document.removeEventListener(e, release);
    };
  }, []);
  const holdTex = {
    onPointerDown: () => void (texStep.current.held = true),
    onKeyDown: () => void (texStep.current.held = true),
  };
  /**
   * Install a loaded model with a fresh project document (the stored one on a restore). A normal open is one
   * undo step ("Open model"); a restore at startup and the stub model are the first state, not a step.
   */
  const setLoaded = useCallback(
    (
      ref: ModelRef,
      n: string,
      {
        initial = false,
        tex,
        glass,
      }: { initial?: boolean; tex?: TexParams; glass?: string } = {},
    ) => {
      const saved = restoreRef.current;
      restoreRef.current = null;
      setRotating(false);
      setPick(null);
      const stored = saved?.objects[0];
      let doc: ProjectDoc;
      if (saved && stored && storedFits(saved, stored, ref)) {
        const objects = [restoredObject(stored, ref, tex)];
        // a recipe the stored table can't draw is re-solved by the stale check in useResolve.ts; missing ones solved here
        const complete = Object.values(stored.colours).every(
          (id) => saved.palette.recipes[id],
        );
        doc = {
          objects,
          setup: history.state.setup,
          pal: complete
            ? saved.palette
            : {
                ...saved.palette,
                recipes: solve(
                  saved.palette,
                  sceneAreas(objects),
                  saved.params,
                  { seeThroughSlot: seeFn, see: seeMatchOf(objects) },
                ).recipes,
              },
          hidden: saved.hidden,
          params: saved.params,
          selected: [],
          active: saved.active,
        };
      } else {
        const objects = [placedObject(ref, stem(n), { tex })];
        doc = {
          ...emptyDoc(DEFAULT_PARAMS, history.state.setup),
          objects,
          pal: initPalette(objects, DEFAULT_PARAMS, undefined, seeFn, glass),
        };
      }
      if (saved || initial) {
        // these files came from the store: do not write them back
        if (ref.files) fileSync.prime(ref.files, stored?.record ?? FILES_KEY);
        history.reset(doc);
        installed.current = history.state;
      } else history.commit(doc, 'Open model');
    },
    [seeFn, history, fileSync],
  );

  /** Clear, or an open that ends a restore: whatever is still being read or converted is not wanted. */
  const dropLoads = () => {
    cancelConversion();
    dropAdds();
    texSeq.current++;
    loadSeq.current++;
    setBusy(false);
    restoreRef.current = null;
    setProcessing(false);
  };
  // A palette is solved on the table in effect, so a model is installed only once the stored setup's table is:
  // the old spools' table is fetched, and mixes solved before it arrives can be drawn by it too, so nothing
  // would mark them stale.
  const [startup] = useState(() => {
    let done = () => {};
    const restored = new Promise<void>((resolve) => (done = resolve));
    let readDone = () => {};
    const read = new Promise<void>((resolve) => (readDone = resolve));
    return { restored, done, read, readDone };
  });
  /** whether the stored session has been read: before that an open waits */
  const sessionRead = useRef(false);
  /** the stored project while it is not on the plate; `turn` counts its reads and the opens that ended one */
  const restoring = useRef<{
    turn: number;
    again: () => void;
    settle: () => void;
  } | null>(null);
  /** An open ends a restore still reading; returns what to do once the open is over. */
  const endRestore = () => {
    const r = restoring.current;
    if (!r || history.state.objects.length) return;
    const turn = ++r.turn;
    dropLoads();
    return () => {
      if (turn !== r.turn) return;
      if (history.state.objects.length) r.settle();
      else r.again();
    };
  };
  const setupInEffect = useCallback(async () => {
    await startup.restored;
    await Sets.setupSettled();
  }, [startup]);

  const openBytes = useCallback(
    async (
      bytes: ArrayBuffer,
      n: string,
      seq = ++loadSeq.current,
      glass?: string,
    ) => {
      if (seq !== loadSeq.current) return false;
      setBusy(true);
      try {
        const loaded = await readThreemf(bytes, addAbort.current.signal);
        if (seq !== loadSeq.current) return false;
        await loadPrepared(loaded);
        await setupInEffect();
        if (seq !== loadSeq.current) return false;
        setLoaded(
          {
            loaded,
            source: null,
            texInfo: null,
            files: [{ name: n, data: bytes }],
          },
          n,
          { glass },
        );
        return true;
      } catch (e) {
        if (seq !== loadSeq.current) return false;
        restoreRef.current = null;
        fail(`${n} could not be read`, (e as Error).message, true);
        return false;
      } finally {
        if (seq === loadSeq.current) setBusy(false);
      }
    },
    [setLoaded, fail, setupInEffect],
  );

  /** Run palette reduction + painting for a textured source and (re)optimize colors. */
  const runTextured = useCallback(
    async (
      /** the source of a model that is open, or the files of one being opened */
      from: SourceMesh | InputFile[],
      p: TexParams,
      /** a file being opened; else the object of the plate converted again */
      n?: string,
      files?: StoredFile[],
      id?: number,
      /** what was given, to try again with more if the model lacks files */
      retry?: NonNullable<Problem['addFiles']>['take'],
    ) => {
      const seq = ++texSeq.current;
      texStep.current.queued = false;
      texStep.current.running = true;
      setProcessing(true);
      // a file being opened: openFiles cleared the message when it was asked for, and a later one is to stay
      if (n === undefined) setProblem(null);
      await tick(); // let "Processing…" paint before the synchronous work
      try {
        await setupInEffect();
        // a newer open meanwhile: its conversion is not to be ended by this one
        if (seq !== texSeq.current) return;
        // another model starts from the default, a restored one from what it was saved with
        const saved = restoreRef.current;
        const mode =
          (n === undefined
            ? history.state.params.matchMode
            : (saved?.objects[0]?.texMode ?? saved?.params.matchMode)) ??
          'baseline';
        let src: SourceMesh;
        let r: Awaited<ReturnType<typeof convert>>;
        if (Array.isArray(from)) {
          cancelConversion();
          converting.current = new AbortController();
          ({ src, converted: r } = await readTextured(
            from,
            p,
            mode,
            converting.current.signal,
          ));
        } else {
          src = from;
          r = await convert(src, p, mode);
        }
        if (seq !== texSeq.current) return;
        await loadPrepared(r.model);
        if (seq !== texSeq.current) return;
        const ref: ModelRef = {
          loaded: r.model,
          source: src,
          texMode: mode,
          texInfo: {
            leaves: r.stats.leaves,
            tris: r.stats.sourceTris,
            warnings: src.warnings,
          },
          files:
            (files &&
              (Array.isArray(from) ? keptFiles(from, files, src) : files)) ??
            history.state.objects.find((o) => o.id === id)?.source.files ??
            null,
        };
        if (n !== undefined) setLoaded(ref, n, { tex: p });
        else {
          madeTex.current = p;
          const next = (d: ProjectDoc): ProjectDoc => {
            const r = withSource(d, id!, ref, p);
            return {
              ...d,
              objects: [...r.objects],
              pal:
                r.objects.length === 1
                  ? initPalette(r.objects, d.params, d.pal, seeFn)
                  : {
                      ...r.pal,
                      recipes: solve(r.pal, sceneAreas(r.objects), d.params, {
                        seeThroughSlot: seeFn,
                        see: seeMatchOf(r.objects),
                      }).recipes,
                    },
              selected: [],
            };
          };
          const t = texStep.current;
          if (!t.token || !history.amend(t.token, next)) {
            history.commit(next(history.state), 'Change texture colours');
            t.token = history.token();
          }
        }
      } catch (e) {
        const { stage, missing } = e as Partial<LoadError>;
        if (seq === texSeq.current) {
          if (missing && retry)
            fail(`${n} could not be read`, undefined, false, {
              label: addFilesLabel(missing),
              kinds: missing,
              take: retry,
            });
          else
            fail(
              stage === 'read'
                ? `${n} could not be read`
                : 'The model could not be processed',
              (e as Error).message,
              stage === 'read',
            );
        }
      } finally {
        if (seq === texSeq.current) {
          setProcessing(false);
          texStep.current.running = false;
          settleTexStep();
        }
      }
    },
    [setLoaded, history, seeFn, fail, convert, cancelConversion, setupInEffect],
  );

  const addNowRef = useRef<
    (
      given: Given,
      seq: number,
      pending: Problem['addFiles'],
      glass?: string,
      opening?: boolean,
      lost?: IntakeError[],
    ) => Promise<void>
  >(async () => {});

  const openNow = useCallback(
    async (
      given: Given,
      restoring: boolean,
      glass: string | undefined,
      /** the ZIPs that could not be read */
      lost: IntakeError[],
    ) => {
      // before anything here clears the message
      const pending = problemRef.current;
      let files: File[];
      let container: string | undefined;
      /** this open's number, once something of it is read */
      let mine: number | undefined;
      // only a ZIP or a folder is read first: plain files are taken on at once
      if (isReady(given)) files = given;
      else {
        mine = ++loadSeq.current;
        setProblem(null);
        setBusy(true);
        try {
          ({ files, container } = await intake(given, undefined, lost));
        } catch (e) {
          if (mine !== loadSeq.current) return;
          setBusy(false);
          const what = (e as Partial<IntakeError>).what ?? 'The folder';
          fail(`${what} could not be read`, (e as Error).message, true);
          return;
        }
        if (mine !== loadSeq.current) return;
        setBusy(false);
      }
      const ok = files.filter((f) => isSupportedName(f.name));
      const complete = companionsRef.current(ok, pending);
      if (complete) {
        complete.apart(files, lost);
        return;
      }
      const models = modelsIn(ok);
      // something to name beside what opens
      const others = lost.length > 0 || notModels(files).length > 0;
      // no model to open, only files to name: the open project stays as it is
      // loose textures and the like go on to be asked for their model
      if (!models.length && others && (!ok.length || container))
        return addNowRef.current(
          files,
          loadSeq.current,
          undefined,
          undefined,
          true,
          lost,
        );
      if (!ok.length || (container && !models.length)) {
        fail(
          `${container ?? files[0]?.name ?? 'This file'} is not a model`,
          NOT_A_MODEL,
          true,
        );
        return;
      }
      // one number for an open, so that what was asked for while it read stays wanted
      const seq = mine ?? ++loadSeq.current;
      // before the first await: a message about a file given meanwhile is to stay. A restore leaves the message of
      // the open it follows
      if (!restoring) setProblem(null);
      // another model: what is still being converted or restored is not wanted any more
      cancelConversion();
      texSeq.current++;
      texStep.current.running = false;
      setProcessing(false);
      if (!restoring) restoreRef.current = null;
      addAbort.current.abort();
      addAbort.current = new AbortController();
      // several models, or files to name: the add route, onto an empty plate
      if (models.length > 1 || (models.length && others)) {
        setBusy(true);
        try {
          await addNowRef.current(files, seq, undefined, glass, true, lost);
        } finally {
          if (seq === loadSeq.current) setBusy(false);
        }
        return;
      }
      const threemf = ok.find((f) => extOf(f.name) === '3mf');
      if (threemf) {
        const name = leaf(threemf.name);
        setBusy(true);
        let bytes: ArrayBuffer;
        try {
          bytes = await threemf.arrayBuffer();
        } catch (e) {
          if (seq !== loadSeq.current) return;
          setBusy(false);
          fail(`${name} could not be read`, (e as Error).message, true);
          return;
        }
        await openBytes(bytes, name, seq, glass);
        return;
      }
      const main = ok.find((f) => isTexturedName(f.name));
      if (!main) {
        // the read this one replaced does not end it any more
        setBusy(false);
        fail(
          ['Add the model file too', ...notModels(files)].join('. '),
          'Drop the model together with its textures.',
          true,
        );
        return;
      }
      setBusy(true);
      setProcessing(true);
      const name = leaf(main.name);
      // the model first, with what can belong to it: it is what a restore reads again
      const own = [main, ...ok.filter((f) => !isModelName(f.name))];
      try {
        await tick();
        const inputs: InputFile[] = await Promise.all(
          own.map(async (f) => ({
            name: f.name,
            data: new Uint8Array(await f.arrayBuffer()),
          })),
        );
        if (seq !== loadSeq.current) return;
        const p = restoreRef.current?.objects[0]?.tex ?? {
          sizeMm: DEFAULT_CONVERT.sizeMm,
          paletteSize: DEFAULT_CONVERT.paletteSize,
        };
        // the copies to store are made first: reading takes the inputs' buffers
        const stored = inputs.map((f) => ({
          name: f.name,
          data: f.data.slice().buffer,
        }));
        await runTextured(
          inputs,
          p,
          name,
          stored,
          undefined,
          (more, broken = []) =>
            openRef.current(
              intake(more, undefined, broken).then(({ files }) => [
                ...withCompanions(own, files),
                ...files.filter((f) => !isSupportedName(f.name)),
              ]),
              broken,
            ),
        );
      } catch (e) {
        if (seq !== loadSeq.current) return;
        fail(`${name} could not be read`, (e as Error).message, true);
        setProcessing(false);
      } finally {
        if (seq === loadSeq.current) setBusy(false);
      }
    },
    [openBytes, runTextured, fail, cancelConversion],
  );
  const openFiles = useCallback(
    (
      given: Given,
      restoring = false,
      glass?: string,
      lost: IntakeError[] = [],
    ) => {
      // a folder that fails while it waits is reported when its turn comes
      if (given instanceof Promise) given.catch(() => {});
      const run = async () => {
        const over = restoring ? undefined : endRestore();
        try {
          await openNow(given, restoring, glass, lost);
        } finally {
          over?.();
        }
      };
      const open =
        restoring || sessionRead.current
          ? run()
          : (async () => {
              setBusy(true);
              await startup.read;
              setBusy(false);
              await run();
            })();
      // the restore is not waited for by name: what the user opens meanwhile is
      if (!restoring)
        addQueue.current = unlessCancelled(
          Promise.allSettled([addQueue.current, open]),
        );
      return open;
    },
    [openNow, startup],
  );
  const problemRef = useRef<Problem['addFiles']>(undefined);
  problemRef.current = pendingAddFiles;
  const companionsRef = useRef<
    (
      files: File[],
      pending: Problem['addFiles'],
    ) =>
      | {
          apart: (files: File[], lost: IntakeError[]) => void;
          inTurn: (
            files: File[],
            lost: IntakeError[],
            seq: number,
          ) => Promise<void>;
        }
      | undefined
  >(() => undefined);
  const openRef = useRef((_: Given, _lost?: IntakeError[]) => {});
  openRef.current = (given, lost) =>
    void openFiles(given, false, undefined, lost);

  const loadExample = useCallback(
    async ({ file, glass }: ExampleModel) => {
      setProblem(null);
      try {
        await openFiles([await fetchExample(file)], false, glass);
      } catch {
        fail('The example is missing', 'Open your own model instead.', true);
      }
    },
    [openFiles, fail],
  );

  const addExample = async ({ file, glass }: ExampleModel) => {
    setProblem(null);
    try {
      addModels([await fetchExample(file)], glass);
    } catch {
      fail('The example is missing', 'Open your own model instead.', true);
    }
  };

  // Re-run reduction when size / palette size change (debounced). `lastTex` holds the settings the
  // current reduction was made with, so a load doesn't trigger a re-run but the first user change does.
  const lastTex = useRef<{ s: number; p: number } | null>(null);
  const madeTex = useRef<TexParams | null>(null);
  // a model the document brings (a load, an undo) sets the sliders to the settings it was made with
  useEffect(() => {
    const t = (modelRef?.source && object?.tex) || null;
    // the model this run just made: the sliders already hold these (or newer) settings
    if (t && t === madeTex.current) {
      madeTex.current = null;
      return;
    }
    lastTex.current = t ? { s: t.sizeMm, p: t.paletteSize } : null;
    if (t) setTex(t);
  }, [modelRef]);
  useEffect(() => {
    const last = lastTex.current;
    if (!source || !last) return;
    if (last.s === tex.sizeMm && last.p === tex.paletteSize) return;
    lastTex.current = { s: tex.sizeMm, p: tex.paletteSize };
    texStep.current.queued = true;
    const h = setTimeout(
      () => void runTextured(source, tex, undefined, undefined, object?.id),
      350,
    );
    return () => {
      clearTimeout(h);
      texStep.current.queued = false;
    };
  }, [tex.sizeMm, tex.paletteSize]);

  /** A project of several back from the store: every object whose files can still be read. */
  const restoreMany = useCallback(
    async (saved: ProjectState) => {
      const seq = ++loadSeq.current;
      setBusy(true);
      const found: { o: ProjectState['objects'][number]; ref: ModelRef }[] = [];
      const texOf = new Map<number, TexParams>();
      // the shares of a file have one record: it is read once
      const files3mf = new Map<string, Promise<ReadModel | undefined>>();
      const readRecord = async (o: ProjectState['objects'][number]) => {
        const files = await loadProjectFiles(o.record);
        const [m] = files ? modelsIn(files.map(toFile)) : [];
        return (
          m &&
          readModel(m, {
            tex: o.tex ?? undefined,
            mode: o.texMode ?? saved.params.matchMode ?? 'baseline',
            signal: addAbort.current.signal,
          })
        );
      };
      for (const o of saved.objects) {
        try {
          let reading = o.items ? files3mf.get(o.record) : undefined;
          if (!reading) {
            reading = readRecord(o);
            if (o.items) files3mf.set(o.record, reading);
          }
          const read = await reading;
          if (!read) continue;
          const r = o.items
            ? { ...read, ref: shareOf(read.ref, o.items) }
            : read;
          if (!coversModel(saved, o, r.ref)) continue;
          found.push({ o, ref: r.ref });
          if (r.tex) texOf.set(o.id, r.tex);
        } catch (e) {
          if (seq !== loadSeq.current) return;
          fail(`${o.name} could not be read`, (e as Error).message, true);
        }
        if (seq !== loadSeq.current) return;
      }
      setBusy(false);
      if (!found.length) return;
      // the colours of an object that is gone leave with it
      let kept = {
        objects: saved.objects as Pick<PlacedObject, 'id' | 'colours'>[],
        pal: saved.palette,
      };
      for (const { id } of saved.objects)
        if (!found.some((f) => f.o.id === id))
          kept = removeObject(kept.objects, kept.pal, id);
      const restored = found.map(({ o, ref }) =>
        restoredObject(o, ref, texOf.get(o.id)),
      );
      const complete = Object.keys(kept.pal.targets).every(
        (id) => kept.pal.recipes[+id],
      );
      for (const { o, ref } of found)
        if (ref.files) fileSync.prime(ref.files, o.record);
      history.reset({
        objects: restored,
        setup: history.state.setup,
        pal: complete
          ? kept.pal
          : {
              ...kept.pal,
              recipes: solve(kept.pal, sceneAreas(restored), saved.params, {
                seeThroughSlot: seeFn,
                see: seeMatchOf(restored),
              }).recipes,
            },
        hidden: saved.hidden,
        params: saved.params,
        selected: [],
        active: saved.active,
      });
      installed.current = history.state;
    },
    [history, fileSync, fail, seeFn],
  );

  /**
   * Objects onto the plate, one undo step. With `opening`, onto an empty one that replaces the plate: opening several
   * models. A file with several plates, open or added, is split: its arrangement on them is lost. One that cannot be
   * split cannot be joined. A model that cannot be read or joined is named and the others go on.
   */
  const addNow = async (
    given: Given,
    seq: number,
    pending: Problem['addFiles'],
    glass?: string,
    opening = false,
    /** ZIPs already found unreadable */
    lost: IntakeError[] = [],
  ) => {
    // cancelled or replaced while it waited its turn
    if (seq !== loadSeq.current) return;
    let files: File[];
    let container: string | undefined;
    try {
      ({ files, container } = await intake(given, undefined, lost));
    } catch (e) {
      const what = (e as Partial<IntakeError>).what ?? 'The folder';
      fail(`${what} could not be read`, (e as Error).message);
      return;
    }
    const complete = companionsRef.current(files, pending);
    if (complete) return complete.inTurn(files, lost, seq);
    const odd = notModels(files);
    const unread: (ModelFiles & { error: Partial<LoadError> & Error })[] =
      lost.map((error) => ({ name: error.what, files: [], error }));
    const list = modelsIn(files);
    if (!list.length && !odd.length && !unread.length) {
      fail(
        `${container ?? files[0]?.name ?? 'This file'} is not a model`,
        NOT_A_MODEL,
      );
      return;
    }
    // the one that opens alone today goes first: a 3MF, else the first textured model
    if (opening)
      list.sort(
        (a, b) =>
          Number(extOf(b.name) === '3mf') - Number(extOf(a.name) === '3mf'),
      );
    const refused: string[] = [];
    /** one message for all that did not make it */
    const report = () => {
      const names = unread.map((m) => m.name).join(', ');
      const text = [
        ...(names ? [`${names} could not be read`] : []),
        ...refused,
        ...odd,
      ].join('. ');
      if (!text) return;
      const missing = [
        ...new Set(unread.flatMap((m) => m.error.missing ?? [])),
      ];
      if (!missing.length) {
        const detail =
          unread[0]?.error.message ?? (odd.length ? NOT_A_MODEL : undefined);
        fail(text, detail, opening && !joined);
        return;
      }
      const again = [...new Set(unread.flatMap((m) => m.files))];
      fail(text, undefined, false, {
        label: addFilesLabel(missing),
        kinds: missing,
        take: (more, broken) => {
          // a ZIP among them is opened on the way
          const all = [...again, ...more];
          // an open that put nothing on the plate stays an open, as does one Undo has emptied it of
          if ((opening && !joined) || !history.state.objects.length)
            openRef.current(all, broken);
          else addModels(all, undefined, broken);
        },
      });
    };
    /** whether anything went onto the plate */
    let joined = false;
    let file = list[0]?.name;
    try {
      const manyPlates = new Set<ModelRef>();
      /** whether it can go on the plate, noting whether it is split for that */
      const joinable = async (ref: ModelRef, name: string) => {
        const n = isShare(ref.loaded) ? 1 : await platesIn(ref);
        if (n < 2) return true;
        if ((ref.loaded.items?.length ?? 0) < 2) {
          refused.push(`${name} has ${n} plates`);
          return false;
        }
        manyPlates.add(ref);
        return true;
      };
      if (!opening)
        for (const o of history.state.objects)
          if (!(await joinable(o.source, `${o.name}.3mf`))) return report();
      const read: (ReadModel & { name: string })[] = [];
      // a new document has the default parameters, not those of the one it replaces
      const params = opening ? DEFAULT_PARAMS : history.state.params;
      /** the first model that cannot take others: it opens alone if none can */
      let lone: (typeof read)[number] | undefined;
      for (const m of list) {
        file = m.name;
        try {
          const r = await readModel(m, {
            mode: params.matchMode ?? 'baseline',
            signal: addAbort.current.signal,
          });
          const model = { ...r, name: stem(m.name) };
          if (await joinable(r.ref, m.name)) read.push(model);
          else if (opening) lone ??= model;
        } catch (error) {
          if ((error as Error).name === 'AbortError') throw error;
          unread.push({ ...m, error: error as Error });
        }
        if (seq !== loadSeq.current) return;
      }
      if (lone && !read.length) {
        read.push(lone);
        // it is on the plate after all: the first one refused
        refused.shift();
      }
      if (opening) await setupInEffect();
      let d = history.state;
      // the model was closed or replaced meanwhile
      if (seq !== loadSeq.current || (!opening && !d.objects.length)) return;
      if (!read.length) return report();
      if (opening) {
        const { ref, name, tex } = read.shift()!;
        const objects = [placedObject(ref, name, { tex })];
        setRotating(false);
        d = {
          ...emptyDoc(DEFAULT_PARAMS, d.setup),
          objects,
          pal: initPalette(objects, DEFAULT_PARAMS, undefined, seeFn, glass),
        };
      }
      let next = { objects: d.objects, pal: d.pal, hidden: d.hidden };
      const split = (o: PlacedObject) => {
        if (manyPlates.has(o.source)) next = splitObject(next, o.id);
      };
      // a file opened by itself keeps its plates
      if (read.length) d.objects.forEach(split);
      for (const r of read) {
        const object = placedObject(r.ref, r.name, { tex: r.tex });
        next = { ...next, ...joinObject(next.objects, next.pal, object) };
        const added = next.objects[next.objects.length - 1];
        next = { ...next, pal: withGlass(next.pal, added, glass) };
        split(next.objects[next.objects.length - 1]);
      }
      history.commit(
        {
          ...d,
          objects: next.objects,
          hidden: next.hidden,
          pal: {
            ...next.pal,
            recipes: solve(next.pal, sceneAreas(next.objects), d.params, {
              seeThroughSlot: seeFn,
              see: seeMatchOf(next.objects),
            }).recipes,
          },
          selected: [],
        },
        opening ? 'Open model' : 'Add model',
      );
      joined = true;
      setPick(
        opening
          ? null
          : { id: next.objects[next.objects.length - 1].id, filter: false },
      );
      const apart =
        read.length && manyPlates.size ? apartNote(next.objects) : null;
      if (apart) setInfo(apart, { warn: true });
      report();
    } catch (e) {
      if (seq === loadSeq.current && (e as Error).name !== 'AbortError')
        fail(`${file} could not be read`, (e as Error).message);
    }
  };
  addNowRef.current = addNow;
  /** one after the other: each works on what is there when its turn comes */
  const inTurn = (job: (seq: number) => Promise<void>) => {
    const seq = loadSeq.current;
    setProblem(null);
    setAdding((n) => n + 1);
    addQueue.current = addQueue.current
      .then(() => unlessCancelled(job(seq)))
      .finally(() => setAdding((n) => n - 1));
  };
  const addModels = (given: Given, glass?: string, lost?: IntakeError[]) => {
    // before inTurn clears the message
    const pending = problemRef.current;
    inTurn((seq) => addNowRef.current(given, seq, pending, glass, false, lost));
  };

  /**
   * The object read again with more files among its own, one undo step, keeping its place and size. Files that
   * change nothing are kept without a step, for what is added next.
   */
  const readAgain = async (
    id: number,
    files: File[],
    seq: number,
  ): Promise<void> => {
    const was = history.state.objects.find((o) => o.id === id);
    if (!was?.source.files || !was.tex) return;
    const [m] = modelsIn(withCompanions(was.source.files.map(toFile), files));
    const { ref } = await readModel(m, {
      tex: was.tex,
      mode: history.state.params.matchMode ?? 'baseline',
      signal: addAbort.current.signal,
    });
    const d = history.state;
    const now = d.objects.find((o) => o.id === id);
    if (seq !== loadSeq.current || !now) return;
    // converted again meanwhile: once more, on top of that
    if (now.source !== was.source) return readAgain(id, files, seq);
    const withRef = (source: ModelRef) => ({
      ...d,
      objects: d.objects.map((o) => (o.id === id ? { ...o, source } : o)),
    });
    const sameColours =
      deepEqual(now.source.loaded.sourcePalette, ref.loaded.sourcePalette) &&
      now.source.loaded.states.length === ref.loaded.states.length &&
      now.source.loaded.states.every((v, i) => v === ref.loaded.states[i]);
    if (
      sameColours &&
      deepEqual(now.source.source?.missing, ref.source?.missing)
    ) {
      const restored = installed.current === d;
      history.replace(withRef({ ...now.source, files: ref.files }));
      if (restored) installed.current = history.state;
      return;
    }
    // a size or palette change still being made is of the old files
    cancelConversion();
    texSeq.current++;
    texStep.current = { ...texStep.current, queued: false, running: false };
    setProcessing(false);
    if (sameColours) history.commit(withRef(ref), 'Add files');
    else {
      const edited = objectHasEdits(now, d.pal);
      const r = withSource(d, id, ref, was.tex);
      history.commit(
        {
          ...d,
          objects: [...r.objects],
          pal:
            r.objects.length === 1
              ? initPalette(r.objects, d.params, d.pal, seeFn)
              : {
                  ...r.pal,
                  recipes: solve(r.pal, sceneAreas(r.objects), d.params, {
                    seeThroughSlot: seeFn,
                    see: seeMatchOf(r.objects),
                  }).recipes,
                },
          selected: [],
        },
        'Add files',
      );
      if (edited)
        setInfo('Colour edits reset', {
          sticky: true,
          warn: true,
          undo: () => onUndo(),
        });
    }
  };
  /** `readAgain` with what was given, and one message for all of it that could not be read. */
  const completeNow = async (
    id: number,
    more: File[],
    seq: number,
    lost: IntakeError[] = [],
    openAnother = false,
  ) => {
    if (seq !== loadSeq.current) return;
    const was = history.state.objects.find((o) => o.id === id);
    let odd: string[] = [];
    let failed: Error | undefined;
    try {
      const { files } = await intake(more, undefined, lost);
      odd = notModels(files);
      await readAgain(id, files, seq);
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
      failed = e as Error;
    }
    if (seq !== loadSeq.current) return;
    const names = [
      ...(failed && was ? [was.name] : []),
      ...lost.map((e) => e.what),
    ].join(', ');
    const text = [
      ...(names ? [`${names} could not be read`] : []),
      ...odd,
    ].join('. ');
    if (text)
      fail(
        text,
        failed?.message ?? lost[0]?.message ?? NOT_A_MODEL,
        openAnother && !failed,
      );
  };
  const completeRef = useRef(completeNow);
  completeRef.current = completeNow;
  // files of a model dropped or chosen without it do what the "Add ..." button does
  companionsRef.current = (files, pending) => {
    const to = takerOf(
      history.state.objects.map((o) => ({
        id: o.id,
        missing: (o.source.files && o.source.source?.missing) || [],
        wants: o.source.source?.wants ?? [],
        model: o.source.files?.[0]?.name ?? '',
      })),
      files,
      pending?.kinds ?? [],
      object?.id,
    );
    if (to === undefined) return undefined;
    if (to === 'pending') {
      const take = async (files: File[], lost: IntakeError[]) =>
        pending!.take(files, lost);
      return { apart: (f, lost) => void take(f, lost), inTurn: take };
    }
    return {
      apart: (files, lost) =>
        inTurn((seq) => completeRef.current(to, files, seq, lost, true)),
      inTurn: (files, lost, seq) => completeRef.current(to, files, seq, lost),
    };
  };
  // the row that takes the keyboard focus: the first object of a split
  const [focusRow, setFocusRow] = useState<number | null>(null);
  const splitModel = (id: number) => {
    const d = history.state;
    const { ids, ...next } = splitObject(d, id);
    if (!ids.length) return;
    history.commit(
      { ...d, ...next, objects: [...next.objects], selected: [] },
      'Split model',
    );
    setPick(null);
    setFocusRow(ids[0]);
    const apart = apartNote(next.objects);
    if (apart) setInfo(apart, { warn: true });
  };
  const removeModel = (id: number) => {
    const d = history.state;
    const r = removeObject(d.objects, d.pal, id);
    const row = (x: number) => r.rows(x);
    history.commit(
      {
        ...d,
        objects: r.objects,
        pal: {
          ...r.pal,
          recipes: solve(r.pal, sceneAreas(r.objects), d.params, {
            seeThroughSlot: seeFn,
            see: seeMatchOf(r.objects),
          }).recipes,
        },
        hidden: d.hidden.flatMap((x) => row(x) ?? []),
        active: d.active === null ? null : (row(d.active) ?? null),
        selected: [],
      },
      'Remove model',
    );
    setPick(null);
  };

  // a texture re-reduction still running is cancelled by undo or redo: its result belongs to a state that is gone
  const cancelPending = () => {
    cancelConversion();
    dropAdds();
    texSeq.current++;
    loadSeq.current++;
    texStep.current = {
      ...texStep.current,
      token: null,
      queued: false,
      running: false,
    };
    setProcessing(false);
    setBusy(false);
  };
  /** Stop reading a file: the models on the plate stay as they are. */
  const cancelLoading = () => {
    cancelPending();
    restoreRef.current = null;
  };

  const readStored = async (project: ProjectState, current: () => boolean) => {
    if (project.objects.length > 1 || project.objects[0].items)
      return restoreMany(project);
    const files = await loadProjectFiles(project.objects[0].record);
    if (!files || !current()) return;
    restoreRef.current = project;
    await openFiles(files.map(toFile), true);
    if (current()) restoreRef.current = null;
  };
  /**
   * The stored session has been read: restore its project, if any. Resolves once that project, or what the user
   * opened instead, is on the plate.
   */
  const restoreSession = (project: ProjectState | null) => {
    const settled = new Promise<void>((resolve, reject) => {
      if (!project) return resolve();
      const r = {
        turn: 0,
        settle: () => {
          restoring.current = null;
          resolve();
        },
        again: () => {
          const turn = ++r.turn;
          const current = () => turn === r.turn;
          readStored(project, current).then(
            () => {
              if (current()) r.settle();
            },
            (e: unknown) => {
              if (current()) reject(e);
            },
          );
        },
      };
      restoring.current = r;
      r.again();
    });
    // after the read has begun, so that an open waiting for it ends it
    sessionRead.current = true;
    startup.readDone();
    return settled;
  };
  /** Files chosen for an object that lacks some: read in turn, like an added model. */
  const addFilesTo = (id: number, files: File[]) =>
    inTurn((seq) => completeRef.current(id, files, seq));
  return {
    busy,
    processing,
    setProcessing,
    adding,
    tex,
    setTex,
    holdTex,
    texSeq,
    convert,
    setupRestored: startup.done,
    restoreSession,
    setLoaded,
    openFiles,
    addModels,
    addFilesTo,
    loadExample,
    addExample,
    splitModel,
    removeModel,
    focusRow,
    setFocusRow,
    cancelPending,
    cancelLoading,
    dropLoads,
  };
}
