import {
  type CSSProperties,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import './App.css';
import { PalettePanel, type Row } from './components/PalettePanel';
import { Section } from './components/Section';
import { ExportChecklist } from './components/ExportChecklist';
import { buildChecklist } from './lib/exportChecklist';
import { CalibrationDialog } from './components/CalibrationDialog';
import { SwatchPrint, useSwatchPlan } from './components/SwatchPrint';
import { Splitter } from './components/Splitter';
import { PrinterSetup } from './components/PrinterSetup';
import { RebakeBanner } from './components/RebakeBanner';
import { Credits } from './components/Credits';
import { TrustChip } from './components/TrustChip';
import { MenuBar, type MenuDef } from './components/MenuBar';
import { Toolbar } from './components/Toolbar';
import { ViewToggle } from './components/ViewToggle';
import { StatusBar } from './components/StatusBar';
import { EmptyState } from './components/EmptyState';
import { trustState } from './lib/trust';
import {
  calibratedElsewhere,
  printerShortName,
  setNotes,
} from './lib/setNotes';
import { isDebug } from './lib/debug';
import * as Sets from './lib/sets';
import {
  P3C_ID,
  printerComparable,
  colourSlots,
  printerKey,
  templateOf,
} from './lib/printers';
import { maxPaletteColors } from './lib/printers/slots';
import * as Cal from './lib/calibration/store';
import * as Corr from './lib/corrections';
import { saveFile } from './lib/download';
import {
  MAX_CAP,
  buildGroups,
  emptyState,
  groupDe,
  mergeMany,
  setTransparency,
  setRecipe,
  editTarget,
  meanTarget,
  restoreTargets,
  solve,
  summarize,
  surfaceAreas,
  toggleLock,
  setCustomMix,
  resetCustomMix,
  type SeeThroughSlotFn,
  unmerge,
  type PaletteState,
} from './lib/palette';
import { Viewer, type ViewMode } from './components/Viewer';
import {
  FALLBACK_THICKNESS_MM,
  autoThickness,
  resolveSeeThroughSlot,
  cachedSeeThroughColor,
  seeThroughColor,
  seeThroughFilaments,
} from './lib/seeThrough';
import type { RGB } from './lib/color';
import {
  DEFAULT_CONVERT,
  convertSource,
  exportP3C,
  extOf,
  isSupportedName,
  isTexturedName,
  load,
  loadSource,
  usingStub,
  type InputFile,
  type SourceMesh,
} from './lib/io';
import { quickOptics, setHasTranslucent } from './lib/previewOptics';
import { makeStubModel } from './lib/stubModel';
import {
  DEFAULT_PARAMS,
  TABLE_VERSION,
  assignmentFor,
  getTableEpoch,
  hasRecipe,
  mixesBlackWithColour,
  setPrintProcess,
  subscribeTable,
  type OptimizerParams,
} from './lib/optimizer';
import type { ColorAssignment, LoadedModel } from './lib/types';
import { createAutosaver } from './lib/state/autosave';
import {
  PANEL_DEFAULT,
  PANEL_MAX,
  PANEL_MIN,
  clampPanel,
  clearProject,
  loadProjectFiles,
  loadSession,
  saveProjectFiles,
  saveSession,
  type ProjectState,
  type SessionState,
  type StoredFile,
} from './lib/state/session';

const areasOf = (m: LoadedModel) =>
  surfaceAreas(m.positions, m.states, m.usedExtruders[0] ?? 1);

/** Fresh palette state for a model; keeps merge threshold / cap from `keep`. */
function initPalette(
  m: LoadedModel,
  params: OptimizerParams,
  keep?: PaletteState,
  seeThroughSlot?: SeeThroughSlotFn,
): PaletteState {
  const targets: Record<number, string> = {};
  for (const e of m.usedExtruders)
    targets[e] = m.sourcePalette[e - 1] ?? '#808080';
  const base = {
    ...emptyState(m.usedExtruders, targets),
    threshold: keep?.threshold ?? 0,
    cap: keep?.cap ?? null,
    // see-through settings belong to the extruders, so they survive a re-solve
    ...(keep?.transparency ? { transparency: keep.transparency } : {}),
  };
  return {
    ...base,
    recipes: solve(base, areasOf(m), params, { force: true, seeThroughSlot })
      .recipes,
  };
}

const toFile = (f: StoredFile) => new File([f.data], f.name);
const ACCEPT = '.3mf,.glb,.gltf,.bin,.obj,.mtl,.ply,.png,.jpg,.jpeg,.webp,.bmp';
const tick = () => new Promise<void>((r) => setTimeout(r, 30));

interface TexParams {
  sizeMm: number;
  paletteSize: number;
}
interface TexInfo {
  leaves: number;
  tris: number;
  warnings: string[];
}

const REOPT_DEBOUNCE_MS = 300;

export default function App() {
  const [model, setModel] = useState<LoadedModel | null>(null);
  const [name, setName] = useState('model');
  const [pal, setPal] = useState<PaletteState>(() => emptyState([], {}));
  const [selected, setSelected] = useState<number[]>([]);
  const [hidden, setHidden] = useState<number[]>([]);
  const [active, setActive] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [panelWidth, setPanelWidth] = useState(PANEL_DEFAULT);
  // false until the stored session has been applied: nothing is autosaved before that
  const [hydrated, setHydrated] = useState(false);
  /** stored project state applied by the next setLoaded (restore on load) */
  const restoreRef = useRef<ProjectState | null>(null);
  /** the current model's files are in the project store (false for the ?stub model) */
  const hasStoredModel = useRef(false);
  const [info, setInfo] = useState<string | null>(null);
  const corrVersion = useSyncExternalStore(Corr.subscribe, Corr.getVersion);
  const corrFile = useRef<HTMLInputElement>(null);
  const [showCal, setShowCal] = useState(false);
  const [showSwatchCal, setShowSwatchCal] = useState(false);
  const [showChecklist, setShowChecklist] = useState(false);
  const [creditsOpen, setCreditsOpen] = useState(false);
  const [resetTick, setResetTick] = useState(0);
  {
    // the recipes allowed depend on the printer template's layer height and sub-layer mode; set them
    // before the epoch is read so every memo below sees them
    const st = templateOf(Sets.activePrinter()).settings as Record<
      string,
      unknown
    >;
    const first = (v: unknown) => (Array.isArray(v) ? v[0] : v);
    setPrintProcess(
      Number(first(st.layer_height)),
      String(first(st.enable_mixed_color_sublayer) ?? '1') !== '0',
      false,
    );
  }
  // table swaps (calibration) re-render previews like corrections do
  const tableEpoch = useSyncExternalStore(subscribeTable, getTableEpoch);
  // active printer profile / filament set (changes swap the optimizer table)
  useSyncExternalStore(Sets.subscribeSetup, Sets.getSetupVersion);
  const printer = Sets.activePrinter();
  const fset = Sets.activeSet();
  const setupProblems = Sets.setupProblems();
  const calActive = useSyncExternalStore(
    Cal.subscribe,
    () => Cal.currentCalibration() !== null,
  );
  // ?debug shows the controls hidden from the normal UI (model-limit workarounds); their values stay
  // at the defaults otherwise
  const debug = isDebug();
  // printer the calibrations were made on, when it is not this one (older calibrations count as P3C)
  const calibratedOn = printerComparable(printer)
    ? calibratedElsewhere(Sets.calibrationStatus(), printerKey(printer))
    : undefined;
  const notes = useMemo(
    () => setNotes(fset, { calibratedOn }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [fset, calibratedOn],
  );
  const trust = useMemo(
    () =>
      trustState(Sets.calibrationStatus(), {
        otherPrinter: !!calibratedOn,
        calibratedOn: calibratedOn && printerShortName(calibratedOn),
        // an edited set is never reported as calibrated unless it was fitted as a whole
        edited:
          !fset.builtin &&
          (() => {
            const m = Cal.currentCalibration()?.meta;
            return !m || !!m.uncalibrated || !!m.partial;
          })(),
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [fset, calActive, tableEpoch, printer, calibratedOn],
  );
  const [mode, setMode] = useState<ViewMode>('predicted');
  // narrow screens show one of the two side columns at a time
  const [tab, setTab] = useState<'colors' | 'setup'>('colors');
  // transparency preview: the light-model optics (calibrated ones when there are any, else the cheap
  // TD/hex estimate; never the Monte Carlo fallback of currentModel()), on by default when a filament
  // of the set is clearly see-through; the user's choice overrides that
  const optics = useMemo(
    () => (calActive ? Cal.currentModel() : quickOptics(fset)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [fset, calActive, tableEpoch],
  );
  // clear or tinted filament a see-through group prints in (a ref, so callbacks made once see the set)
  const seeSlot: SeeThroughSlotFn = (t) =>
    resolveSeeThroughSlot(t, fset.filaments);
  const seeSlotRef = useRef(seeSlot);
  seeSlotRef.current = seeSlot;
  const seeFn: SeeThroughSlotFn = useCallback((t) => seeSlotRef.current(t), []);
  const [transparencyPick, setTransparencyPick] = useState<boolean | null>(
    null,
  );
  const transparency = transparencyPick ?? setHasTranslucent(fset, optics);
  const [params, setParams] = useState<OptimizerParams>(DEFAULT_PARAMS);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [source, setSource] = useState<SourceMesh | null>(null);
  const [tex, setTex] = useState<TexParams>({
    sizeMm: DEFAULT_CONVERT.sizeMm,
    paletteSize: DEFAULT_CONVERT.paletteSize,
  });
  const [texInfo, setTexInfo] = useState<TexInfo | null>(null);
  const [processing, setProcessing] = useState(false);
  const texSeq = useRef(0);
  const fileInput = useRef<HTMLInputElement>(null);

  const setLoaded = useCallback(
    (m: LoadedModel, n: string) => {
      const saved = restoreRef.current;
      restoreRef.current = null;
      setModel(m);
      setSelected([]);
      const same =
        saved &&
        m.usedExtruders.length === Object.keys(saved.palette.targets).length &&
        m.usedExtruders.every((e) => saved.palette.targets[e] !== undefined);
      if (saved && same) {
        setName(saved.name);
        setParams(saved.params);
        // a recipe the stored table can't draw is re-solved by the stale check below; missing ones solved here
        const complete = m.usedExtruders.every((e) => saved.palette.recipes[e]);
        setPal(
          complete
            ? saved.palette
            : {
                ...saved.palette,
                recipes: solve(saved.palette, areasOf(m), saved.params, {
                  seeThroughSlot: seeFn,
                }).recipes,
              },
        );
        setHidden(saved.hidden);
        setActive(saved.active);
      } else {
        setName(n.replace(/\.\w+$/i, ''));
        setPal(initPalette(m, DEFAULT_PARAMS, undefined, seeFn));
        setParams(DEFAULT_PARAMS);
        setHidden([]);
        setActive(null);
      }
    },
    [seeFn],
  );

  const openBytes = useCallback(
    async (bytes: ArrayBuffer, n: string) => {
      setBusy(true);
      setError(null);
      try {
        setLoaded(await load(bytes), n);
        return true;
      } catch (e) {
        restoreRef.current = null;
        setError(`Could not load model: ${(e as Error).message}`);
        return false;
      } finally {
        setBusy(false);
      }
    },
    [setLoaded],
  );

  /** Run palette reduction + painting for a textured source and (re)optimize colors. */
  const runTextured = useCallback(
    async (src: SourceMesh, p: TexParams, n?: string) => {
      const seq = ++texSeq.current;
      setProcessing(true);
      setError(null);
      await tick(); // let "Processing…" paint before the synchronous work
      try {
        const r = convertSource(src, p);
        if (seq !== texSeq.current) return;
        if (n !== undefined) setLoaded(r.model, n);
        else {
          setModel(r.model);
          setPal((p) => initPalette(r.model, params, p, seeFn));
          setSelected([]);
        }
        setTexInfo({
          leaves: r.stats.leaves,
          tris: r.stats.sourceTris,
          warnings: src.warnings,
        });
      } catch (e) {
        setError(`Could not process model: ${(e as Error).message}`);
      } finally {
        if (seq === texSeq.current) setProcessing(false);
      }
    },
    [setLoaded, params, seeFn],
  );

  const openFiles = useCallback(
    async (files: File[]) => {
      const ok = files.filter((f) => isSupportedName(f.name));
      if (!ok.length) {
        setError(
          'Unsupported file type. Use .3mf, .glb, .gltf, .obj (+ .mtl and texture images) or .ply.',
        );
        return;
      }
      const threemf = ok.find((f) => extOf(f.name) === '3mf');
      if (threemf) {
        setSource(null);
        setTexInfo(null);
        const data = await threemf.arrayBuffer();
        hasStoredModel.current = true; // before the load: its state change schedules the first autosave
        if (await openBytes(data, threemf.name))
          void saveProjectFiles([{ name: threemf.name, data }]);
        return;
      }
      const main = ok.find((f) => isTexturedName(f.name));
      if (!main) {
        setError(
          'Drop the model file (.glb, .gltf, .obj or .ply) together with its texture files.',
        );
        return;
      }
      setBusy(true);
      setProcessing(true);
      setError(null);
      try {
        await tick();
        const inputs: InputFile[] = await Promise.all(
          ok.map(async (f) => ({
            name: f.name,
            data: new Uint8Array(await f.arrayBuffer()),
          })),
        );
        const src = await loadSource(inputs);
        const p = restoreRef.current?.tex ?? {
          sizeMm: DEFAULT_CONVERT.sizeMm,
          paletteSize: DEFAULT_CONVERT.paletteSize,
        };
        setSource(src);
        setTex(p);
        hasStoredModel.current = true;
        void saveProjectFiles(
          inputs.map((f) => ({ name: f.name, data: f.data.slice().buffer })),
        );
        await runTextured(src, p, main.name);
      } catch (e) {
        setError(`Could not load model: ${(e as Error).message}`);
        setProcessing(false);
      } finally {
        setBusy(false);
      }
    },
    [openBytes, runTextured],
  );

  const loadExample = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch(
        import.meta.env.BASE_URL + 'examples/painted_cube.3mf',
      );
      const ct = res.headers.get('content-type') ?? '';
      if (!res.ok || ct.includes('text/html')) throw new Error('not found');
      await openFiles([
        new File([await res.arrayBuffer()], 'painted_cube.3mf'),
      ]);
    } catch {
      setError(
        'No bundled example found (public/examples/painted_cube.3mf). Drop your own .3mf instead.',
      );
    }
  }, [openFiles]);

  // Re-run reduction when size / palette size change (debounced). `lastTex` holds the settings the
  // current reduction was made with, so a load doesn't trigger a re-run but the first user change does.
  const lastTex = useRef<{ s: number; p: number } | null>(null);
  useEffect(() => {
    lastTex.current = source ? { s: tex.sizeMm, p: tex.paletteSize } : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source]);
  useEffect(() => {
    const last = lastTex.current;
    if (!source || !last) return;
    if (last.s === tex.sizeMm && last.p === tex.paletteSize) return;
    lastTex.current = { s: tex.sizeMm, p: tex.paletteSize };
    const h = setTimeout(() => void runTextured(source, tex), 350);
    return () => clearTimeout(h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tex.sizeMm, tex.paletteSize]);

  // Startup: restore the printer setup, then the stored session (view prefs, and the last model with its
  // per-project state). Anything unreadable falls back to a clean start; autosave starts afterwards.
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      await Sets.restoreSetup();
      const stub = new URLSearchParams(location.search).has('stub');
      const sess = loadSession();
      setPanelWidth(sess.prefs.panelWidth);
      setMode(sess.prefs.mode);
      setTransparencyPick(sess.prefs.transparency);
      if (stub) setLoaded(makeStubModel(), 'stub_model.3mf');
      else if (sess.project) {
        const files = await loadProjectFiles();
        if (files) {
          restoreRef.current = sess.project;
          await openFiles(files.map(toFile));
          restoreRef.current = null;
        }
      }
      setHydrated(true);
    })();
  }, [setLoaded, openFiles]);

  /** What gets persisted (see lib/state/session.ts); null project = nothing to restore. */
  const snapshot = (): SessionState => ({
    v: 1,
    prefs: { panelWidth, mode, transparency: transparencyPick },
    project:
      model && hasStoredModel.current
        ? {
            name,
            palette: pal,
            params,
            tex: source ? tex : null,
            hidden,
            active,
          }
        : null,
  });
  const saver = useMemo(() => createAutosaver<SessionState>(saveSession), []);
  useEffect(() => {
    if (hydrated) saver.schedule(snapshot());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    hydrated,
    panelWidth,
    mode,
    transparencyPick,
    model,
    name,
    pal,
    params,
    tex,
    source,
    hidden,
    active,
  ]);
  useEffect(() => {
    const flush = () => void saver.flush();
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', flush);
    };
  }, [saver]);

  // recipes of a previous filament set / table are unknown to the new table: re-solve before rendering them
  const stale = Object.values(pal.recipes).some((r) => !hasRecipe(r));
  useEffect(() => {
    if (stale && model) setPal(initPalette(model, params, pal, seeFn));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stale, model]);

  const areas = useMemo(() => (model ? areasOf(model) : {}), [model]);
  const groups = useMemo(() => buildGroups(pal, areas), [pal, areas]);
  /** the colour of every used extruder in the model, before any edit */
  const modelTargets = useMemo(() => {
    const t: Record<number, string> = {};
    for (const e of model?.usedExtruders ?? [])
      t[e] = model?.sourcePalette[e - 1] ?? '#808080';
    return t;
  }, [model]);

  /** Apply a new palette state and (re)solve the groups that need a recipe. */
  const apply = (next: PaletteState, force = false) =>
    setPal({
      ...next,
      recipes: solve(next, areas, params, { force, seeThroughSlot: seeFn })
        .recipes,
    });
  const reoptimizeAll = () => apply(pal, true);
  // Slider and by-eye corrections re-solve the unlocked colors on their own, once after the user stops
  // changing them. 300 ms: longer than the gap between slider-drag events and key repeats, short enough to feel
  // immediate. The ref makes the timer call the newest closure (latest pal/params).
  const reoptRef = useRef(reoptimizeAll);
  reoptRef.current = reoptimizeAll;
  const [reoptTick, setReoptTick] = useState(0);
  const lastCorrVersion = useRef(corrVersion);
  useEffect(() => {
    if (corrVersion === lastCorrVersion.current) return;
    lastCorrVersion.current = corrVersion;
    setReoptTick((t) => t + 1);
  }, [corrVersion]);
  useEffect(() => {
    if (reoptTick === 0 || !model) return;
    const id = setTimeout(() => reoptRef.current(), REOPT_DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [reoptTick, model]);
  // a background re-bake of the table after a filament change finished: solve the unlocked colours again
  const rebakeDone = useSyncExternalStore(
    Sets.subscribeRebake,
    Sets.getRebakeDone,
  );
  const lastRebake = useRef(rebakeDone);
  useEffect(() => {
    if (rebakeDone === lastRebake.current) return;
    lastRebake.current = rebakeDone;
    if (model) reoptimizeAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rebakeDone]);

  // see-through groups: the slot, thickness and estimated colour of each (undefined slot = stays opaque). The
  // colour is a Monte Carlo estimate (up to a few hundred ms for a thick clear part): it is computed one at a
  // time after the paint (effect below) and read from the cache here; until then `hex` is undefined.
  const [seeTick, setSeeTick] = useState(0);
  const seeData = useMemo(() => {
    const out = new Map<number, NonNullable<Row['seeThrough']>>();
    const pending: (() => void)[] = [];
    if (!model || stale) return { out, pending };
    const candidates = seeThroughFilaments(fset.filaments).map((f) => ({
      slot: f.slot,
      name: f.name,
    }));
    for (const g of groups) {
      const t = pal.transparency?.[g.id];
      if (!t) continue;
      const slot = seeFn(t);
      if (slot === undefined) {
        out.set(g.id, { candidates });
        continue;
      }
      const auto = typeof t.thicknessMm !== 'number';
      const mm = auto
        ? (autoThickness(model, g.members)?.mm ?? FALLBACK_THICKNESS_MM)
        : (t.thicknessMm as number);
      const fil = fset.filaments.find((f) => f.slot === slot);
      const c = cachedSeeThroughColor(t, mm, fil);
      if (!c) pending.push(() => void seeThroughColor(t, mm, fil));
      out.set(g.id, {
        candidates,
        slot,
        thicknessMm: mm,
        auto,
        hex: c?.hex,
        lin: c?.lin,
      });
    }
    return { out, pending };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [model, groups, pal.transparency, fset, stale, seeTick]);
  const seeInfo = seeData.out;
  useEffect(() => {
    if (!seeData.pending.length) return;
    const h = setTimeout(() => {
      seeData.pending[0]();
      setSeeTick((n) => n + 1);
    }, 30);
    return () => clearTimeout(h);
  }, [seeData]);
  const seeColors = useMemo(() => {
    const out: Record<number, RGB> = {};
    for (const g of groups) {
      const lin = seeInfo.get(g.id)?.lin;
      if (lin) for (const e of g.members) out[e] = lin;
    }
    return Object.keys(out).length ? out : undefined;
  }, [groups, seeInfo]);
  const seeExtruders = useMemo(
    () =>
      groups
        .filter((g) => seeInfo.get(g.id)?.slot !== undefined)
        .flatMap((g) => g.members),
    [groups, seeInfo],
  );

  // a changed filament set can change which slot a see-through group takes (or leave it with none): re-solve those
  const seeMismatch = useMemo(() => {
    if (stale) return false;
    return groups.some((g) => {
      const t = pal.transparency?.[g.id];
      const r = pal.recipes[g.id];
      if (!t || !r) return false;
      const slot = seeFn(t);
      const single = r.slots.length === 1 ? r.slots[0] : undefined;
      return slot !== undefined
        ? single !== slot
        : single !== undefined &&
            fset.filaments.some((f) => f.slot === single && f.transparency);
    });
  }, [groups, pal, stale, fset, seeFn]);
  useEffect(() => {
    if (!seeMismatch) return;
    const recipes = { ...pal.recipes };
    for (const g of groups)
      if (pal.transparency?.[g.id])
        for (const e of g.members) delete recipes[e];
    apply({ ...pal, recipes });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seeMismatch]);

  const rowList: Row[] = useMemo(
    () =>
      (stale ? [] : groups).map((g) => {
        const recipe = pal.recipes[g.id];
        const see = seeInfo.get(g.id);
        const printed = see?.slot !== undefined;
        return {
          id: g.id,
          members: g.members,
          area: g.area,
          target: g.target,
          modelTarget: meanTarget(g.members, modelTargets, areas),
          recipe,
          locked: g.locked,
          custom: g.custom,
          kind: g.members.every((e) => model?.groupKinds?.[e] === 'part')
            ? ('part' as const)
            : ('paint' as const),
          transparency: pal.transparency?.[g.id],
          ...(see ? { seeThrough: see } : {}),
          previewHex:
            printed && see.hex
              ? see.hex
              : assignmentFor(g.id, recipe).previewHex,
          // a see-through part is not matched to its painted colour
          de: printed ? 0 : groupDe(g, pal, areas, recipe),
        };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      groups,
      pal,
      areas,
      corrVersion,
      tableEpoch,
      stale,
      model,
      seeInfo,
      modelTargets,
    ],
  );
  const assignments: ColorAssignment[] = useMemo(
    () =>
      stale
        ? []
        : groups
            .flatMap((g) =>
              g.members.map((e) => assignmentFor(e, pal.recipes[e])),
            )
            .sort((a, b) => a.sourceExtruder - b.sourceExtruder),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [groups, pal, corrVersion, tableEpoch, stale],
  );
  const summary = useMemo(
    () => (model && !stale ? summarize(pal, areas, params, seeFn) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      pal,
      areas,
      params.simplicityPenalty,
      model,
      corrVersion,
      tableEpoch,
      stale,
      fset,
    ],
  );
  const swatchColors = useMemo(
    () =>
      rowList.map((r) => ({
        id: r.id,
        members: r.members,
        target: r.target,
        recipe: r.recipe,
        area: r.area,
      })),
    [rowList],
  );
  const swatch = useSwatchPlan(swatchColors, tableEpoch);
  const hiddenExtruders = useMemo(
    () => groups.filter((g) => hidden.includes(g.id)).flatMap((g) => g.members),
    [groups, hidden],
  );
  // hover wins over the sticky selection while the pointer is on a row
  const highlightId = hover ?? active;
  const highlight = useMemo(
    () => groups.find((g) => g.id === highlightId)?.members ?? null,
    [groups, highlightId],
  );
  // merges / unmerges change group ids: drop stored ids that are no longer rows
  useEffect(() => {
    if (!model) return;
    const ids = new Set(groups.map((g) => g.id));
    setHidden((h) =>
      h.every((x) => ids.has(x)) ? h : h.filter((x) => ids.has(x)),
    );
    setActive((a) => (a === null || ids.has(a) ? a : null));
  }, [groups, model]);
  const toggleHidden = (id: number) =>
    setHidden((h) => (h.includes(id) ? h.filter((x) => x !== id) : [...h, id]));
  const [confirmClear, setConfirmClear] = useState(false);
  useEffect(() => {
    if (!confirmClear) return;
    const t = setTimeout(() => setConfirmClear(false), 4000);
    return () => clearTimeout(t);
  }, [confirmClear]);
  const onClearClick = () => {
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    setConfirmClear(false);
    clearModel();
  };
  const clearModel = () => {
    texSeq.current++;
    saver.cancel();
    hasStoredModel.current = false;
    restoreRef.current = null;
    setModel(null);
    setPal(emptyState([], {}));
    setSelected([]);
    setHidden([]);
    setActive(null);
    setHover(null);
    setSource(null);
    setTexInfo(null);
    setProcessing(false);
    setError(null);
    setInfo(null);
    void clearProject();
  };
  const select = (id: number) =>
    setSelected((s) =>
      s.includes(id) ? s.filter((x) => x !== id) : [...s, id],
    );

  // the P3C keeps its file name; other printers are named after the profile
  const exportSuffix =
    printer.builtin || (!printer.template && printer.modelId === P3C_ID)
      ? '_P3C'
      : '_' + printer.name.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '');
  const checklist = useMemo(
    () =>
      showChecklist
        ? buildChecklist({
            filaments: fset.filaments,
            colourSlots: colourSlots(printer),
            physicalSlots: printer.physicalSlots,
            printerName: printer.name,
            settings: templateOf(printer).settings as Record<string, unknown>,
            layers: rowList.map((r) => ({
              id: r.id,
              recipe: r.recipe,
              de: r.de,
              transparency: r.transparency,
              seeThroughSlot: r.seeThrough?.slot,
            })),
            trust,
            notes,
          })
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [showChecklist, fset, printer, rowList, trust, notes],
  );
  const doExport = async () => {
    if (!model) return;
    setShowChecklist(false);
    setError(null);
    try {
      const bytes = await exportP3C(model, assignments, {
        seeThroughExtruders: seeExtruders,
      });
      const r = await saveFile(
        `${name}${exportSuffix}.3mf`,
        bytes,
        'model/3mf',
      );
      if (r.note) setError(r.note);
    } catch (e) {
      const er = e as { message?: string; code?: string };
      setError(
        er.code === 'declined'
          ? 'Export cancelled.'
          : `Export failed: ${er.message ?? String(e)}`,
      );
    }
  };

  const printerLabel = `${printer.name.replace(/^Bambu Lab /, '')}${
    /heads?\b/.test(printer.name) ? '' : ` · ${printer.physicalSlots} heads`
  }`;
  const showPrinter = () => {
    setTab('setup');
    document
      .querySelector('aside.left')
      ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };
  const processSettings = templateOf(printer).settings as Record<
    string,
    unknown
  >;
  const firstOf = (v: unknown) => (Array.isArray(v) ? v[0] : v);
  const layerHeight =
    Number(firstOf(processSettings.layer_height)) || undefined;
  const walls = Number(firstOf(processSettings.wall_loops)) || undefined;
  const canExport = !!model && setupProblems.length === 0 && !stale;
  const menus: MenuDef[] = [
    {
      id: 'file',
      label: 'File',
      items: [
        {
          id: 'open',
          label: 'Open model…',
          icon: 'folder-open',
          onSelect: () => fileInput.current?.click(),
        },
        {
          id: 'export',
          label: 'Export 3MF…',
          icon: 'download',
          disabled: !canExport,
          onSelect: () => setShowChecklist(true),
        },
      ],
    },
    {
      id: 'edit',
      label: 'Edit',
      items: [
        {
          id: 'reopt',
          label: 'Re-optimize all colors',
          icon: 'rotate-ccw',
          disabled: !model,
          onSelect: reoptimizeAll,
        },
      ],
    },
    {
      id: 'view',
      label: 'View',
      items: [
        {
          id: 'painted',
          label: 'Show painted colors',
          checked: mode === 'painted',
          radio: true,
          disabled: !model,
          onSelect: () => setMode('painted'),
        },
        {
          id: 'predicted',
          label: 'Show predicted print',
          checked: mode === 'predicted',
          radio: true,
          disabled: !model,
          onSelect: () => setMode('predicted'),
        },
        { kind: 'sep', id: 's1' },
        {
          id: 'see',
          label: 'See-through parts',
          checked: transparency,
          disabled: !model,
          onSelect: () => setTransparencyPick(!transparency),
        },
        {
          id: 'reset',
          label: 'Reset view',
          icon: 'maximize',
          disabled: !model,
          onSelect: () => setResetTick((t) => t + 1),
        },
      ],
    },
    {
      id: 'printer',
      label: 'Printer',
      items: [
        {
          id: 'setup',
          label: 'Printer and filaments…',
          icon: 'printer',
          onSelect: showPrinter,
        },
      ],
    },
    {
      id: 'calibrate',
      label: 'Calibrate',
      items: [
        {
          id: 'cal',
          label: 'Calibrate for my filaments…',
          icon: 'aperture',
          onSelect: () => setShowCal(true),
        },
      ],
    },
    {
      id: 'help',
      label: 'Help',
      items: [
        {
          id: 'credits',
          label: 'Credits',
          icon: 'info',
          onSelect: () => setCreditsOpen(true),
        },
      ],
    },
  ];
  return (
    <div className="app shell">
      <MenuBar
        menus={menus}
        trailing={
          <>
            {usingStub && <span className="stubnote">stub 3mf I/O</span>}
            {model && (
              <div className="ui-docname modelbar">
                <span className="modelname" title={name}>
                  {name}
                </span>
                <button
                  className="ui-btn ghost"
                  onClick={onClearClick}
                  title="Remove the model and its colors, locks and hidden rows. Printer setup and calibration are kept."
                >
                  {confirmClear ? 'Really clear?' : 'Clear model'}
                </button>
              </div>
            )}
          </>
        }
      />
      <Toolbar
        hasModel={!!model}
        seeThrough={transparency}
        onSeeThrough={setTransparencyPick}
        printerLabel={printerLabel}
        onOpen={() => fileInput.current?.click()}
        onPrinter={showPrinter}
        onCalibrate={() => setShowCal(true)}
        onExport={() => setShowChecklist(true)}
        exportDisabled={!model || setupProblems.length > 0 || stale}
        exportTip={
          setupProblems[0] ??
          (model
            ? `Save ${name}${exportSuffix}.3mf for Bambu Studio with the ${printer.name} profile. Mixed filaments are set up automatically.`
            : 'Open a model first')
        }
      />
      <main
        data-tab={tab}
        style={{ '--panel-w': `${panelWidth}px` } as CSSProperties}
      >
        <div className="tabs" role="tablist" aria-label="Side panels">
          <button
            role="tab"
            aria-selected={tab === 'colors'}
            className={tab === 'colors' ? 'on' : ''}
            onClick={() => setTab('colors')}
          >
            {model ? 'Colors' : 'Start'}
          </button>
          <button
            role="tab"
            aria-selected={tab === 'setup'}
            className={tab === 'setup' ? 'on' : ''}
            onClick={() => setTab('setup')}
          >
            Printer
          </button>
        </div>
        <aside className="left">
          <PrinterSetup />
          <Section
            title="Calibration"
            defaultOpen={!model}
            aside={calActive ? 'custom' : undefined}
          >
            <button className="ghost" onClick={() => setShowCal(true)}>
              Calibrate for my filaments…
            </button>
            <p className="note">
              First-time setup: print a plate of reference mixes, photograph it,
              and refit the color model to your filaments. Existing colors keep
              their recipes; use "Re-optimize all" to apply the new table.
            </p>
          </Section>
        </aside>
        <section className="stage">
          <RebakeBanner />
          {model ? (
            <>
              <Viewer
                model={model}
                mode={mode}
                assignments={assignments}
                optics={optics}
                transparency={transparency}
                seeThrough={seeColors}
                hidden={hiddenExtruders}
                highlight={highlight}
                resetTick={resetTick}
                onPickRegion={(e) => {
                  const g = groups.find((x) => x.members.includes(e));
                  if (g) setActive(g.id);
                }}
              />
              {processing && <div className="processing">Processing…</div>}
              <ViewToggle
                mode={mode}
                onMode={setMode}
                paintedLabel={
                  source
                    ? `Painted (${model.sourcePalette.length} colors)`
                    : 'Painted'
                }
                onResetView={() => setResetTick((t) => t + 1)}
              />
            </>
          ) : (
            <EmptyState
              status={processing ? 'Processing…' : busy ? 'Loading…' : null}
              chips={fset.filaments.map((f, i) => ({
                slot: i + 1,
                name: f.name,
                hex: f.hex,
              }))}
              onOpen={() => fileInput.current?.click()}
              onExample={() => void loadExample()}
              onCalibrate={() => setShowCal(true)}
              onFiles={(fs) => void openFiles(fs)}
            />
          )}
          <input
            ref={fileInput}
            type="file"
            accept={ACCEPT}
            multiple
            hidden
            onChange={(e) => {
              const fs = [...(e.target.files ?? [])];
              if (fs.length) void openFiles(fs);
              e.target.value = '';
            }}
          />
        </section>
        <Splitter
          value={panelWidth}
          min={PANEL_MIN}
          max={PANEL_MAX}
          onChange={(w) => setPanelWidth(clampPanel(w))}
          onReset={() => setPanelWidth(PANEL_DEFAULT)}
        />
        <aside className="right">
          {error && <div className="error">{error}</div>}
          {model ? (
            <>
              <Section
                title="Colors"
                defaultOpen
                aside={
                  summary &&
                  `${groups.length} colors · ${summary.mixedCount} mixes`
                }
              >
                <PalettePanel
                  rows={rowList}
                  params={params}
                  selected={selected}
                  onSelect={select}
                  onPick={(id, recipe) =>
                    setPal(setRecipe(pal, groups, id, recipe))
                  }
                  onTarget={(id, hex) => {
                    const g = groups.find((x) => x.id === id);
                    if (g) apply(editTarget(pal, g.members, hex));
                  }}
                  onResetTarget={(id) => {
                    const g = groups.find((x) => x.id === id);
                    if (g) apply(restoreTargets(pal, g.members, modelTargets));
                  }}
                  onLock={(id) => setPal(toggleLock(pal, groups, id))}
                  mixFilaments={fset.filaments}
                  onCustomMix={(id, recipe) =>
                    setPal(setCustomMix(pal, groups, id, recipe))
                  }
                  onResetMix={(id) => apply(resetCustomMix(pal, groups, id))}
                  hidden={hidden}
                  active={active}
                  onActive={setActive}
                  onHover={setHover}
                  onToggleHidden={toggleHidden}
                  onShowAll={() => setHidden([])}
                  onClearSelection={() => setSelected([])}
                  onMerge={() => {
                    apply(mergeMany(pal, selected));
                    setSelected([]);
                  }}
                  onTransparency={(id, t) => {
                    const r = setTransparency(
                      pal,
                      groups,
                      model.groupKinds,
                      id,
                      t,
                    );
                    if (!r.ok) return;
                    // the group changes between optimised and one single slot: solve it again
                    const g = groups.find((x) => x.members.includes(id));
                    const recipes = { ...r.state.recipes };
                    const was = pal.transparency?.[id]?.kind;
                    if (
                      g &&
                      (!t || !was || seeFn(t) !== seeFn(pal.transparency![id]))
                    )
                      for (const e of g.members) delete recipes[e];
                    apply({ ...r.state, recipes });
                  }}
                  onUnmerge={(id) => {
                    setSelected([]);
                    setPal(unmerge(pal, groups, id));
                  }}
                />
                <p className="note">
                  Hover a layer to find it on the print, or click a region on
                  the model to jump to its layer. Open a layer for alternatives
                  and "After printing". Tick two or more layers to merge them.
                  The eye hides a color in the viewer; the lock keeps
                  Re-optimize away from it.
                </p>
              </Section>
              {source && (
                <Section title="Textured model" defaultOpen>
                  <div className="controls">
                    <label>
                      Size (longest side, mm)
                      <input
                        type="number"
                        min={5}
                        max={250}
                        step={1}
                        value={tex.sizeMm}
                        onChange={(e) => {
                          const v = +e.target.value;
                          if (v >= 5 && v <= 250) setTex({ ...tex, sizeMm: v });
                        }}
                      />
                    </label>
                    <label>
                      Palette colors: <b>{tex.paletteSize}</b>
                      <input
                        type="range"
                        min={2}
                        max={maxPaletteColors(printer.physicalSlots)}
                        step={1}
                        value={tex.paletteSize}
                        onChange={(e) =>
                          setTex({ ...tex, paletteSize: +e.target.value })
                        }
                      />
                    </label>
                    {texInfo && (
                      <p className="note">
                        {texInfo.tris.toLocaleString()} triangles,{' '}
                        {texInfo.leaves.toLocaleString()} painted facets
                        {processing ? ' (updating…)' : ''}
                      </p>
                    )}
                    {texInfo?.warnings.map((w, i) => (
                      <p key={i} className="note">
                        {w}
                      </p>
                    ))}
                  </div>
                </Section>
              )}
              <Section title="Optimizer">
                <div className="controls">
                  <label>
                    <span className="two">
                      <span>Fewer filament switches</span>
                      <span>Closer color</span>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={6}
                      step={0.25}
                      value={6 - params.simplicityPenalty}
                      onChange={(e) => {
                        setParams({
                          ...params,
                          simplicityPenalty: 6 - +e.target.value,
                        });
                        setReoptTick((t) => t + 1);
                      }}
                    />
                  </label>
                  <details className="advanced">
                    <summary>
                      Advanced
                      {(pal.threshold > 0 || pal.cap !== null) && (
                        <span className="aside"> (in use)</span>
                      )}
                    </summary>
                    <label>
                      Merge colors closer than ΔE:{' '}
                      <b>{pal.threshold === 0 ? 'off' : pal.threshold}</b>
                      <input
                        type="range"
                        min={0}
                        max={20}
                        step={0.5}
                        value={pal.threshold}
                        aria-label="Merge colors closer than ΔE"
                        onChange={(e) =>
                          apply({ ...pal, threshold: +e.target.value })
                        }
                      />
                    </label>
                    <label>
                      Max mixed filaments
                      <span className="inline">
                        <input
                          type="number"
                          min={0}
                          max={MAX_CAP}
                          step={1}
                          placeholder="no cap"
                          value={pal.cap ?? ''}
                          aria-label="Max mixed filaments"
                          onChange={(e) => {
                            const v = e.target.value;
                            apply({
                              ...pal,
                              cap:
                                v === ''
                                  ? null
                                  : Math.max(
                                      0,
                                      Math.min(MAX_CAP, Math.floor(+v)),
                                    ),
                            });
                          }}
                        />
                        {pal.cap !== null && (
                          <button
                            className="ghost small"
                            onClick={() => apply({ ...pal, cap: null })}
                          >
                            No cap
                          </button>
                        )}
                      </span>
                    </label>
                    {summary && (
                      <p className="note cost">
                        {summary.mixedCount} mixed filament
                        {summary.mixedCount === 1 ? '' : 's'}
                        {pal.cap !== null && summary.mixedCount > pal.cap
                          ? ` (over the cap of ${pal.cap}; locked or hand-picked colors)`
                          : ''}
                        . Total area-weighted ΔE00:{' '}
                        <b>{summary.cost.toFixed(2)}</b>
                        {summary.cost - summary.uncappedCost > 0.005 && (
                          <>
                            {' '}
                            (best possible {summary.uncappedCost.toFixed(2)})
                          </>
                        )}
                      </p>
                    )}
                  </details>
                  <div className="actions">
                    <button onClick={reoptimizeAll}>Re-optimize all</button>
                  </div>
                  <p className="note">
                    Changes here and corrections apply by themselves.
                    "Re-optimize all" starts over, for example to drop colors
                    you picked by hand. Locked colors are skipped.
                  </p>
                </div>
              </Section>
              <Section
                title="Print check"
                aside={
                  Corr.count() ? `${Corr.count()} print corrections` : undefined
                }
              >
                <p className="note">
                  Print a swatch of this model's colors (below), compare it with
                  the preview, then use "After printing" in a color row to
                  record what you actually see. The other colors re-optimize to
                  compensate.
                </p>
                <div className="actions wrap">
                  <button
                    className="ghost small"
                    disabled={!Corr.count()}
                    onClick={async () => {
                      try {
                        const r = await saveFile(
                          `${name}_corrections.json`,
                          Corr.exportJSON(),
                          'application/json',
                        );
                        setInfo(r.note ?? `Saved ${r.filename}.`);
                      } catch (e) {
                        setError(`Export failed: ${(e as Error).message}`);
                      }
                    }}
                  >
                    Export corrections
                  </button>
                  <button
                    className="ghost small"
                    onClick={() => corrFile.current?.click()}
                  >
                    Import corrections
                  </button>
                  <button
                    className="ghost small"
                    disabled={!Corr.count()}
                    onClick={() => {
                      Corr.clearAll();
                      setInfo('All corrections reset.');
                    }}
                  >
                    Reset all
                  </button>
                </div>
                {info && <p className="note">{info}</p>}
                <input
                  ref={corrFile}
                  type="file"
                  accept=".json,application/json"
                  hidden
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (!f) return;
                    try {
                      setInfo(
                        `Imported ${Corr.importJSON(await f.text())} corrections.`,
                      );
                    } catch (er) {
                      setError(
                        `Could not import corrections: ${(er as Error).message}`,
                      );
                    }
                  }}
                />
              </Section>
              <SwatchPrint
                swatch={stale ? null : swatch}
                name={name}
                onPhotograph={() => setShowSwatchCal(true)}
              />
            </>
          ) : (
            <p className="note intro">
              Load a model to see its colors matched to{' '}
              {fset.builtin
                ? 'Cyan, Magenta, Yellow, Black and White'
                : fset.filaments.map((f) => f.name).join(', ')}{' '}
              filaments.
            </p>
          )}
        </aside>
      </main>
      {checklist && model && (
        <ExportChecklist
          list={checklist}
          fileName={`${name}${exportSuffix}.3mf`}
          onExport={() => void doExport()}
          onClose={() => setShowChecklist(false)}
        />
      )}
      {showCal && <CalibrationDialog onClose={() => setShowCal(false)} />}
      {showSwatchCal && swatch && (
        <CalibrationDialog
          swatch={swatch}
          onApplied={reoptimizeAll}
          onClose={() => setShowSwatchCal(false)}
        />
      )}
      <StatusBar
        trust={
          <TrustChip
            trust={trust}
            notes={notes}
            blackMix={Object.values(pal.recipes).some(
              (r) => hasRecipe(r) && mixesBlackWithColour(r),
            )}
          />
        }
        summary={
          <>
            {debug && `Color table ${TABLE_VERSION}. `}Predictions assume 3+
            walls and{' '}
            {fset.builtin
              ? 'the calibrated filaments (Snapmaker C/M/Y, Overture Black, Bambu White).'
              : Cal.currentCalibration() &&
                  !Cal.currentCalibration()?.meta.uncalibrated
                ? `your calibrated ${fset.name} filaments.`
                : trust.kind === 'partial'
                  ? `${fset.name}: some filaments measured, the rest estimated from hex colors and TD; calibrate for accuracy.`
                  : `${fset.name}: uncalibrated estimates from hex colors and TD; calibrate for accuracy.`}{' '}
          </>
        }
        layerHeight={layerHeight}
        walls={walls}
        credits={<Credits open={creditsOpen} onOpenChange={setCreditsOpen} />}
      />
    </div>
  );
}
