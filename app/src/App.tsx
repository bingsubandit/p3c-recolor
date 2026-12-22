import {
  type CSSProperties,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import './App.css';
import './styles/workspace.css';
import {
  PalettePanel,
  PaletteTools,
  type LayerOrder,
  type Row,
} from './components/PalettePanel';
import { Inspector } from './components/Inspector';
import { PrintSummary } from './components/PrintSummary';
import { PrinterPanel } from './components/PrinterPanel';
import { Icon } from './components/Icon';
import { Section } from './components/Section';
import { ExportDialog } from './components/ExportDialog';
import { ExportWait } from './components/ExportWait';
import {
  ROT_IDENT,
  isIdentityRot,
  layOnFaceRot,
  mulRot,
  orientModel,
  rotated,
  type Rot,
} from './lib/orientation';
import { OrientBar } from './components/OrientBar';
import { buildChecklist } from './lib/exportChecklist';
import type { Model } from './lib/lightmodel/model';
import { CalibrationDialog } from './components/CalibrationDialog';
import {
  saveSwatch,
  swatchHint,
  useSwatchPlan,
} from './components/SwatchPrint';
import { Popover } from './components/Popover';
import { Splitter } from './components/Splitter';
import { StorageNotice } from './components/StorageNotice';
import { RebakeBanner } from './components/RebakeBanner';
import { Credits } from './components/Credits';
import { TrustChip } from './components/TrustChip';
import { MenuBar, type MenuDef } from './components/MenuBar';
import { Toolbar } from './components/Toolbar';
import { ViewToggle } from './components/ViewToggle';
import { LightDial } from './components/LightPicker';
import {
  dirOf,
  hasStoredLight,
  loadLightPrefs,
  saveLightPrefs,
  type LightPrefs,
} from './lib/viewerLightPrefs';
import {
  defaultLightFor,
  LIGHT_PRESETS,
  presetOf,
  type LightId,
} from './lib/viewerLighting';
import { StatusBar } from './components/StatusBar';
import { EmptyState } from './components/EmptyState';
import { SetupGuide } from './components/SetupGuide';
import { landingStatus } from './lib/landingStatus';
import {
  endGuide,
  guideOpen as guideStillOpen,
} from './lib/userState/firstVisit';
import { filamentLine } from './lib/setSummary';
import { trustState } from './lib/trust';
import { bindUndoKeys } from './lib/undo/keys';
import { useGesture, useHistory } from './lib/undo/react';
import { createFileSync } from './lib/state/persist';
import type { ModelRef, TexParams } from './lib/undo/modelRef';
import {
  createProjectHistory,
  docSetters,
  emptyDoc,
  type ProjectDoc,
} from './lib/undo/store';
import type { Token } from './lib/undo/history';
import { REOPT_DEBOUNCE_MS } from './lib/reoptDebounce';
import { toggleKeepMix } from './lib/keepMix';
import { joinNames } from './lib/joinNames';
import {
  filamentCalStates,
  uncalibratedIn,
  uncalibratedNames,
} from './lib/filamentStatus';
import {
  estimateFromGeometry,
  processOf,
  sliceGeometry,
} from './lib/printEstimate';
import { filamentRows } from './lib/printSummary';
import {
  calibratedElsewhere,
  printerShortName,
  setNotes,
} from './lib/setNotes';
import { isDebug, topRecipeFlag } from './lib/debug';
import { installTopRecipe } from './lib/topRecipe';
import * as Sets from './lib/sets';
import { useMySetup } from './components/MySetup';
import {
  hydrateFromStoredUserState,
  startUserStateMirror,
} from './lib/userState/runtime';
import {
  P3C_ID,
  printerComparable,
  colourSlots,
  printerKey,
  templateOf,
} from './lib/printers';
import { maxPaletteColors } from './lib/printers/slots';
import * as Cal from './lib/calibration/store';
import { cancelRefine, requestRefine } from './lib/calibration/refine';
import * as Corr from './lib/corrections';
import { changedColours, forceChange, recipesHash } from './lib/exportGuard';
import { saveFile } from './lib/download';
import { freshPalette, paletteHasEdits } from './lib/paletteFresh';
import {
  buildGroups,
  errorCurve,
  mappedGroups,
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
  setCustomMix,
  type SeeThroughSlotFn,
  unmerge,
  type PaletteState,
  type Transparency,
} from './lib/palette';
import { isStale, refreshStale } from './lib/staleRefresh';
import { ErrorCurve } from './components/ErrorCurve';
import { LAMBDA_MAX, MAPPED_DE00, setMappingMode } from './lib/onestep/solve';
import { Viewer, type ViewMode } from './components/Viewer';
import {
  FALLBACK_THICKNESS_MM,
  autoThickness,
  resolveSeeThroughSlot,
  cachedSeeThroughColor,
  seeThroughColor,
  seeThroughFilaments,
  partLightModel,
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
  setTopRecipe,
  subscribeTable,
  type MatchMode,
  type OptimizerParams,
} from './lib/optimizer';
import type { ColorAssignment, LoadedModel, Recipe } from './lib/types';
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

/** Fresh palette state for a model, with its recipes solved; see `freshPalette` for what is kept from `keep`. */
function initPalette(
  m: LoadedModel,
  params: OptimizerParams,
  keep?: PaletteState,
  seeThroughSlot?: SeeThroughSlotFn,
): PaletteState {
  const base = freshPalette(m, keep);
  return {
    ...base,
    recipes: solve(base, areasOf(m), params, { force: true, seeThroughSlot })
      .recipes,
  };
}

const toFile = (f: StoredFile) => new File([f.data], f.name);
const ACCEPT =
  '.3mf,.glb,.gltf,.bin,.obj,.mtl,.ply,.fbx,.png,.jpg,.jpeg,.webp,.bmp';
const tick = () => new Promise<void>((r) => setTimeout(r, 30));

export default function App() {
  const [history] = useState(() =>
    createProjectHistory(emptyDoc(DEFAULT_PARAMS, Sets.getSetupState())),
  );
  const {
    state: {
      model: modelRef,
      name,
      // print orientation (lib/orientation.ts): the one rotation everything angle-dependent, the preview and the export use
      rot,
      pal,
      hidden,
      params,
      selected,
      active,
    },
    canUndo,
    canRedo,
    undoLabel,
    redoLabel,
  } = useHistory(history);
  const { setHidden, setSelected, setActive } = useMemo(
    () => docSetters(history),
    [history],
  );
  // the solver's move into the printable range follows the document, also after undo, redo and a reload: set
  // after the commit, not during render; the render-time readouts below take the mode as an argument
  useLayoutEffect(
    () => setMappingMode(params.matchMode ?? 'baseline'),
    [params.matchMode],
  );
  const gesture = useGesture(history);
  const baseModel = modelRef?.loaded ?? null;
  const source = modelRef?.source ?? null;
  const texInfo = modelRef?.texInfo ?? null;
  const [laying, setLaying] = useState(false);
  const model = useMemo(
    () => (baseModel ? orientModel(baseModel, rot) : null),
    [baseModel, rot],
  );
  // the project store follows the open model's files, whoever changed them (open, Clear, undo)
  const fileSync = useMemo(
    () =>
      createFileSync({ put: saveProjectFiles, delete: () => clearProject() }),
    [],
  );
  useEffect(() => {
    const sync = () => fileSync.sync(history.state.model?.files ?? null);
    return history.subscribe(sync);
  }, [history, fileSync]);
  const [hover, setHover] = useState<number | null>(null);
  const [panelWidth, setPanelWidth] = useState(PANEL_DEFAULT);
  // false until the stored session has been applied: nothing is autosaved before that
  const [hydrated, setHydrated] = useState(false);
  /** stored project state applied by the next setLoaded (restore on load) */
  const restoreRef = useRef<ProjectState | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [order, setOrder] = useState<LayerOrder>('model');
  const [farOnly, setFarOnly] = useState(false);
  const corrVersion = useSyncExternalStore(Corr.subscribe, Corr.getVersion);
  const corrFile = useRef<HTMLInputElement>(null);
  const mySetup = useMySetup((text, isError) =>
    isError ? setError(text) : setInfo(text),
  );
  const [showCal, setShowCal] = useState(false);
  const [showSwatchCal, setShowSwatchCal] = useState(false);
  const [showChecklist, setShowChecklist] = useState(false);
  // a new orientation (also by undo) makes an open export checklist out of date
  useEffect(() => setShowChecklist(false), [rot]);
  // under 1024 px the inspector is a drawer: the summary button opens it with nothing selected
  const [summaryOpen, setSummaryOpen] = useState(false);
  useEffect(() => {
    if (active !== null) setSummaryOpen(false);
  }, [active]);
  // stage 3B (`?toprecipe`, off by default): the flat-top column and the top recipe of every colour
  useEffect(() => {
    if (!topRecipeFlag()) return;
    setTopRecipe(true);
    const off = installTopRecipe();
    return () => {
      off();
      setTopRecipe(false);
    };
  }, []);
  const [creditsOpen, setCreditsOpen] = useState(false);
  const [resetTick, setResetTick] = useState(0);
  // viewer lighting preset and key direction, kept in localStorage
  const [lightPrefs, setLightPrefs] = useState<LightPrefs>(() =>
    loadLightPrefs(),
  );
  // until the user picks a preset, each view starts on its own default (defaultLightFor); a pick applies to both
  const [lightChosen, setLightChosen] = useState(() => hasStoredLight());
  const changeLight = (next: LightPrefs) => {
    setLightPrefs(next);
    setLightChosen(true);
    saveLightPrefs(next);
  };
  const pickLight = (id: LightId) => changeLight({ ...effLight, id });
  const [showPrinter, setShowPrinter] = useState(false);
  // phone: the palette is a bottom sheet that can be folded down to its header
  const [sheetOpen, setSheetOpen] = useState(true);
  // a target picker is open in the inspector: the palette rows keep their places
  const [editingTarget, setEditingTarget] = useState(false);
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
  const setupVersion = useSyncExternalStore(
    Sets.subscribeSetup,
    Sets.getSetupVersion,
  );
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
  // the automatic estimate of the set: finished, provisional (quick preview while it runs) or simplified (failed)
  const estimateState = useSyncExternalStore(
    Sets.subscribeEstimate,
    Sets.getEstimateState,
  );
  const trust = useMemo(
    () => {
      const status = Sets.calibrationStatus();
      return trustState(status, {
        estimate: estimateState,
        otherPrinter: !!calibratedOn,
        calibratedOn: calibratedOn && printerShortName(calibratedOn),
        // a set of your own is calibrated filament by filament; the note says so while some filament is an estimate
        edited: !fset.builtin && status.some((f) => !f.calibrated),
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      fset,
      setupVersion,
      calActive,
      tableEpoch,
      printer,
      calibratedOn,
      estimateState,
    ],
  );
  // calibration state of every filament of the set (per filament, from the stored optics)
  const calStates = useMemo(
    () =>
      filamentCalStates(
        Sets.calibrationStatus(),
        printerComparable(printer) ? printerKey(printer) : undefined,
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [fset, setupVersion, calActive, tableEpoch, printer],
  );
  // the first-time guide: shown to a new browser until the user completes or dismisses it, opens a model or has a setup
  const [guideOpen, setGuideOpen] = useState(guideStillOpen);
  const hasSetup =
    !fset.builtin ||
    !printer.builtin ||
    calStates.some((c) => c.state !== 'uncalibrated');
  const showGuide = guideOpen && !hasSetup && !model;
  useEffect(() => {
    if (guideOpen && (hasSetup || model)) endGuide();
  }, [guideOpen, hasSetup, model]);
  const closeGuide = () => {
    endGuide();
    setGuideOpen(false);
  };
  const setLabel = fset.builtin ? 'Starter set' : fset.name;
  const landing = useMemo(
    () =>
      landingStatus({
        printer: printerComparable(printer)
          ? printerShortName(printerKey(printer))
          : printer.name,
        setName: setLabel,
        cal: calStates,
        statuses: Sets.calibrationStatus(),
        trust,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [setLabel, printer, calStates, trust],
  );
  const [mode, setMode] = useState<ViewMode>('predicted');
  const effLight: LightPrefs = lightChosen
    ? lightPrefs
    : { ...lightPrefs, id: defaultLightFor(mode) };
  // transparency preview: the light-model optics (calibrated or the published estimate when there is one, else the
  // cheap TD/hex quick optics; never the Monte Carlo fallback of currentModel(), which composeModel computes
  // synchronously), on by default when a filament of the set is clearly see-through; the user's choice overrides that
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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tex, setTex] = useState<TexParams>({
    sizeMm: DEFAULT_CONVERT.sizeMm,
    paletteSize: DEFAULT_CONVERT.paletteSize,
  });
  const [processing, setProcessing] = useState(false);
  const texSeq = useRef(0);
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
  const fileInput = useRef<HTMLInputElement>(null);

  /**
   * Install a loaded model with a fresh project document (the stored one on a restore). A normal open is one
   * undo step ("Open model"); a restore at startup and the stub model are the first state, not a step.
   */
  const setLoaded = useCallback(
    (ref: ModelRef, n: string, initial = false) => {
      const m = ref.loaded;
      const saved = restoreRef.current;
      restoreRef.current = null;
      setLaying(false);
      const same =
        saved &&
        m.usedExtruders.length === Object.keys(saved.palette.targets).length &&
        m.usedExtruders.every((e) => saved.palette.targets[e] !== undefined);
      let doc: ProjectDoc;
      if (saved && same) {
        // a recipe the stored table can't draw is re-solved by the stale check below; missing ones solved here
        const complete = m.usedExtruders.every((e) => saved.palette.recipes[e]);
        doc = {
          model: ref,
          setup: history.state.setup,
          name: saved.name,
          rot: saved.rot ?? ROT_IDENT,
          pal: complete
            ? saved.palette
            : {
                ...saved.palette,
                recipes: solve(saved.palette, areasOf(m), saved.params, {
                  seeThroughSlot: seeFn,
                }).recipes,
              },
          hidden: saved.hidden,
          params: saved.params,
          selected: [],
          active: saved.active,
        };
      } else {
        doc = {
          ...emptyDoc(DEFAULT_PARAMS, history.state.setup),
          model: ref,
          name: n.replace(/\.\w+$/i, ''),
          pal: initPalette(m, DEFAULT_PARAMS, undefined, seeFn),
        };
      }
      if (saved || initial) {
        // these files came from the store: do not write them back
        fileSync.prime(ref.files);
        history.reset(doc);
        installed.current = history.state;
      } else history.commit(doc, 'Open model');
    },
    [seeFn, history, fileSync],
  );

  const openBytes = useCallback(
    async (bytes: ArrayBuffer, n: string, seq = ++loadSeq.current) => {
      setBusy(true);
      setError(null);
      try {
        const loaded = await load(bytes);
        if (seq !== loadSeq.current) return false;
        setLoaded(
          {
            loaded,
            source: null,
            tex: null,
            texInfo: null,
            files: [{ name: n, data: bytes }],
          },
          n,
        );
        return true;
      } catch (e) {
        if (seq !== loadSeq.current) return false;
        restoreRef.current = null;
        setError(`Could not load model: ${(e as Error).message}`);
        return false;
      } finally {
        if (seq === loadSeq.current) setBusy(false);
      }
    },
    [setLoaded],
  );

  /** Run palette reduction + painting for a textured source and (re)optimize colors. */
  const runTextured = useCallback(
    async (src: SourceMesh, p: TexParams, n?: string, files?: StoredFile[]) => {
      const seq = ++texSeq.current;
      texStep.current.queued = false;
      texStep.current.running = true;
      setProcessing(true);
      setError(null);
      await tick(); // let "Processing…" paint before the synchronous work
      try {
        const r = convertSource(src, p, {
          mappingMode: history.state.params.matchMode ?? 'baseline',
        });
        if (seq !== texSeq.current) return;
        const ref: ModelRef = {
          loaded: r.model,
          source: src,
          tex: p,
          texInfo: {
            leaves: r.stats.leaves,
            tris: r.stats.sourceTris,
            warnings: src.warnings,
          },
          files: files ?? history.state.model?.files ?? null,
        };
        if (n !== undefined) setLoaded(ref, n);
        else {
          madeTex.current = p;
          const next = (d: ProjectDoc): ProjectDoc => ({
            ...d,
            model: ref,
            pal: initPalette(r.model, d.params, d.pal, seeFn),
            selected: [],
          });
          const t = texStep.current;
          if (!t.token || !history.amend(t.token, next)) {
            history.commit(next(history.state), 'Change texture colours');
            t.token = history.token();
          }
        }
      } catch (e) {
        setError(`Could not process model: ${(e as Error).message}`);
      } finally {
        if (seq === texSeq.current) {
          setProcessing(false);
          texStep.current.running = false;
          settleTexStep();
        }
      }
    },
    [setLoaded, history, seeFn],
  );

  const openFiles = useCallback(
    async (files: File[]) => {
      const seq = ++loadSeq.current;
      const ok = files.filter((f) => isSupportedName(f.name));
      if (!ok.length) {
        setError(
          'Unsupported file type. Use .3mf, .glb, .gltf, .obj (+ .mtl and texture images), .ply or .fbx.',
        );
        return;
      }
      const threemf = ok.find((f) => extOf(f.name) === '3mf');
      if (threemf) {
        await openBytes(await threemf.arrayBuffer(), threemf.name, seq);
        return;
      }
      const main = ok.find((f) => isTexturedName(f.name));
      if (!main) {
        setError(
          'Drop the model file (.glb, .gltf, .obj, .ply or .fbx) together with its texture files.',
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
        if (seq !== loadSeq.current) return;
        const p = restoreRef.current?.tex ?? {
          sizeMm: DEFAULT_CONVERT.sizeMm,
          paletteSize: DEFAULT_CONVERT.paletteSize,
        };
        setTex(p);
        await runTextured(
          src,
          p,
          main.name,
          inputs.map((f) => ({ name: f.name, data: f.data.slice().buffer })),
        );
      } catch (e) {
        if (seq !== loadSeq.current) return;
        setError(`Could not load model: ${(e as Error).message}`);
        setProcessing(false);
      } finally {
        if (seq === loadSeq.current) setBusy(false);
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
  const madeTex = useRef<TexParams | null>(null);
  // a model the document brings (a load, an undo) sets the sliders to the settings it was made with
  useEffect(() => {
    const t = modelRef?.source ? modelRef.tex : null;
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
    const h = setTimeout(() => void runTextured(source, tex), 350);
    return () => {
      clearTimeout(h);
      texStep.current.queued = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tex.sizeMm, tex.paletteSize]);

  // Startup: restore the printer setup, then the stored session (view prefs, and the last model with its
  // per-project state). Anything unreadable falls back to a clean start; autosave starts afterwards.
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      await hydrateFromStoredUserState();
      await Sets.restoreSetup();
      // the stored setup is the first state of the timeline, not a step
      history.replace({ ...history.state, setup: Sets.getSetupState() });
      startUserStateMirror();
      const stub = new URLSearchParams(location.search).has('stub');
      const sess = loadSession();
      setPanelWidth(sess.prefs.panelWidth);
      setMode(sess.prefs.mode);
      setTransparencyPick(sess.prefs.transparency);
      if (stub)
        setLoaded(
          {
            loaded: makeStubModel(),
            source: null,
            tex: null,
            texInfo: null,
            files: null,
          },
          'stub_model.3mf',
          true,
        );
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
      model && modelRef?.files
        ? {
            name,
            palette: pal,
            params,
            tex: source ? tex : null,
            hidden,
            active,
            ...(isIdentityRot(rot) ? {} : { rot }),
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
    rot,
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
  const stale = isStale(pal);
  // the document a load, an undo or a redo installed: a normaliser change to it is not a step (the step it
  // belongs to is already on the timeline, or it is the first state)
  const installed = useRef<ProjectDoc | null>(null);
  /** A change the app makes on its own: one labelled step, or none while the present is a restored state. */
  const systemChange = (label: string, next: ProjectDoc) => {
    if (history.state === installed.current) {
      history.replace(next);
    } else if (
      // what a setup change makes stale is part of that change
      !(setupToken.current && history.amend(setupToken.current, () => next))
    )
      history.commit(next, label);
  };
  // the table of a setup that undo or redo just put back is still being made active: its palette is not stale
  const settling = Sets.isApplyingSetup();
  useEffect(() => {
    if (!stale || !baseModel || settling) return;
    const d = history.state;
    systemChange('Update colours for the new filaments', {
      ...d,
      pal: refreshStale(d.pal, areasOf(baseModel), d.params, seeFn),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stale, baseModel, pal, settling, setupVersion]);

  // after a calibration the recipes the palette uses are re-baked at the finer noise target in the background
  // (lib/calibration/refine.ts); the table swap that follows re-solves and previews as any table change does
  useEffect(() => {
    if (!stale)
      requestRefine(
        Object.values(pal.recipes).filter((r) => hasRecipe(r)),
        {
          // a locked or hand-set group is not chosen by the optimizer, so its target has no near candidates
          hexes: Object.entries(pal.targets)
            .filter(([e]) => !pal.locked.includes(+e))
            .map(([, hex]) => hex),
          lambda: pal.lambda,
        },
      );
  }, [
    pal.recipes,
    pal.targets,
    pal.locked,
    pal.lambda,
    stale,
    tableEpoch,
    calActive,
  ]);
  useEffect(() => cancelRefine, []);

  // surface shares do not depend on how the model lies on the bed
  const areas = useMemo(
    () => (baseModel ? areasOf(baseModel) : {}),
    [baseModel],
  );
  const groups = useMemo(() => buildGroups(pal, areas), [pal, areas]);
  /** the colour of every used extruder in the model, before any edit */
  const modelTargets = useMemo(() => {
    const t: Record<number, string> = {};
    for (const e of baseModel?.usedExtruders ?? [])
      t[e] = baseModel?.sourcePalette[e - 1] ?? '#808080';
    return t;
  }, [baseModel]);

  /** The forced solve of the current palette against the table in effect (what a re-solve would apply). */
  const solveAgain = (hook = true) => {
    const rec = solve(pal, areas, params, {
      force: true,
      seeThroughSlot: seeFn,
    }).recipes;
    return hook && window.__p3cForceResolveChange
      ? forceChange(pal, areas, rec)
      : rec;
  };
  const solveAgainRef = useRef(solveAgain);
  solveAgainRef.current = solveAgain;
  const solved = (
    next: PaletteState,
    force: boolean,
    p: OptimizerParams = params,
  ): PaletteState => ({
    ...next,
    recipes: solve(next, areas, p, { force, seeThroughSlot: seeFn }).recipes,
  });
  /**
   * A user edit as one undo step. `solve` fills the colours that lack a recipe ('missing') or solves every
   * unlocked colour again ('all'); `extra` changes other parts of the document in the same step. With a `key`
   * the edit is part of a gesture: the steps of one gesture are one.
   */
  const edit = (
    label: string,
    next: PaletteState,
    o: {
      solve?: 'missing' | 'all';
      key?: string;
      extra?: Partial<ProjectDoc>;
    } = {},
  ) => {
    const d: ProjectDoc = {
      ...history.state,
      ...o.extra,
      pal: o.solve
        ? solved(next, o.solve === 'all', o.extra?.params ?? params)
        : next,
    };
    if (o.key) gesture.change(o.key, label, d);
    else history.commit(d, label);
  };
  /** The mode a switch was made to while colour edits stopped the texture's colours from being redone. */
  const [keptEdits, setKeptEdits] = useState<MatchMode | null>(null);
  useEffect(() => setKeptEdits(null), [modelRef]);
  /**
   * Match colours. The conversion of a texture to palette colours depends on the mode, so with nothing in the palette
   * that a new conversion would discard it is made again, and the palette, the painted triangles and the recipes
   * are one step. With such edits only the recipes are solved again.
   */
  const chooseMatchMode = async (v: MatchMode, text: string) => {
    const label = `Match colours: ${text}`;
    const next = { ...history.state.params, matchMode: v };
    const m = history.state.model;
    if (!m?.source || !m.tex || paletteHasEdits(pal, m.loaded)) {
      if (m?.source) setKeptEdits(v);
      edit(label, pal, { solve: 'all', extra: { params: next } });
      return;
    }
    setKeptEdits(null);
    const seq = ++texSeq.current;
    setProcessing(true);
    setError(null);
    await tick(); // let "Processing…" paint before the synchronous work
    try {
      const r = convertSource(m.source, m.tex, { mappingMode: v });
      if (seq !== texSeq.current) return;
      const d = history.state;
      history.commit(
        {
          ...d,
          params: next,
          model: {
            ...m,
            loaded: r.model,
            texInfo: {
              leaves: r.stats.leaves,
              tris: r.stats.sourceTris,
              warnings: m.source.warnings,
            },
          },
          pal: initPalette(r.model, next, d.pal, seeFn),
          selected: [],
        },
        label,
      );
    } catch (e) {
      setError(`Could not process model: ${(e as Error).message}`);
    } finally {
      if (seq === texSeq.current) setProcessing(false);
    }
  };
  // a texture re-reduction still running is cancelled by undo or redo: its result belongs to a state that is gone
  const cancelPending = () => {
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
  /** The step that holds the last setup change, while it is the newest: the colours the change made stale join it. */
  const setupToken = useRef<Token | null>(null);
  /**
   * The corrections change as soon as the setup is written, but the setup joins the history only once its table is
   * in effect. A re-solve requested in between was tied to the step before; it belongs to the step that arrives.
   */
  const rederivePending = () => {
    const c = rebakeCause.current;
    if (c && reoptPending.current.derived)
      reoptPending.current = {
        ...reoptPending.current,
        token: c.token,
        derived: { join: c.join },
      };
  };
  useEffect(() => {
    Sets.setSetupObserver(({ state, label, first }) => {
      const d = history.state;
      if (d.setup === state) return;
      if (label === null) {
        history.replace({ ...d, setup: state });
        return;
      }
      const t = setupToken.current;
      if (!first && t && history.amend(t, (x) => ({ ...x, setup: state }))) {
        rebakeCause.current = { token: history.token(), join: true };
        rederivePending();
        return;
      }
      const before = history.token();
      history.commit({ ...d, setup: state }, label);
      const after = history.token();
      setupToken.current = after.step !== before.step ? after : null;
      rebakeCause.current = { token: after, join: setupToken.current !== null };
      rederivePending();
    });
    return () => Sets.setSetupObserver(null);
  }, [history]);
  // Undo and redo put the setup of the step back with its palette (no solve: the recipes were drawn with it)
  const restoreSetup = () => {
    const s = history.state.setup;
    if (s && s !== Sets.getSetupState()) void Sets.restoreSetupState(s);
  };
  const stepBack = {
    undo: () => {
      cancelPending();
      const ok = history.undo();
      installed.current = history.state;
      rebakeCause.current = { token: history.token(), join: false };
      restoreSetup();
      return ok;
    },
    redo: () => {
      cancelPending();
      const ok = history.redo();
      installed.current = history.state;
      rebakeCause.current = { token: history.token(), join: false };
      restoreSetup();
      return ok;
    },
  };
  const stepBackRef = useRef(stepBack);
  stepBackRef.current = stepBack;
  const undo = () => void stepBack.undo();
  const redo = () => void stepBack.redo();
  useEffect(() => bindUndoKeys(document, () => stepBackRef.current), []);
  // a model that goes away or changes leaves no hover or summary drawer of the old one
  useEffect(() => {
    setHover(null);
    if (!modelRef) setSummaryOpen(false);
  }, [modelRef]);
  /** Whether the step at `token` (default: the present one) is the setup change that is still the newest step. */
  const causedBySetup = () =>
    setupToken.current !== null &&
    setupToken.current.step === history.token().step;
  /** Where the background re-bake of the table was asked for: the newest step then, or the state restored. */
  const rebakeCause = useRef<{ token: Token; join: boolean } | null>(null);
  /**
   * Re-solve the unlocked colours as the consequence of a change the user made earlier (a filament change, the
   * corrections): it joins that change's step while that is the newest, is a step of its own after other
   * edits, and is dropped when the user has stepped back or forward since the request (`token`), because the
   * state it was asked for is gone. A restored state takes it without a step, like any normaliser.
   */
  const followUp = (token: Token, label: string, join: boolean) => {
    const derive = (d: ProjectDoc): ProjectDoc => ({
      ...d,
      pal: solved(d.pal, true, d.params),
    });
    if (history.state === installed.current) {
      if (token.travel !== history.token().travel) return;
      const next = derive(history.state);
      history.replace(next);
      installed.current = next;
    } else history.followUp(token, label, derive, join);
  };
  /** Solve every unlocked colour again. A `token` makes it a late result of an earlier step, dropped if that step is no longer current. */
  const reoptimizeAll = (
    label = 'Re-optimise all colours',
    token: Token | null = null,
  ) => {
    if (token)
      history.amend(token, (d) => ({
        ...d,
        pal: solved(d.pal, true, d.params),
      }));
    else edit(label, pal, { solve: 'all' });
  };
  // Escape clears the selected colour unless a dialog or text field has focus
  useEffect(() => {
    const onEsc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const t = e.target as HTMLElement | null;
      if (
        t &&
        (t.isContentEditable ||
          ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))
      )
        return;
      if (
        document.querySelector(
          'dialog[open], [role="dialog"], [role="alertdialog"], [popover]:popover-open',
        )
      )
        return;
      setActive(null);
    };
    document.addEventListener('keydown', onEsc);
    return () => document.removeEventListener('keydown', onEsc);
  }, []);
  // Slider and by-eye corrections re-solve the unlocked colors on their own, once after the user stops
  // changing them. 300 ms: longer than the gap between slider-drag events and key repeats, short enough to feel
  // immediate. The ref makes the timer call the newest closure (latest pal/params).
  const reoptRef = useRef(reoptimizeAll);
  reoptRef.current = reoptimizeAll;
  const reoptPending = useRef<{
    label: string;
    token: Token | null;
    /** an update the app derives from a change (not a user's own step): see `followUp` */
    derived?: { join: boolean };
  }>({
    label: '',
    token: null,
  });
  const [reoptTick, setReoptTick] = useState(0);
  const lastCorrVersion = useRef(corrVersion);
  useEffect(() => {
    if (corrVersion === lastCorrVersion.current) return;
    lastCorrVersion.current = corrVersion;
    reoptPending.current = {
      label: 'Update colours for the print corrections',
      token: history.token(),
      derived: { join: causedBySetup() },
    };
    setReoptTick((t) => t + 1);
  }, [corrVersion]);
  useEffect(() => {
    if (reoptTick === 0 || !baseModel) return;
    const id = setTimeout(() => {
      const { label, token, derived } = reoptPending.current;
      guardedRef.current(label, token, derived);
    }, REOPT_DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [reoptTick, baseModel]);
  // a background re-bake of the table after a filament change finished: solve the unlocked colours again
  const rebakeDone = useSyncExternalStore(
    Sets.subscribeRebake,
    Sets.getRebakeDone,
  );
  const lastRebake = useRef(rebakeDone);
  // What an export was made with (a hash of the assignment and the table epoch). A table that arrives afterwards
  // (a calibration, an edit of the filaments) must not change those colours silently: a change waits for the
  // user's choice.
  const [exported, setExported] = useState<{
    hash: string;
    epoch: number;
  } | null>(null);
  const [lateEstimate, setLateEstimate] = useState<number | null>(null);
  /** The usual re-solve of the unlocked colours, unless it would change what was exported: then ask first. */
  const guardedReopt = (
    label = 'Update colours for the new estimate',
    token: Token | null = null,
    derived?: { join: boolean },
  ) => {
    if (
      exported !== null &&
      exported.hash === recipesHash(pal.recipes) &&
      exported.epoch !== tableEpoch
    ) {
      const n = changedColours(pal, areas, solveAgain());
      if (n > 0) {
        setLateEstimate(n);
        return;
      }
    }
    if (derived && token) followUp(token, label, derived.join);
    else reoptimizeAll(label, token);
  };
  const guardedRef = useRef(guardedReopt);
  guardedRef.current = guardedReopt;
  useEffect(() => {
    if (rebakeDone === lastRebake.current) return;
    lastRebake.current = rebakeDone;
    if (model) {
      // the re-bake belongs to the change that started it, or to the state undo or redo put back
      const c = rebakeCause.current ?? { token: history.token(), join: false };
      guardedReopt(undefined, c.token, { join: c.join });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rebakeDone]);
  // an edit after the export makes the recorded export obsolete: re-solves go back to the usual behaviour
  useEffect(() => {
    if (exported !== null && exported.hash !== recipesHash(pal.recipes)) {
      setExported(null);
      setLateEstimate(null);
    }
  }, [pal.recipes, exported]);

  // see-through groups: the slot, thickness and estimated colour of each (undefined slot = stays opaque). The
  // colour is a Monte Carlo estimate (up to a few hundred ms for a thick clear part): it is computed one at a
  // time after the paint (effect below) and read from the cache here; until then `hex` is undefined.
  const [seeTick, setSeeTick] = useState(0);
  const seeData = useMemo(() => {
    const out = new Map<number, NonNullable<Row['seeThrough']>>();
    const pending: (() => void)[] = [];
    if (!model || stale) return { out, pending };
    // the slot's filament in the active light model is the material of the part. The model is the calibration or the
    // set's published estimate (the mix path's model); while the estimate runs there is none and the group's tint
    // prior shows, as the provisional preview (estimateState). Never the synchronous composeModel fallback.
    const lightModel = partLightModel(calActive, () => optics as Model);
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
      const c = cachedSeeThroughColor(t, mm, fil, lightModel);
      if (!c) pending.push(() => void seeThroughColor(t, mm, fil, lightModel));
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
  }, [
    model,
    groups,
    pal.transparency,
    fset,
    stale,
    seeTick,
    optics,
    calActive,
  ]);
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
    systemChange('Update colours for the new filaments', {
      ...history.state,
      pal: solved({ ...pal, recipes }, false),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seeMismatch]);

  // how far the gamut map moves each row's target (the colour is outside what the set can print)
  const mapDe = useMemo(
    () => (stale ? {} : mappedGroups(groups, params.matchMode ?? 'baseline')),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [groups, pal.targets, tableEpoch, stale, params.matchMode],
  );
  const sizeMax = maxPaletteColors(Sets.activePrinter().physicalSlots);
  const curve = useMemo(
    () =>
      model && !stale
        ? errorCurve(pal, areas, seeFn, params.matchMode ?? 'baseline')
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pal, areas, tableEpoch, stale, model, fset, params.matchMode],
  );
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
          ...(!printed && mapDe[g.id] > MAPPED_DE00
            ? { mapped: mapDe[g.id] }
            : {}),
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
      mapDe,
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
    [pal, areas, model, corrVersion, tableEpoch, stale, fset],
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
  const toggleHidden = (id: number) => {
    const was = hidden.includes(id);
    history.commit(
      {
        ...history.state,
        hidden: was ? hidden.filter((x) => x !== id) : [...hidden, id],
      },
      was ? 'Show colour' : 'Hide colour',
    );
  };
  /** Clear is one undo step: Undo brings back the model with its colours, orientation and selection. */
  const clearModel = () => {
    texSeq.current++;
    loadSeq.current++;
    setBusy(false);
    restoreRef.current = null;
    setLaying(false);
    setSummaryOpen(false);
    setHover(null);
    setProcessing(false);
    setError(null);
    setInfo(null);
    history.commit(emptyDoc(params, history.state.setup), 'Clear model');
  };
  /** One orientation change as one undo step. */
  const orient = (label: string, next: Rot) =>
    history.commit({ ...history.state, rot: next }, label);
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
    [showChecklist, fset, printer, rowList, trust, notes, rot],
  );
  /** the exporter for the dialog: resolves with the file, or rejects with the reason it refuses */
  const buildExport = () =>
    exportP3C(model!, assignments, {
      seeThroughExtruders: seeExtruders,
      onTopReport: (r) => console.info('top recipe export', r),
    });
  const saveExport = async (bytes: Uint8Array) => {
    const r = await saveFile(`${name}${exportSuffix}.3mf`, bytes, 'model/3mf');
    return { note: r.note };
  };

  const printerLabel = `${printer.name.replace(/^Bambu Lab /, '')}${
    /heads?\b/.test(printer.name) ? '' : ` · ${printer.physicalSlots} heads`
  }`;
  const processSettings = templateOf(printer).settings as Record<
    string,
    unknown
  >;
  const firstOf = (v: unknown) => (Array.isArray(v) ? v[0] : v);
  const layerHeight =
    Number(firstOf(processSettings.layer_height)) || undefined;
  const walls = Number(firstOf(processSettings.wall_loops)) || undefined;
  const activeRow = useMemo(
    () => rowList.find((r) => r.id === active) ?? null,
    [rowList, active],
  );
  /** one lock: filled = keep this mix; clicking it again gives the automatic mix back */
  const onLock = (id: number) => {
    const r = toggleKeepMix(pal, groups, id);
    const locked = groups.find((x) => x.members.includes(id))?.locked;
    edit(locked ? 'Unlock mix' : 'Lock mix', r.state, {
      solve: r.solve ? 'missing' : undefined,
    });
  };
  const onTransparency = (id: number, t: Transparency | undefined) => {
    if (!model) return;
    const r = setTransparency(pal, groups, model.groupKinds, id, t);
    if (!r.ok) return;
    // the group changes between optimised and one single slot: solve it again
    const g = groups.find((x) => x.members.includes(id));
    const recipes = { ...r.state.recipes };
    const was = pal.transparency?.[id]?.kind;
    if (g && (!t || !was || seeFn(t) !== seeFn(pal.transparency![id])))
      for (const e of g.members) delete recipes[e];
    edit('Change see-through', { ...r.state, recipes }, { solve: 'missing' });
  };
  // colours whose mix uses a filament that is not calibrated: less certain
  const uncalUsed = useMemo(
    () =>
      uncalibratedNames(
        rowList.map((r) => r.recipe),
        calStates,
      ),
    [rowList, calStates],
  );
  const lessCertain = useMemo(
    () =>
      rowList.filter((r) => uncalibratedIn(r.recipe, calStates).length).length,
    [rowList, calStates],
  );
  // print estimate: the slicing of the mesh (slow) does not depend on the mixes, so it is kept per model and
  // process; the estimate itself follows every recipe change
  const objectSettings = (
    model?.raw as { settings?: Record<string, string> } | undefined
  )?.settings;
  const proc = useMemo(
    () => processOf(processSettings, objectSettings),
    [processSettings, objectSettings],
  );
  const geometry = useMemo(
    () =>
      model && !stale
        ? sliceGeometry(
            model.positions,
            model.states,
            model.usedExtruders[0] ?? 1,
            proc,
          )
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [model, stale, proc],
  );
  const heads = useMemo(() => colourSlots(printer), [printer]);
  const estimate = useMemo(
    () =>
      geometry && !stale
        ? estimateFromGeometry(geometry, {
            recipes: pal.recipes,
            physical: (s) => heads[s - 1] ?? s,
            groupKinds: model?.groupKinds,
            process: proc,
          })
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [geometry, stale, pal.recipes, heads, proc],
  );
  const useRows = useMemo(
    () => (estimate ? filamentRows(estimate, fset.filaments, heads) : []),
    [estimate, fset, heads],
  );
  const corrCount = Corr.count();
  const corrHeld = Corr.quarantineCount();
  const fitsHeld = Sets.quarantinedFitCount();
  const exportCorrections = async () => {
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
  };
  const canExport = !!model && setupProblems.length === 0 && !stale;
  // Export needs the finished colour estimate: wait for it, solve the unlocked colours again with it, then open the
  // checklist. When the estimate failed, the export goes on with the simplified preview and says so.
  const [exportWaiting, setExportWaiting] = useState(false);
  const exportAbort = useRef<AbortController | null>(null);
  const cancelExportWait = () => exportAbort.current?.abort();
  const requestExport = async () => {
    let assigned: Record<number, Recipe> | undefined;
    if (Sets.getEstimateState() === 'provisional') {
      const ac = new AbortController();
      exportAbort.current = ac;
      setExportWaiting(true);
      let st: Awaited<ReturnType<typeof Sets.finishEstimate>>;
      try {
        st = await Sets.finishEstimate(ac.signal);
      } catch (e) {
        if ((e as Error).name !== 'AbortError') throw e;
        return; // cancelled: the estimate carries on in the background
      } finally {
        if (exportAbort.current === ac) exportAbort.current = null;
        setExportWaiting(false);
      }
      lastRebake.current = Sets.getRebakeDone();
      // what this export is made with: what the next solve gives, recorded before it is applied
      assigned = solveAgainRef.current(false);
      reoptRef.current('Update colours for the finished estimate');
      setInfo(
        st === 'simplified'
          ? 'The full colour estimate failed, so this export uses a simplified estimate (the published colours mixed linearly, no transparency).'
          : null,
      );
    }
    setExported({
      hash: recipesHash(assigned ?? pal.recipes),
      epoch: getTableEpoch(),
    });
    setLateEstimate(null);
    setShowChecklist(true);
  };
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
          onSelect: () => void requestExport(),
        },
        { kind: 'sep', id: 'f1' },
        {
          id: 'corr-export',
          label: 'Export print corrections…',
          icon: 'file-down',
          disabled: !corrCount,
          onSelect: () => void exportCorrections(),
        },
        {
          id: 'corr-import',
          label: 'Import print corrections…',
          icon: 'upload',
          onSelect: () => corrFile.current?.click(),
        },
        { kind: 'sep', id: 'f2' },
        {
          id: 'mysetup-save',
          label: 'Save my setup…',
          icon: 'file-down',
          onSelect: () => void mySetup.save(),
        },
        {
          id: 'mysetup-load',
          label: 'Load my setup…',
          icon: 'upload',
          onSelect: mySetup.choose,
        },
      ],
    },
    {
      id: 'edit',
      label: 'Edit',
      items: [
        {
          id: 'undo',
          label: undoLabel ? `Undo ${undoLabel}` : 'Undo',
          icon: 'undo-2',
          shortcut: 'Ctrl+Z',
          disabled: !canUndo,
          onSelect: undo,
        },
        {
          id: 'redo',
          label: redoLabel ? `Redo ${redoLabel}` : 'Redo',
          icon: 'redo-2',
          shortcut: 'Shift+Ctrl+Z',
          disabled: !canRedo,
          onSelect: redo,
        },
        { kind: 'sep', id: 'e1' },
        {
          id: 'reopt',
          label: 'Re-optimise all colours',
          icon: 'rotate-ccw',
          disabled: !model,
          onSelect: () => reoptimizeAll(),
        },
        {
          id: 'corr-reset',
          label: corrCount
            ? `Reset ${corrCount} print correction${corrCount === 1 ? '' : 's'}`
            : 'Reset print corrections',
          icon: 'x',
          disabled: !corrCount,
          onSelect: () => {
            Corr.clearAll();
            setInfo('All print corrections reset.');
          },
        },
      ],
    },
    {
      id: 'view',
      label: 'View',
      items: [
        {
          id: 'painted',
          label: 'Show painted colours',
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
        { kind: 'sep', id: 's2' },
        ...LIGHT_PRESETS.map((p) => ({
          id: `light-${p.id}`,
          label: `Lighting: ${p.label}`,
          checked: effLight.id === p.id,
          radio: true,
          disabled: !model,
          onSelect: () => pickLight(p.id),
        })),
        { kind: 'sep', id: 's3' },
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
          onSelect: () => setShowPrinter(true),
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
        { kind: 'sep', id: 'c1' },
        {
          id: 'swatch-print',
          label: "Print a swatch of this model's colours",
          icon: 'file-down',
          hint: swatchHint(swatch),
          disabled: !swatch || stale,
          onSelect: () => {
            if (swatch) void saveSwatch(swatch, name).then(setInfo);
          },
        },
        {
          id: 'swatch-photo',
          label: 'Photograph a printed swatch…',
          icon: 'camera',
          hint: 'Photograph the printed swatch to refine the predictions, or compare it by eye and use "After printing" in a colour\'s inspector.',
          disabled: !swatch || stale,
          onSelect: () => setShowSwatchCal(true),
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
            {model && (
              <div className="ui-docname modelbar">
                <span className="modelname" title={name}>
                  {name}
                </span>
                <button
                  className="ui-btn ghost"
                  onClick={clearModel}
                  title="Remove the model and its colours, locks and hidden rows. Printer setup and calibration are kept."
                >
                  Clear model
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
        onSummary={() => {
          setActive(null);
          setSummaryOpen((o) => !o);
        }}
        canUndo={canUndo}
        canRedo={canRedo}
        undoLabel={undoLabel}
        redoLabel={redoLabel}
        onUndo={undo}
        onRedo={redo}
        printerLabel={printerLabel}
        onOpen={() => fileInput.current?.click()}
        onPrinter={() => setShowPrinter(!showPrinter)}
        onCalibrate={() => setShowCal(true)}
        onExport={() => void requestExport()}
        exportDisabled={!model || setupProblems.length > 0 || stale}
        exportTip={
          setupProblems[0] ??
          (model
            ? `Save ${name}${exportSuffix}.3mf for Bambu Studio with the ${printer.name} profile. Mixed filaments are set up automatically.`
            : 'Open a model first')
        }
      />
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
            const n = Corr.importJSON(await f.text());
            const skip = Corr.lastImportSkipped();
            setInfo(
              `Imported ${n} corrections.` +
                (skip
                  ? ` ${skip} used filaments this set does not have and were skipped.`
                  : ''),
            );
          } catch (er) {
            setError(`Could not import corrections: ${(er as Error).message}`);
          }
        }}
      />
      {mySetup.input}
      {mySetup.prompt}
      <main
        className={model ? 'workspace has-model' : 'workspace'}
        data-inspector={
          (active !== null && activeRow) || summaryOpen ? 'open' : 'closed'
        }
        data-sheet={sheetOpen ? 'open' : 'folded'}
        style={{ '--panel-w': `${panelWidth}px` } as CSSProperties}
      >
        {model && (
          <aside className="left" aria-label="Palette">
            <header className="palhead">
              <div className="palrow">
                <h2>Palette</h2>
                <span className="palcount">
                  {groups.length} colour{groups.length === 1 ? '' : 's'}
                </span>
                <PaletteTools
                  rows={rowList}
                  order={order}
                  onOrder={setOrder}
                  farOnly={farOnly}
                  onFarOnly={setFarOnly}
                  hiddenCount={hidden.length}
                  onShowAll={() =>
                    history.commit(
                      { ...history.state, hidden: [] },
                      'Show all colours',
                    )
                  }
                >
                  <Popover
                    icon="settings"
                    label="Palette settings"
                    tip="Palette settings: how many mixed colours the palette may use"
                    badge={pal.size != null}
                    pressed={pal.size != null}
                    className="settings"
                  >
                    <div className="setpop">
                      <label>
                        Palette size:{' '}
                        <b>
                          {pal.size == null
                            ? 'no limit'
                            : `${pal.size} mixed colour${pal.size === 1 ? '' : 's'}`}
                        </b>
                        <input
                          type="range"
                          min={0}
                          max={sizeMax}
                          step={1}
                          value={pal.size ?? sizeMax}
                          aria-label="Palette size"
                          onChange={(e) => {
                            const v = +e.target.value;
                            edit(
                              'Palette size',
                              { ...pal, size: v >= sizeMax ? null : v },
                              { solve: 'all', key: 'size' },
                            );
                          }}
                        />
                      </label>
                      <ErrorCurve
                        now={summary?.cost}
                        curve={curve}
                        size={pal.size ?? null}
                        max={sizeMax}
                      />
                      {summary && (
                        <p className="note cost">
                          {summary.mixedCount} mixed filament
                          {summary.mixedCount === 1 ? '' : 's'}. Total
                          area-weighted ΔE00: <b>{summary.cost.toFixed(2)}</b>
                          {summary.cost - summary.uncappedCost > 0.005 && (
                            <>
                              {' '}
                              (best possible {summary.uncappedCost.toFixed(2)})
                            </>
                          )}
                        </p>
                      )}
                      <button
                        type="button"
                        className="ghost"
                        data-tip="Start over, for example to drop colours you picked by hand. Locked colours are skipped. Other changes apply by themselves."
                        data-tip-pos="up"
                        onClick={() => reoptimizeAll()}
                      >
                        <Icon name="rotate-ccw" />
                        Re-optimise all
                      </button>
                    </div>
                  </Popover>
                </PaletteTools>
                <button
                  type="button"
                  className="iconbtn sheethandle"
                  aria-label={
                    sheetOpen ? 'Fold the palette down' : 'Open the palette'
                  }
                  aria-expanded={sheetOpen}
                  onClick={() => setSheetOpen(!sheetOpen)}
                >
                  <Icon name="grip-horizontal" />
                </button>
              </div>
              <div className="palctl">
                <label className="sliderrow">
                  <span className="two">
                    <span>Simpler mixes</span>
                    <span>Closer colour</span>
                  </span>
                  <input
                    type="range"
                    aria-label="Simpler mixes or closer colour"
                    min={0}
                    max={LAMBDA_MAX}
                    step={0.05}
                    value={LAMBDA_MAX - (pal.lambda ?? 0)}
                    onChange={(e) => {
                      edit(
                        'Simpler mixes',
                        {
                          ...pal,
                          lambda: Math.max(0, LAMBDA_MAX - +e.target.value),
                        },
                        { key: 'switches' },
                      );
                      reoptPending.current = {
                        label: 'Simpler mixes',
                        token: history.token(),
                      };
                      setReoptTick((t) => t + 1);
                    }}
                  />
                </label>
                <fieldset className="matchmode">
                  <legend>Match colours</legend>
                  <div className="segctl" role="radiogroup">
                    {(
                      [
                        ['baseline', 'Keep hue'],
                        ['none', 'Closest colour'],
                      ] as const
                    ).map(([v, text]) => (
                      <label key={v}>
                        <input
                          type="radio"
                          name="matchMode"
                          value={v}
                          checked={(params.matchMode ?? 'baseline') === v}
                          onChange={() => void chooseMatchMode(v, text)}
                        />
                        <span>{text}</span>
                      </label>
                    ))}
                  </div>
                  {keptEdits === (params.matchMode ?? 'baseline') && (
                    <p className="hint" role="status">
                      Your colour edits are kept, so the texture&apos;s colours
                      were not redone.
                    </p>
                  )}
                  <p className="hint">
                    Keep hue: colours the printer can&apos;t reach keep their
                    hue and change lightness or strength. Closest colour: the
                    nearest printable colour, which can shift the hue.
                  </p>
                </fieldset>
                {source && (
                  <label className="sliderrow">
                    <span className="two">
                      <span>
                        Palette colours: <b>{tex.paletteSize}</b>
                      </span>
                    </span>
                    <input
                      type="range"
                      aria-label="Palette colours"
                      min={2}
                      max={maxPaletteColors(printer.physicalSlots)}
                      step={1}
                      value={tex.paletteSize}
                      {...holdTex}
                      onChange={(e) =>
                        setTex({ ...tex, paletteSize: +e.target.value })
                      }
                    />
                  </label>
                )}
              </div>
              {lessCertain > 0 && (
                <p className="certnote" role="status">
                  <Icon name="circle-alert" size={16} />
                  <span>
                    {lessCertain} colour{lessCertain === 1 ? '' : 's'} less
                    certain: {joinNames(uncalUsed)}{' '}
                    {uncalUsed.length > 1 ? 'are' : 'is'} not calibrated.
                  </span>
                </p>
              )}
            </header>
            <div className="leftscroll">
              <PalettePanel
                rows={rowList}
                selected={selected}
                onSelect={select}
                onLock={onLock}
                mixFilaments={fset.filaments}
                calStates={calStates}
                freezeOrder={editingTarget}
                order={order}
                farOnly={farOnly}
                hidden={hidden}
                active={active}
                onActive={setActive}
                onHover={setHover}
                onToggleHidden={toggleHidden}
                onClearSelection={() => setSelected([])}
                onMerge={() =>
                  edit(
                    `Merge ${selected.length} colours`,
                    mergeMany(pal, selected),
                    { solve: 'missing', extra: { selected: [] } },
                  )
                }
              />
              <div className="tools">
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
                          {...holdTex}
                          onChange={(e) => {
                            const v = +e.target.value;
                            if (v >= 5 && v <= 250)
                              setTex({ ...tex, sizeMm: v });
                          }}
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
              </div>
            </div>
          </aside>
        )}
        <section className="stage">
          {error && (
            <div className="error stageerr" role="alert">
              {error}
            </div>
          )}
          <StorageNotice />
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
                topProcess={proc}
                hidden={hiddenExtruders}
                highlight={highlight}
                resetTick={resetTick}
                light={{ id: effLight.id, dir: dirOf(effLight) }}
                onLayFace={
                  laying
                    ? (n) => {
                        orient('Lay on face', mulRot(rot, layOnFaceRot(n)));
                        setLaying(false);
                      }
                    : undefined
                }
                onPickRegion={(e) => {
                  if (e === null) return setActive(null);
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
                    ? `Painted (${model.sourcePalette.length} colours)`
                    : 'Painted'
                }
                onResetView={() => setResetTick((t) => t + 1)}
                light={effLight.id}
                onLight={pickLight}
              />
              <OrientBar
                laying={laying}
                rotated={!isIdentityRot(rot)}
                onLay={() => setLaying((v) => !v)}
                onTip={(axis, deg) =>
                  orient('Tip model', rotated(rot, axis, deg))
                }
                onTurn={(deg) => orient('Turn model', rotated(rot, 'z', deg))}
                onReset={() => orient('Reset orientation', ROT_IDENT)}
              />
              {!presetOf(effLight.id).headlight && (
                <LightDial
                  dir={dirOf(effLight)}
                  onChange={(d) =>
                    changeLight({
                      ...effLight,
                      dirs: { ...effLight.dirs, [effLight.id]: d },
                    })
                  }
                  onReset={() => {
                    const dirs = { ...effLight.dirs };
                    delete dirs[effLight.id];
                    changeLight({ ...effLight, dirs });
                  }}
                />
              )}
            </>
          ) : (
            <EmptyState
              status={processing ? 'Processing…' : busy ? 'Loading…' : null}
              landing={landing}
              guide={
                showGuide ? (
                  <SetupGuide
                    printerName={printer.name}
                    setName={setLabel}
                    filaments={filamentLine(fset.filaments)}
                    onChange={() => setShowPrinter(true)}
                    onCalibrate={() => {
                      closeGuide();
                      setShowCal(true);
                    }}
                    onUseEstimates={closeGuide}
                    onLoadSetup={mySetup.choose}
                  />
                ) : undefined
              }
              onChangeSet={() => setShowPrinter(true)}
              onOpen={() => fileInput.current?.click()}
              onExample={() => void loadExample()}
              onCalibrate={() => setShowCal(true)}
              onFiles={(fs) => void openFiles(fs)}
            />
          )}
          {exportWaiting && <ExportWait onCancel={cancelExportWait} />}
          {lateEstimate !== null && (
            <div
              className="stageinfo"
              role="status"
              data-testid="late-estimate"
              style={{ top: 'calc(var(--s-2) + 3rem)' }}
            >
              <span>
                A finished estimate found a closer match for {lateEstimate}{' '}
                {lateEstimate === 1 ? 'colour' : 'colours'}.
              </span>
              <button
                type="button"
                className="ui-btn"
                onClick={() => {
                  // the colours the notice counted: the same solve, applied
                  history.commit(
                    {
                      ...history.state,
                      pal: { ...pal, recipes: solveAgain() },
                    },
                    'Update colours for the new estimate',
                  );
                  setLateEstimate(null);
                  setExported(null);
                  setShowChecklist(false);
                }}
              >
                Apply (you&apos;ll need to export again)
              </button>
              <button
                type="button"
                className="ui-btn ghost"
                onClick={() => {
                  // kept: the guard stays on for every later table, so no route changes these colours silently
                  setLateEstimate(null);
                  setExported({
                    hash: recipesHash(pal.recipes),
                    epoch: tableEpoch,
                  });
                }}
              >
                Keep what you exported
              </button>
            </div>
          )}
          {corrHeld > 0 && (
            <div
              className="stageinfo"
              role="status"
              data-testid="corr-held"
              style={{ top: 'calc(var(--s-2) + 3rem)' }}
            >
              <span>
                {corrHeld} print correction{corrHeld === 1 ? '' : 's'} from an
                earlier version {corrHeld === 1 ? 'is' : 'are'} on hold because
                it is not known which filaments {corrHeld === 1 ? 'it' : 'they'}{' '}
                {corrHeld === 1 ? 'was' : 'were'} recorded for.
              </span>
              <button
                type="button"
                className="ui-btn"
                onClick={() =>
                  setInfo(
                    `Attached ${Corr.attachQuarantine()} corrections to ${fset.name}.`,
                  )
                }
              >
                Use for {fset.name}
              </button>
              <button
                type="button"
                className="ui-btn ghost"
                onClick={() => Corr.discardQuarantine()}
              >
                Discard
              </button>
            </div>
          )}
          {fitsHeld > 0 && (
            <div
              className="stageinfo"
              role="status"
              data-testid="fits-held"
              style={{
                top: `calc(var(--s-2) + ${corrHeld > 0 ? 6 : 3}rem)`,
              }}
            >
              <span>
                {fitsHeld} calibration fit{fitsHeld === 1 ? '' : 's'} from an
                earlier version {fitsHeld === 1 ? 'is' : 'are'} on hold because
                it is not known which filament set{' '}
                {fitsHeld === 1 ? 'it' : 'they'}{' '}
                {fitsHeld === 1 ? 'was' : 'were'} made for. Each filament set
                now keeps its own calibration.
              </span>
              <button
                type="button"
                className="ui-btn"
                onClick={() => {
                  void Sets.attachQuarantinedFits().then(
                    ({ attached: n, kept }) => {
                      const keptNote = kept.length
                        ? ` ${kept.join(', ')} ${kept.length === 1 ? 'was' : 'were'} not changed, because ${kept.length === 1 ? 'it is' : 'they are'} already calibrated in ${fset.name}; the older fit stays on hold.`
                        : '';
                      setInfo(
                        (n
                          ? `Attached ${n} calibration fit${n === 1 ? '' : 's'} to ${fset.name}.`
                          : kept.length
                            ? ''
                            : `None of the held fits is for a filament in ${fset.name}.`) +
                          keptNote,
                      );
                    },
                  );
                }}
              >
                Use for {fset.name}
              </button>
              <button
                type="button"
                className="ui-btn ghost"
                onClick={() => Sets.discardQuarantinedFits()}
              >
                Discard
              </button>
            </div>
          )}
          {info && (
            <div className="stageinfo" role="status">
              <span>{info}</span>
              <button
                type="button"
                className="iconbtn"
                aria-label="Dismiss"
                onClick={() => setInfo(null)}
              >
                <Icon name="x" />
              </button>
            </div>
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
        {model && (
          <Splitter
            value={panelWidth}
            min={PANEL_MIN}
            max={PANEL_MAX}
            onChange={(w) => setPanelWidth(clampPanel(w))}
            onReset={() => setPanelWidth(PANEL_DEFAULT)}
          />
        )}
        {model && (
          <aside className="right" aria-label="Inspector">
            {activeRow ? (
              <Inspector
                row={activeRow}
                rows={rowList}
                params={params}
                mixFilaments={fset.filaments}
                calStates={calStates}
                hidden={hidden.includes(activeRow.id)}
                onClose={() => setActive(null)}
                onLock={onLock}
                onToggleHidden={toggleHidden}
                onPick={(id, recipe) =>
                  edit('Pick mix', setRecipe(pal, groups, id, recipe))
                }
                onTarget={(id, hex) => {
                  const g = groups.find((x) => x.id === id);
                  if (g)
                    edit('Change colour', editTarget(pal, g.members, hex), {
                      solve: 'missing',
                      key: `target:${id}`,
                    });
                }}
                onEditing={setEditingTarget}
                onResetTarget={(id) => {
                  const g = groups.find((x) => x.id === id);
                  if (g)
                    edit(
                      'Reset colour',
                      restoreTargets(pal, g.members, modelTargets),
                      { solve: 'missing' },
                    );
                }}
                onCustomMix={(id, recipe) =>
                  edit('Custom mix', setCustomMix(pal, groups, id, recipe), {
                    key: `mix:${id}`,
                  })
                }
                onTransparency={onTransparency}
                onUnmerge={(id) => {
                  edit('Unmerge colours', unmerge(pal, groups, id), {
                    extra: { selected: [] },
                  });
                }}
              />
            ) : (
              <PrintSummary
                estimate={estimate}
                rows={useRows}
                layerHeight={layerHeight}
                onClose={() => setSummaryOpen(false)}
              />
            )}
          </aside>
        )}
      </main>
      {checklist && model && (
        <ExportDialog
          list={checklist}
          estimate={estimate}
          rows={useRows}
          cal={calStates}
          fileName={`${name}${exportSuffix}.3mf`}
          build={buildExport}
          save={saveExport}
          onClose={() => setShowChecklist(false)}
        />
      )}
      {showPrinter && (
        <PrinterPanel
          cal={calStates}
          onClose={() => setShowPrinter(false)}
          onCalibrate={() => {
            setShowPrinter(false);
            setShowCal(true);
          }}
        />
      )}
      {showCal && <CalibrationDialog onClose={() => setShowCal(false)} />}
      {showSwatchCal && swatch && (
        <CalibrationDialog
          swatch={swatch}
          onApplied={() => reoptimizeAll('Update colours for the calibration')}
          onClose={() => setShowSwatchCal(false)}
        />
      )}
      <StatusBar
        trust={
          <TrustChip
            trust={trust}
            notes={notes}
            cal={calStates}
            filaments={fset.filaments}
            onCalibrate={() => setShowCal(true)}
            blackMix={Object.values(pal.recipes).some(
              (r) => hasRecipe(r) && mixesBlackWithColour(r),
            )}
          />
        }
        note={debug ? `Colour table ${TABLE_VERSION}` : undefined}
        noteTip={debug ? `Colour table ${TABLE_VERSION}.` : undefined}
        layerHeight={layerHeight}
        walls={walls}
        credits={<Credits open={creditsOpen} onOpenChange={setCreditsOpen} />}
      />
    </div>
  );
}
