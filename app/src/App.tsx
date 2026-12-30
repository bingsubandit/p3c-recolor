import { LoadError } from './lib/load/job';
import { convertInWorker, readTextured, readThreemf } from './lib/load/run';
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
import './styles/frame.css';
import './styles/setup.css';
import './styles/export.css';
import './styles/objects.css';
import './styles/phone.css';
import { usePhoneLayout } from './hooks/usePhoneLayout';
import {
  PalettePanel,
  PaletteTools,
  type LayerOrder,
  type Row,
  wantedDark,
  wantedPercent,
} from './components/PalettePanel';
import { Inspector } from './components/Inspector';
import { PrintSummary } from './components/PrintSummary';
import { darkHex, getDarkVersion, subscribeDark } from './lib/calibratedDark';
import { SetupPanel } from './components/SetupPanel';
import { useClearSetup } from './components/ClearSetup';
import type { Repair } from './lib/userState/clear';
import { Icon } from './components/Icon';
import { Section } from './ui/Section';
import { ExportDialog } from './components/ExportDialog';
import { ExportWait } from './components/ExportWait';
import {
  ROT_IDENT,
  isIdentityRot,
  layOnFaceRot,
  mulRot,
  rotated,
  type Rot,
} from './lib/orientation';
import { buildChecklist } from './lib/exportChecklist';
import { CalibrationDialog } from './components/CalibrationDialog';
import {
  saveSwatch,
  swatchHint,
  useSwatchPlan,
} from './components/SwatchPrint';
import { hasFittingSwatch } from './lib/calibration/cardPlanStore';
import { Popover } from './ui/Popover';
import { Slider } from './ui/Slider';
import { Button, IconButton, LinkButton } from './ui/Button';
import { FilePicker } from './ui/Pickers';
import { TextField } from './ui/Field';
import { Segmented } from './ui/Choice';
import { Example } from './ui/Example';
import { ExamplesDialog } from './components/ExamplePicker';
import {
  EXAMPLES,
  fetchExample,
  withGlass,
  type ExampleModel,
} from './lib/examples';
import { HistoryButtons, TopBar } from './components/TopBar';
import { SetupChip } from './components/SetupChip';
import { LightPanel, StageRail, ViewSwitch } from './components/StageTools';
import { FactsLine } from './components/FactsLine';
import { Message } from './ui/Message';
import { RefineStatus } from './components/RefineStatus';
import type { MenuDef, MenuEntry } from './ui/Menu';
import { Nested, useExclusive } from './hooks/useExclusive';
import { setupStatus, type Ring } from './lib/setupStatus';
import { storageNotice, subscribeStorageFailure } from './lib/state/storage';
import { lostCalibrationText } from './lib/lostCalibrationText';
import { Splitter } from './components/Splitter';
import { StorageNotice } from './components/StorageNotice';
import { RebakeBanner } from './components/RebakeBanner';
import { useRecalculation } from './components/useRecalculation';
import { Credits } from './components/Credits';
import { GettingStarted } from './components/GettingStarted';
import { useViewerLight } from './hooks/useViewerLight';
import { dirOf } from './lib/viewerLightPrefs';
import { LIGHT_PRESETS, type LightDir } from './lib/viewerLighting';
import { EmptyState } from './components/EmptyState';
import { SetupCard } from './components/SetupCard';
import { filamentKey, identityOfLegacy } from './lib/userState/identity';
import { trustState } from './lib/trust';
import { bindUndoKeys } from './lib/undo/keys';
import { useGesture, useHistory } from './lib/undo/react';
import { createRecordSync } from './lib/state/persist';
import type { ModelRef, TexParams } from './lib/undo/modelRef';
import {
  cachedView,
  identityColours,
  localAssignments,
  localIds,
  localRecord,
  ownSeeThrough,
  placedObject,
  sceneAreas,
  sceneColours,
  type PlacedObject,
} from './lib/scene/scene';
import { apartNote } from './lib/scene/outline';
import { canSplit, splitObject } from './lib/scene/split';
import { isShare, shareOf } from './lib/scene/share';
import {
  coversModel,
  restoredObject,
  storedFits,
  storedProject,
  splitFile,
  stem,
} from './lib/scene/project';
import {
  joinObject,
  objectHasEdits,
  plateHasEdits,
  removeObject,
  unshareSeeThrough,
} from './lib/scene/join';
import { layoutOf } from './lib/scene/layout';
import {
  modelsIn,
  platesIn,
  readModel,
  type ReadModel,
} from './lib/scene/read';
import { droppedByJoin, type Dropped } from './lib/threemf/assemble';
import type { RawModel } from './lib/threemf/load';
import { ObjectPicture, ObjectsList } from './components/ObjectsList';
import { useThumbnails } from './hooks/useThumbnails';
import {
  Chip,
  DropTargets,
  Sheet,
  SheetPage,
  Toggle,
  Toolbar,
  type SheetSnap,
} from './ui';
import { useShallow } from './hooks/useShallow';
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
import { processOf } from './lib/printEstimate';
import { bedOf } from './lib/printers/bed';
import { usePrintEstimate } from './hooks/usePrintEstimate';
import { useOrientation } from './hooks/useOrientation';
import { loadPrepared } from './lib/orient/run';
import { calibratedElsewhere, printerShortName } from './lib/setNotes';
import { isDebug } from './lib/debug';
import {
  ensureSlopes,
  ensureTopRecipes,
  hurryBackground,
  slopedRecipesNeeded,
  topRecipesReady,
} from './lib/topRecipe';
import { exportScene, sceneTopRecipesOf } from './lib/threemf/export';
import { installFlatTop } from './lib/flatTopPreview';
import { hexToLin } from './lib/color';
import * as Sets from './lib/sets';
import type { SetupState } from './lib/sets';
import { isUntouchedDefault } from './lib/defaultSets';
import { useMySetup } from './components/MySetup';
import {
  followOtherTabs,
  hydrateFromStoredUserState,
  startUserStateMirror,
} from './lib/userState/runtime';
import {
  P3C_ID,
  printerComparable,
  printerKey,
  processSettings,
  templateOf,
} from './lib/printers';
import { maxPaletteColors } from './lib/printers/slots';
import * as Cal from './lib/calibration/store';
import {
  cancelRefine,
  requestRefine,
  getRefineBusy,
  subscribeRefineBusy,
} from './lib/calibration/refine';
import * as Corr from './lib/corrections';
import { changedColours, forceChange, recipesHash } from './lib/exportGuard';
import { saveFile } from './lib/download';
import { freshPalette } from './lib/paletteFresh';
import { deepEqual } from './lib/undo/equal';
import {
  buildGroups,
  errorCurve,
  reachGroups,
  groupDe,
  mergeMany,
  setTransparency,
  setRecipe,
  editTarget,
  meanTarget,
  restoreTargets,
  remapLocks,
  solve,
  summarize,
  setCustomMix,
  type SeeThroughSlotFn,
  unmerge,
  type PaletteState,
  type Transparency,
} from './lib/palette';
import { isStale, refreshStale } from './lib/staleRefresh';
import { partOfGroup, seeMatchOf } from './lib/sheetOf';
import { ErrorCurve } from './components/ErrorCurve';
import { PRINT_TOLERANCE_DE } from './lib/matchLevel';
import { LAMBDA_MAX, setMappingMode } from './lib/onestep/solve';
import { Viewer, type ViewMode, type WantedPart } from './components/Viewer';
import { PEEL_ON, peelPrint } from './lib/peelSetup';
import { resolveSeeThrough, resolveSeeThroughSlot } from './lib/seeThrough';
import { exportInWorker } from './lib/threemf/exportRun';
import {
  addFilesLabel,
  appWarnings,
  canAddSpool,
  type WarningAction,
} from './lib/warnings';
import {
  intake,
  isModelName,
  isReady,
  withCompanions,
  type Given,
  type IntakeError,
} from './lib/files/intake';
import { takerOf } from './lib/files/taker';
import { leaf } from './lib/files/names';
import type { MissingKind } from './lib/textured/types';
import { WarningChip } from './components/Warnings';
import { useSeeThrough } from './hooks/useSeeThrough';
import {
  DEFAULT_CONVERT,
  extOf,
  isSupportedName,
  isTexturedName,
  type InputFile,
  type SourceMesh,
} from './lib/io';
import {
  coveringOptics,
  quickOptics,
  setHasTranslucent,
} from './lib/previewOptics';
import { makeStubModel } from './lib/stubModel';
import {
  DEFAULT_PARAMS,
  TABLE_VERSION,
  assignmentFor,
  displayHex,
  getTableEpoch,
  hasRecipe,
  mixesBlackWithColour,
  usesHandOnly,
  recipeKey,
  getTopEpoch,
  subscribeTop,
  subscribeTable,
  type MatchMode,
  type OptimizerParams,
} from './lib/optimizer';
import type { ColorAssignment, LoadedModel, Recipe } from './lib/types';
import { useSessionAutosave } from './hooks/useSessionAutosave';
import {
  PANEL_DEFAULT,
  LEFT_MAX,
  LEFT_MIN,
  clampLeft,
  PANEL_MAX,
  PANEL_MIN,
  clampPanel,
  clearProject,
  deleteProjectFiles,
  FILES_KEY,
  loadProjectFiles,
  loadSession,
  saveProjectFiles,
  SESSION_VERSION,
  type ProjectState,
  type SessionState,
  type StoredFile,
} from './lib/state/session';
import { expectedModel, waitOver } from './lib/state/opening';

/** Fresh palette state for a plate, with its recipes solved; see `freshPalette` for what is kept from `keep`. */
function initPalette(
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
function withSource(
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

/** A file dragged over the page: the zones stay while its events keep coming. */
const DRAG_QUIET_MS = 300;

// what one object sees of the plate's values (lib/scene/scene.ts)
const objectAssignments = cachedView(localAssignments);
const objectExtruders = cachedView((c, ids: number[]) => localIds(c, ids));
const objectRecipes = cachedView((c, r: Record<number, Recipe>) =>
  localRecord(c, r),
);
const objectColours = cachedView(
  (c, r: Record<number, [number, number, number]>) => localRecord(c, r),
);

const objectWanted = cachedView((c, r: Record<number, WantedPart>) =>
  localRecord(c, r),
);

const objectTargets = cachedView((c, r: Record<number, string>) =>
  localRecord(c, r),
);
const objectShown = cachedView((c, r: Record<number, string>) =>
  localRecord(c, r),
);

const toFile = (f: StoredFile) => new File([f.data], f.name);
const ACCEPT =
  '.zip,.3mf,.glb,.gltf,.bin,.obj,.mtl,.ply,.fbx,.png,.jpg,.jpeg,.webp,.bmp';
const NOT_A_MODEL = 'Use 3MF, GLB, glTF, OBJ, PLY, FBX or ZIP.';
const tick = () => new Promise<void>((r) => setTimeout(r, 30));
/** how long a message that asks for nothing stays */
/** how long "Setup cleared, Undo" stays; Ctrl+Z undoes it until something else is done */
const UNDO_CLEAR_MS = 20_000;
const MESSAGE_MS = 6000;

interface Problem {
  text: string;
  /** the raw reason, folded away */
  detail?: string;
  /** offer the file picker */
  openAnother: boolean;
  /** or a picker for the files the model lacks, which tries again with them */
  addFiles?: {
    label: string;
    kinds: readonly MissingKind[];
    take: (files: File[]) => void;
  };
}

/** announces a recalculated calibration */
const UPDATED = 'Colours updated';

export default function App({
  repaired = 'none',
}: {
  /** what the start did with a change to the setup that a closed tab left half done */
  repaired?: Repair;
}) {
  const [history] = useState(() =>
    createProjectHistory(emptyDoc(DEFAULT_PARAMS, Sets.getSetupState())),
  );
  const {
    state: { objects, pal, hidden, params, selected, active },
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
  // the object picked in the list or on the plate; `filter`: the palette lists its colours only
  const [pick, setPick] = useState<{ id: number; filter: boolean } | null>(
    null,
  );
  const several = objects.length > 1;
  // several objects, or one split from a file, are put on plates; one whole model keeps its place in its file
  const placed = several || (!!objects[0] && isShare(objects[0].source.loaded));
  // the Objects list: of several, and of one that can be split
  const listShown = several || objects.some(canSplit);
  const picked = (several && objects.find((o) => o.id === pick?.id)) || null;
  // what Rotate and the texture controls act on: with none picked, the last one added
  const object = picked ?? objects[objects.length - 1] ?? null;
  const modelRef = object?.source ?? null;
  // the project's name: files are named after it. All split from one file: that file's
  const fileName = splitFile(objects);
  const name = fileName ?? objects[0]?.name ?? 'model';
  const more = fileName === undefined && several ? objects.length - 1 : 0;
  // as the top bar and the export dialog name it, and the exported file
  const title = more ? `${name} + ${more}` : name;
  const exportBase = more ? `${name}+${more}` : name;
  const [sheetTab, setSheetTab] = useState<'palette' | 'objects'>('palette');
  // objects being read for the plate
  const [adding, setAdding] = useState(0);
  const addQueue = useRef(Promise.resolve());
  const addAbort = useRef(new AbortController());
  // print orientation (lib/orientation.ts): the one rotation everything angle-dependent, the preview and the export use
  const rot = object?.rot ?? ROT_IDENT;
  // changes only when an object comes, goes or gets another source or colour map: not when one is turned
  const shapes = useShallow(objects.flatMap((o) => [o.source, o.colours]));
  // the texture controls belong to the picked object of several
  const source = several && !picked ? null : (modelRef?.source ?? null);
  const texInfo = modelRef?.texInfo ?? null;
  const [rotating, setRotating] = useState(false);
  // the project store follows the files of the plate's objects, whoever changed them (open, Clear, undo)
  const fileSync = useMemo(
    () =>
      createRecordSync(
        {
          put: saveProjectFiles,
          delete: (record) =>
            record === FILES_KEY && !history.state.objects.length
              ? clearProject()
              : deleteProjectFiles(record),
        },
        FILES_KEY,
      ),
    [history],
  );
  useEffect(() => {
    const sync = () =>
      fileSync.sync(history.state.objects.map((o) => o.source.files));
    return history.subscribe(sync);
  }, [history, fileSync]);
  const [hover, setHover] = useState<number | null>(null);
  // read once, before the first render: a stored model draws the editor's frame at once
  const [atStart] = useState(loadSession);
  const [expected, setExpected] = useState(() => expectedModel(atStart));
  const [panelWidth, setPanelWidth] = useState(atStart.prefs.panelWidth);
  // the palette panel's width; undefined = the stylesheet's default
  const [leftWidth, setLeftWidth] = useState(atStart.prefs.leftWidth);
  // false until the stored session has been applied: nothing is autosaved before that
  const [hydrated, setHydrated] = useState(false);
  /** the stored setup is in: before that the chip would show the default set and change under the pointer */
  const [setupRead, setSetupRead] = useState(false);
  // the build plate under the model: a device preference, no undo step
  const [showPlate, setShowPlate] = useState(true);
  /** stored project state applied by the next setLoaded (restore on load) */
  const restoreRef = useRef<ProjectState | null>(null);
  const [info, setInfoState] = useState<{
    text: string;
    sticky?: boolean;
    warn?: boolean;
    undo?: () => void;
  } | null>(null);
  const setInfo = useCallback(
    (
      text: string | null,
      o?: { sticky?: boolean; warn?: boolean; undo?: () => void },
    ) => setInfoState(text === null ? null : { text, ...o }),
    [],
  );
  // a message that asks for nothing goes by itself
  useEffect(() => {
    if (!info || info.sticky) return;
    const t = setTimeout(() => setInfoState(null), MESSAGE_MS);
    return () => clearTimeout(t);
  }, [info]);
  /** said after a transparent filament was added, for the model that was open then */
  const [spoolNote, setSpoolNote] = useState<{
    text: string;
    model: LoadedModel;
    parts: boolean;
  } | null>(null);
  /** rows "Show parts" points at */
  const [marked, setMarked] = useState<ReadonlySet<number>>();
  useEffect(() => {
    if (active !== null) setMarked(undefined);
  }, [active]);
  const [problem, setProblem] = useState<Problem | null>(null);
  const fail = useCallback(
    (
      text: string,
      detail?: string,
      openAnother = false,
      addFiles?: Problem['addFiles'],
    ) => setProblem({ text, detail, openAnother, addFiles }),
    [],
  );
  const [order, setOrder] = useState<LayerOrder>('model');
  const [farOnly, setFarOnly] = useState(false);
  const corrVersion = useSyncExternalStore(Corr.subscribe, Corr.getVersion);
  const corrFile = useRef<HTMLInputElement>(null);
  const mySetup = useMySetup((text, o) =>
    o?.error ? fail(text, o.detail) : setInfo(text, o),
  );
  const [showCal, setShowCal] = useState(false);
  const [showSwatchCal, setShowSwatchCal] = useState(false);
  const [showChecklist, setShowChecklist] = useState(false);
  // a new orientation (also by undo) makes an open export checklist out of date
  useEffect(() => setShowChecklist(false), [rot]);
  // the print summary, opened from the facts line
  const [summaryOpen, setSummaryOpen] = useState(false);
  useEffect(() => {
    if (active !== null) setSummaryOpen(false);
  }, [active]);
  // flat tops of the preview: the layer model of the recipe printed there (the export is not affected)
  useEffect(() => installFlatTop(), []);
  const [creditsOpen, setCreditsOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [resetTick, setResetTick] = useState(0);
  const [showPrinter, setShowPrinter] = useState(false);
  useExclusive(showPrinter, () => setShowPrinter(false));
  // what a warning's action asks of the spools; forgotten with the panel
  const [spoolRequest, setSpoolRequest] = useState<WarningAction | null>(null);
  useEffect(() => {
    if (!showPrinter) setSpoolRequest(null);
  }, [showPrinter]);
  useExclusive(summaryOpen, () => setSummaryOpen(false));
  // phone: the palette is a bottom sheet that can be folded down to its header
  const [sheetSnap, setSheetSnap] = useState<SheetSnap>('half');
  const phone = usePhoneLayout();
  /** phone: the pages of the sheet that are not a colour or the print summary */
  const [sheetPage, setSheetPage] = useState<'settings' | 'light' | null>(null);
  const raiseSheet = () => setSheetSnap((v) => (v === 'peek' ? 'half' : v));
  // on a phone a colour opens in the sheet: it comes up, and the print summary makes room
  useEffect(() => {
    if (phone && active !== null) {
      raiseSheet();
      setSummaryOpen(false);
      setSheetPage(null);
    }
  }, [phone, active]);
  // a target picker is open in the inspector: the palette rows keep their places
  const [editingTarget, setEditingTarget] = useState(false);
  /** a colour being dragged in the picker: only the model's faces of that row follow it until its mix is solved */
  const [preview, setPreview] = useState<{ id: number; hex: string } | null>(
    null,
  );
  // table swaps (calibration) re-render previews like corrections do
  const tableEpoch = useSyncExternalStore(subscribeTable, getTableEpoch);
  // active printer profile / filament set (changes swap the optimizer table)
  const setupVersion = useSyncExternalStore(
    Sets.subscribeSetup,
    Sets.getSetupVersion,
  );
  // a stored table was replaced by the colours of a newer calibration
  const coloursChanged = useSyncExternalStore(
    Sets.subscribeSetup,
    Sets.getColoursChanged,
  );
  useEffect(() => {
    if (coloursChanged) setInfo('Colours updated to your newest calibration');
  }, [coloursChanged, setInfo]);
  useRecalculation(
    hydrated ? setupVersion : undefined,
    showCal || showSwatchCal || showChecklist,
    (undo) => setInfo(UPDATED, { sticky: true, undo }),
  );
  const lost = useSyncExternalStore(
    Sets.subscribeSetup,
    Sets.getLostCalibration,
  );
  useEffect(() => {
    if (lost) setInfo(lostCalibrationText(lost), { sticky: true, warn: true });
  }, [lost, setInfo]);
  const printer = Sets.activePrinter();
  const [bedX0, bedY0, bedX1, bedY1] = bedOf(printer).bbox;
  const printProcess = processSettings(printer);
  const fset = Sets.activeSet();
  /** the process of one object: the printer's, with what the object's file sets */
  // (several objects print at the printer's layer height: a file's own is dropped, lib/threemf/assemble.ts)
  const processFor = (m: LoadedModel) => {
    const own = (m.raw as { settings?: Record<string, string> } | undefined)
      ?.settings;
    if (!own || !placed) return processOf(printProcess.settings, own);
    const { layer_height: _dropped, ...rest } = own;
    return processOf(printProcess.settings, rest);
  };
  const objectSettings = (
    modelRef?.loaded.raw as { settings?: Record<string, string> } | undefined
  )?.settings;
  const proc = useMemo(
    () => processOf(printProcess.settings, objectSettings),
    [printProcess.settings, objectSettings],
  );
  // each object as it lies on the bed; turning it is work done off the main thread
  const {
    objects: oriented,
    frames,
    settled,
  } = useOrientation(
    objects.map((o) => {
      const base = o.source.loaded;
      // the mixes decide the top faces only where a mesh is placed more than once
      const mixKeys: Record<number, string> = {};
      for (const e of base.repeats?.flatMap((r) => r.exts) ?? []) {
        const r = pal.recipes[o.colours[e] ?? e];
        if (r) mixKeys[e] = recipeKey(r);
      }
      return { id: o.id, base, rot: o.rot, process: processFor(base), mixKeys };
    }),
  );
  const model = oriented[0]?.model ?? null;
  // every object as it lies, known once its orientation is done; where the objects of several go
  const lying = useShallow(oriented.map((o) => (o.result ? o.model : null)));
  const layout = useMemo(
    () => layoutOf(lying, templateOf(printer).settings),
    [lying, printer],
  );
  const loadedModels = useShallow(
    listShown ? objects.map((o) => o.source.loaded) : [],
  );
  const pictureOf = useThumbnails(loadedModels);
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
    ? calibratedElsewhere(Sets.shownStatus(), printerKey(printer))
    : undefined;
  // the automatic estimate of the set: finished, provisional (quick preview while it runs) or simplified (failed)
  const estimateState = useSyncExternalStore(
    Sets.subscribeEstimate,
    Sets.getEstimateState,
  );
  const trust = useMemo(() => {
    const status = Sets.shownStatus();
    return trustState(status, {
      tableMissing: Sets.fitsNotInUse(),
      estimate: estimateState,
      otherPrinter: !!calibratedOn,
      calibratedOn: calibratedOn && printerShortName(calibratedOn),
      // a set of your own is calibrated filament by filament; the note says so while some filament is an estimate
      edited: !Sets.usesShippedTable(fset) && status.some((f) => !f.calibrated),
    });
  }, [
    fset,
    setupVersion,
    calActive,
    tableEpoch,
    printer,
    calibratedOn,
    estimateState,
  ]);
  // calibration state of every filament of the set (per filament, from the stored optics)
  const calStates = useMemo(
    () =>
      filamentCalStates(
        Sets.shownStatus(),
        printerComparable(printer) ? printerKey(printer) : undefined,
      ),
    [fset, setupVersion, calActive, tableEpoch, printer],
  );
  const rebake = useSyncExternalStore(Sets.subscribeRebake, Sets.getRebake);
  const notStored = useSyncExternalStore(
    subscribeStorageFailure,
    storageNotice,
  );
  const lastRings = useRef<ReadonlyMap<string, Ring>>(undefined);
  // while a new table is being made active the stored state says nothing true: the last one is shown
  const updating = rebake
    ? { progress: rebake.frac }
    : estimateState === 'provisional' || Sets.isApplyingSetup()
      ? { progress: null }
      : null;
  const setup = setupStatus({
    setName: fset.name,
    cal: calStates,
    keys: fset.filaments.map((x) => filamentKey(identityOfLegacy(x))),
    // a damaged store moved aside loses nothing of this session
    notSaved: !!notStored && notStored !== 'set-aside',
    updating,
    notInUse: Sets.fitsNotInUse(),
    rough: estimateState === 'simplified',
    calibratedOn: calibratedOn && printerShortName(calibratedOn),
    lastRings: lastRings.current,
  });
  useEffect(() => {
    if (!updating)
      lastRings.current = new Map(setup.spools.map((s) => [s.key, s.ring]));
  });
  const hasSetup =
    !isUntouchedDefault(fset) ||
    !printer.builtin ||
    calStates.some((c) => c.state !== 'uncalibrated');
  const [mode, setMode] = useState<ViewMode>('predicted');
  const {
    light: effLight,
    change: changeLight,
    pick: pickLight,
  } = useViewerLight();
  // transparency preview: the light-model optics (calibrated or the published estimate when there is one, else the
  // cheap TD/hex quick optics; never the Monte Carlo fallback of currentModel(), which composeModel computes
  // synchronously), on by default when a filament of the set is clearly see-through; the user's choice overrides that
  const optics = useMemo(
    () =>
      calActive ? coveringOptics(Cal.currentModel(), fset) : quickOptics(fset),
    [fset, calActive, tableEpoch],
  );
  // see-through filament a see-through group prints in (a ref, so callbacks made once see the set)
  const seeSlot: SeeThroughSlotFn = (t, colour) =>
    resolveSeeThrough(t, colour, fset.filaments);
  const seeSlotRef = useRef(seeSlot);
  seeSlotRef.current = seeSlot;
  const seeFn: SeeThroughSlotFn = useCallback(
    (t, colour) => seeSlotRef.current(t, colour),
    [],
  );
  const [transparencyPick, setTransparencyPick] = useState<boolean | null>(
    null,
  );
  // a part wanted see-through is shown so without a transparent filament too
  const transparency =
    transparencyPick ??
    (setHasTranslucent(fset, optics) ||
      Object.keys(pal.transparency ?? {}).length > 0);
  const peel = useMemo(
    () =>
      PEEL_ON
        ? {
            filaments: fset.filaments,
            print: peelPrint(processSettings(printer)),
          }
        : undefined,
    [fset, printer],
  );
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
  const fileInput = useRef<HTMLInputElement>(null);
  // one chooser for all: what takes the files, set when it is opened (unset: they are opened)
  const choosing = useRef<'open' | 'add' | ((files: File[]) => void)>('open');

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
        // a recipe the stored table can't draw is re-solved by the stale check below; missing ones solved here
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

  // A palette is solved on the table in effect, so a model is installed only once the stored setup's table is:
  // the old spools' table is fetched, and mixes solved before it arrives can be drawn by it too, so nothing
  // would mark them stale.
  const [startup] = useState(() => {
    let done = () => {};
    const restored = new Promise<void>((resolve) => (done = resolve));
    return { restored, done };
  });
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
      retry?: (more: File[]) => void,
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
            files ??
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

  const openFiles = useCallback(
    async (given: Given, restoring = false, glass?: string) => {
      // before anything here clears the message
      const pending = problemRef.current;
      let files: File[];
      let container: string | undefined;
      // only a ZIP or a folder is read first: plain files are taken on at once
      if (isReady(given)) files = given;
      else {
        const mine = ++loadSeq.current;
        setProblem(null);
        setBusy(true);
        try {
          ({ files, container } = await intake(given));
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
      if (complete) return complete.apart();
      if (!ok.length || (container && !ok.some((f) => isModelName(f.name)))) {
        fail(
          `${container ?? files[0]?.name ?? 'This file'} is not a model`,
          NOT_A_MODEL,
          true,
        );
        return;
      }
      const seq = ++loadSeq.current;
      // before the first await: a message about a file given meanwhile is to stay
      setProblem(null);
      // another model: what is still being converted or restored is not wanted any more
      cancelConversion();
      texSeq.current++;
      texStep.current.running = false;
      setProcessing(false);
      if (!restoring) restoreRef.current = null;
      addAbort.current.abort();
      addAbort.current = new AbortController();
      const threemf = ok.find((f) => extOf(f.name) === '3mf');
      if (threemf) {
        const bytes = await threemf.arrayBuffer();
        await openBytes(bytes, leaf(threemf.name), seq, glass);
        return;
      }
      const main = ok.find((f) => isTexturedName(f.name));
      if (!main) {
        // the read this one replaced does not end it any more
        setBusy(false);
        fail(
          'Add the model file too',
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
        await runTextured(inputs, p, name, stored, undefined, (more) =>
          openRef.current(withCompanions(own, more)),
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
  const problemRef = useRef<Problem['addFiles']>(undefined);
  problemRef.current = problem?.addFiles;
  const companionsRef = useRef<
    (
      files: File[],
      pending: Problem['addFiles'],
    ) =>
      { apart: () => void; inTurn: (seq: number) => Promise<void> } | undefined
  >(() => undefined);
  const openRef = useRef((_: File[]) => {});
  openRef.current = (files) => void openFiles(files);

  const [showExamples, setShowExamples] = useState(false);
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
   * Objects onto the plate, one undo step. A file with several plates, open or added, is split: its arrangement on
   * them is lost. One that cannot be split cannot be joined: nothing changes then.
   */
  const addNow = async (
    given: Given,
    seq: number,
    pending: Problem['addFiles'],
    glass?: string,
  ) => {
    // cancelled or replaced while it waited its turn
    if (seq !== loadSeq.current) return;
    let files: File[];
    let container: string | undefined;
    try {
      ({ files, container } = await intake(given));
    } catch (e) {
      const what = (e as Partial<IntakeError>).what ?? 'The folder';
      fail(`${what} could not be read`, (e as Error).message);
      return;
    }
    const complete = companionsRef.current(files, pending);
    if (complete) return complete.inTurn(seq);
    const list = modelsIn(files);
    if (!list.length) {
      fail(
        `${container ?? files[0]?.name ?? 'This file'} is not a model`,
        NOT_A_MODEL,
      );
      return;
    }
    const refuse = (file: string, n: number) => fail(`${file} has ${n} plates`);
    let file = list[0].name;
    try {
      const manyPlates = new Set<ModelRef>();
      /** whether it can go on the plate, noting whether it is split for that */
      const joinable = async (ref: ModelRef, name: string) => {
        const n = isShare(ref.loaded) ? 1 : await platesIn(ref);
        if (n < 2) return true;
        if ((ref.loaded.items?.length ?? 0) < 2) {
          refuse(name, n);
          return false;
        }
        manyPlates.add(ref);
        return true;
      };
      for (const o of history.state.objects)
        if (!(await joinable(o.source, `${o.name}.3mf`))) return;
      const read = [];
      for (const m of list) {
        file = m.name;
        const r = await readModel(m, {
          mode: history.state.params.matchMode ?? 'baseline',
          signal: addAbort.current.signal,
        });
        if (!(await joinable(r.ref, m.name))) return;
        read.push({ ...r, name: stem(m.name) });
      }
      const d = history.state;
      // the model was closed or replaced meanwhile
      if (seq !== loadSeq.current || !d.objects.length) return;
      let next = { objects: d.objects, pal: d.pal, hidden: d.hidden };
      const split = (o: PlacedObject) => {
        if (manyPlates.has(o.source)) next = splitObject(next, o.id);
      };
      d.objects.forEach(split);
      for (const r of read) {
        const object = placedObject(r.ref, r.name, { tex: r.tex });
        next = { ...next, ...joinObject(next.objects, next.pal, object) };
        const joined = next.objects[next.objects.length - 1];
        next = { ...next, pal: withGlass(next.pal, joined, glass) };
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
        'Add model',
      );
      setPick({
        id: next.objects[next.objects.length - 1].id,
        filter: false,
      });
      const apart = manyPlates.size ? apartNote(next.objects) : null;
      if (apart) setInfo(apart, { warn: true });
    } catch (e) {
      const { missing } = e as Partial<LoadError>;
      if (seq === loadSeq.current && (e as Error).name !== 'AbortError')
        missing
          ? fail(`${file} could not be read`, undefined, false, {
              label: addFilesLabel(missing),
              kinds: missing,
              take: (more) => addModels([...files, ...more]),
            })
          : fail(`${file} could not be read`, (e as Error).message);
    }
  };
  const addNowRef = useRef(addNow);
  addNowRef.current = addNow;
  /** one after the other: each works on what is there when its turn comes */
  const inTurn = (job: (seq: number) => Promise<void>) => {
    const seq = loadSeq.current;
    setProblem(null);
    setAdding((n) => n + 1);
    addQueue.current = addQueue.current
      .then(() => job(seq))
      .finally(() => setAdding((n) => n - 1));
  };
  const addModels = (given: Given, glass?: string) => {
    // before inTurn clears the message
    const pending = problemRef.current;
    inTurn((seq) => addNowRef.current(given, seq, pending, glass));
  };

  /**
   * The object read again with more files among its own, one undo step, keeping its place and size. Files that
   * change nothing are kept without a step, for what is added next.
   */
  const completeNow = async (id: number, more: File[], seq: number) => {
    if (seq !== loadSeq.current) return;
    const was = history.state.objects.find((o) => o.id === id);
    if (!was?.source.files || !was.tex) return;
    try {
      const { files } = await intake(more);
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
      if (now.source !== was.source) return completeNow(id, more, seq);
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
            undo: () => undo(),
          });
      }
    } catch (e) {
      if (seq === loadSeq.current && (e as Error).name !== 'AbortError')
        fail(
          `${(e as Partial<IntakeError>).what ?? was.name} could not be read`,
          (e as Error).message,
        );
    }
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
      const take = async () => pending!.take(files);
      return { apart: () => void take(), inTurn: take };
    }
    const run = (seq: number) => completeRef.current(to, files, seq);
    return { apart: () => inTurn(run), inTurn: run };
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

  // files dragged over an open model: Add to plate or Open
  const [dragging, setDragging] = useState(false);
  const hasModel = !!model;
  if (
    expected &&
    waitOver({
      drawn: hasModel,
      started: hydrated,
      reading: busy || processing,
      objects: objects.length,
    })
  )
    setExpected(null);
  /** the stored model that is not there yet */
  const coming = hasModel ? null : expected;
  /** the editor's frame: with a model, or waiting for the stored one */
  const editor = hasModel || !!coming;
  useEffect(() => {
    if (!editor) return;
    let quiet: ReturnType<typeof setTimeout> | undefined;
    const over = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('Files')) return;
      // a dialog has its own place for files
      if (document.querySelector('dialog[open], .overlay')) return;
      e.preventDefault();
      setDragging(true);
      clearTimeout(quiet);
      quiet = setTimeout(() => setDragging(false), DRAG_QUIET_MS);
    };
    const drop = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('Files')) return;
      // beside the zones: the browser must not open the file instead of the app
      e.preventDefault();
      clearTimeout(quiet);
      setDragging(false);
    };
    window.addEventListener('dragenter', over);
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    return () => {
      clearTimeout(quiet);
      setDragging(false);
      window.removeEventListener('dragenter', over);
      window.removeEventListener('dragover', over);
      window.removeEventListener('drop', drop);
    };
  }, [editor]);

  // Startup: restore the printer setup, then the stored session (view prefs, and the last model with its
  // per-project state). Anything unreadable falls back to a clean start; autosave starts afterwards.
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      Corr.loadPersisted();
      if (repaired === 'kept')
        setInfo('Clear interrupted. Restore the earlier setup from Setup.');
      if (repaired === 'gone')
        setInfo('Clear interrupted, copy lost. Load your setup file.');
      await hydrateFromStoredUserState();
      try {
        await Sets.restoreSetup();
      } finally {
        startup.done();
      }
      // the stored setup is the first state of the timeline, not a step
      history.replace({ ...history.state, setup: Sets.getSetupState() });
      startUserStateMirror();
      setSetupRead(true);
      const stub = new URLSearchParams(location.search).has('stub');
      const sess = loadSession();
      setPanelWidth(sess.prefs.panelWidth);
      setLeftWidth(sess.prefs.leftWidth);
      setMode(sess.prefs.mode);
      setTransparencyPick(sess.prefs.transparency);
      setShowPlate(sess.prefs.plate ?? true);
      if (stub)
        setLoaded(
          {
            loaded: makeStubModel(),
            source: null,
            texInfo: null,
            files: null,
          },
          'stub_model.3mf',
          { initial: true },
        );
      else if (
        sess.project &&
        (sess.project.objects.length > 1 || sess.project.objects[0].items)
      )
        await restoreMany(sess.project);
      else if (sess.project) {
        const files = await loadProjectFiles(sess.project.objects[0].record);
        if (files) {
          restoreRef.current = sess.project;
          await openFiles(files.map(toFile), true);
          restoreRef.current = null;
        }
      }
      setHydrated(true);
    })().catch((e: unknown) => {
      // nothing is saved over the stored session, and the user is not left in an empty editor
      setExpected(null);
      throw e;
    });
  }, [setLoaded, openFiles, restoreMany]);

  /** What gets persisted (see lib/state/session.ts); null project = nothing to restore. */
  const session = useMemo(
    (): SessionState => ({
      v: SESSION_VERSION,
      prefs: {
        panelWidth,
        ...(leftWidth === undefined ? {} : { leftWidth }),
        mode,
        transparency: transparencyPick,
        ...(showPlate ? {} : { plate: false as const }),
      },
      project:
        model && objects.every((o) => o.source.files)
          ? storedProject(
              { objects, pal, params, hidden, active },
              tex,
              (ref) => (ref.files ? fileSync.recordOf(ref.files) : FILES_KEY),
              object?.id,
            )
          : null,
    }),
    [
      panelWidth,
      leftWidth,
      mode,
      transparencyPick,
      showPlate,
      model,
      object?.id,
      objects,
      pal,
      params,
      tex,
      hidden,
      active,
      fileSync,
    ],
  );
  useSessionAutosave(hydrated, session);

  // surface shares do not depend on how the objects lie on the bed
  const areas = useMemo(() => sceneAreas(objects), [shapes]);
  const apart = useMemo(() => apartNote(objects), [shapes]);
  const plateColours = useMemo(
    () => (objects.length ? sceneColours(objects) : null),
    [shapes],
  );

  // recipes of a previous filament set / table are unknown to the new table: re-solve before rendering them
  const stale = isStale(pal);
  // the document a load, an undo or a redo installed: a normaliser change to it is not a step (the step it
  // belongs to is already on the timeline, or it is the first state)
  const installed = useRef<ProjectDoc | null>(null);
  // picking a colour closes Setup, which would cover its inspector; a colour that comes selected with a
  // restored project is nobody's pick and leaves what the user has opened meanwhile
  useEffect(() => {
    if (active !== null && history.state !== installed.current)
      setShowPrinter(false);
  }, [active, history]);
  /** A change the app makes on its own: one labelled step, or none while the present is a restored state. */
  const systemChange = useCallback(
    (label: string, next: ProjectDoc) => {
      if (history.state === installed.current) {
        history.replace(next);
      } else if (
        // what a setup change makes stale is part of that change
        !(setupToken.current && history.amend(setupToken.current, () => next))
      )
        history.commit(next, label);
    },
    [history],
  );
  // the table of a setup that undo or redo just put back is still being made active: its palette is not stale
  const settling = Sets.isApplyingSetup();
  useEffect(() => {
    if (!stale || !shapes.length || settling) return;
    const d = history.state;
    systemChange('Update colours for the new filaments', {
      ...d,
      pal: refreshStale(d.pal, areas, d.params, seeFn, seeMatchOf(d.objects)),
    });
    // `pal` and `setupVersion` are triggers: the colours are refreshed again after any change of them while stale
  }, [
    stale,
    shapes,
    pal,
    settling,
    setupVersion,
    history,
    seeFn,
    systemChange,
  ]);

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

  const groups = useMemo(() => buildGroups(pal, areas), [pal, areas]);
  /** the colour of every colour id in its file, before any edit */
  const modelTargets = useMemo(() => {
    const t: Record<number, string> = {};
    for (const e of plateColours?.usedExtruders ?? [])
      t[e] = plateColours?.sourcePalette[e - 1] ?? '#808080';
    return t;
  }, [plateColours]);

  /** The forced solve of the current palette against the table in effect (what a re-solve would apply). */
  const solveAgain = (hook = true) => {
    const rec = solve(pal, areas, params, {
      force: true,
      seeThroughSlot: seeFn,
      see: seeMatchOf(objects),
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
    of: readonly PlacedObject[] = history.state.objects,
  ): PaletteState => ({
    ...next,
    recipes: solve(next, areas, p, {
      force,
      seeThroughSlot: seeFn,
      see: seeMatchOf(of),
    }).recipes,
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
  /** The palette of a switch that changed nothing: say so, or the control looks broken. */
  const [sameMixes, setSameMixes] = useState<PaletteState | null>(null);
  const noteSame = (before: PaletteState, after: PaletteState) =>
    setSameMixes(
      deepEqual(before.targets, after.targets) &&
        deepEqual(before.recipes, after.recipes)
        ? after
        : null,
    );
  /**
   * Match colours. The conversion of a texture to palette colours depends on the mode, so with nothing in the palette
   * that a new conversion would discard it is made again, and the palette, the painted triangles and the recipes
   * are one step. With such edits only the recipes are solved again.
   */
  const chooseMatchMode = async (v: MatchMode, text: string) => {
    const label = `Match colours: ${text}`;
    const next = { ...history.state.params, matchMode: v };
    const textured = history.state.objects.filter(
      (o) => o.source.source && o.tex,
    );
    if (!textured.length || plateHasEdits(history.state.objects, pal)) {
      if (history.state.objects.some((o) => o.source.source)) setKeptEdits(v);
      edit(label, pal, { solve: 'all', extra: { params: next } });
      noteSame(pal, history.state.pal);
      return;
    }
    setKeptEdits(null);
    const seq = ++texSeq.current;
    const before = history.state;
    setProcessing(true);
    setProblem(null);
    await tick();
    try {
      const made: [number, ModelRef, TexParams][] = [];
      for (const o of textured) {
        const m = o.source;
        const r = await convert(m.source!, o.tex!, v);
        if (seq !== texSeq.current) return;
        made.push([
          o.id,
          {
            ...m,
            loaded: r.model,
            texMode: v,
            texInfo: {
              leaves: r.stats.leaves,
              tris: r.stats.sourceTris,
              warnings: m.source!.warnings,
            },
          },
          o.tex!,
        ]);
      }
      const d = history.state;
      // the colours were edited meanwhile: decide again from what is there now
      if (d.pal !== before.pal || d.objects !== before.objects)
        return void chooseRef.current(v, text);
      let to: Pick<ProjectDoc, 'objects' | 'pal'> = d;
      for (const [id, ref, t] of made) to = withSource(to, id, ref, t);
      history.commit(
        {
          ...d,
          params: next,
          objects: to.objects,
          pal:
            to.objects.length === 1
              ? initPalette(to.objects, next, d.pal, seeFn)
              : {
                  ...to.pal,
                  recipes: solve(to.pal, sceneAreas(to.objects), next, {
                    force: true,
                    seeThroughSlot: seeFn,
                    see: seeMatchOf(to.objects),
                  }).recipes,
                },
          selected: [],
        },
        label,
      );
      noteSame(d.pal, history.state.pal);
    } catch (e) {
      if (seq === texSeq.current)
        fail('The model could not be processed', (e as Error).message);
    } finally {
      if (seq === texSeq.current) setProcessing(false);
    }
  };
  const chooseRef = useRef(chooseMatchMode);
  chooseRef.current = chooseMatchMode;
  // a texture re-reduction still running is cancelled by undo or redo: its result belongs to a state that is gone
  const cancelPending = () => {
    cancelConversion();
    addAbort.current.abort();
    addAbort.current = new AbortController();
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
  // not while the stored session is read back: what is not restored would be saved as gone
  const onCancelLoading =
    hydrated && (busy || adding > 0) ? cancelLoading : undefined;
  /** The step that holds the last setup change, while it is the newest: the colours the change made stale join it. */
  const setupToken = useRef<Token | null>(null);
  const solvedRef = useRef(solved);
  solvedRef.current = solved;
  /** A kept mix whose filament the new set does not have is solved again: say so. */
  const sayReleased = useCallback(
    (before: PaletteState, after: PaletteState) => {
      const n = before.locked.filter((e) => !after.locked.includes(e)).length;
      if (n)
        setInfo(
          n === 1
            ? '1 kept mix released: filament not in this set'
            : `${n} kept mixes released: filaments not in this set`,
        );
    },
    [],
  );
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
      // kept mixes follow their filaments to the new slot numbers, in the same step; a released one is solved
      // at once (the new set's table is in effect)
      const withSetup = (x: ProjectDoc): ProjectDoc => {
        if (!x.setup) return { ...x, setup: state };
        const pal = remapLocks(
          x.pal,
          Sets.slotKeys(x.setup),
          Sets.slotKeys(state),
        );
        return {
          ...x,
          setup: state,
          pal:
            pal === x.pal
              ? pal
              : solvedRef.current(pal, false, x.params, x.objects),
        };
      };
      const next = withSetup(d);
      sayReleased(d.pal, next.pal);
      if (label === null) {
        history.replace(next);
        return;
      }
      const t = setupToken.current;
      if (!first && t && history.amend(t, withSetup)) {
        rebakeCause.current = { token: history.token(), join: true };
        rederivePending();
        return;
      }
      const before = history.token();
      history.commit(next, label);
      const after = history.token();
      setupToken.current = after.step !== before.step ? after : null;
      rebakeCause.current = { token: after, join: setupToken.current !== null };
      rederivePending();
    });
    return () => Sets.setSetupObserver(null);
  }, [history]);
  // palettes whose unlocked mixes were solved for other filaments than their state now names: solved again when
  // undo or redo puts one back
  const outdated = useRef(new WeakSet<PaletteState>());
  const [redrawAt, setRedrawAt] = useState<Token | null>(null);
  // another tab's printers and filament sets go into every state of the timeline, so undo here leaves them alone
  useEffect(() => {
    Sets.setSetupRebaseListener((rebase) => {
      const open = installed.current === history.state;
      const before = history.state.pal;
      history.rebase((d) => {
        const setup = d.setup && rebase(d.setup);
        if (!d.setup || !setup || setup === d.setup) return d;
        // each state's kept mixes are relative to its own setup
        const pal = remapLocks(
          d.pal,
          Sets.slotKeys(d.setup),
          Sets.slotKeys(setup),
        );
        const next =
          pal === d.pal
            ? pal
            : solvedRef.current(pal, false, d.params, d.objects);
        if (
          outdated.current.has(d.pal) ||
          Sets.setFilaments(d.setup) !== Sets.setFilaments(setup)
        )
          outdated.current.add(next);
        return { ...d, setup, pal: next };
      });
      sayReleased(before, history.state.pal);
      if (open) installed.current = history.state;
    });
    return () => Sets.setSetupRebaseListener(null);
  }, [history]);
  useEffect(followOtherTabs, []);
  // Undo and redo put the setup of the step back with its palette (no solve: the recipes were drawn with it)
  const restoreSetup = (from: SetupState | null) => {
    const s = history.state.setup;
    const applied =
      s && from && s !== from
        ? Sets.restoreSetupState(s, from)
        : Promise.resolve();
    const token = history.token();
    if (outdated.current.has(history.state.pal))
      void applied.then(() => setRedrawAt(token));
  };
  // once the setup of that state is in effect: unlocked mixes are derived, locked ones stay
  useEffect(() => {
    if (!redrawAt || redrawAt.travel !== history.token().travel) return;
    const d = history.state;
    const next = { ...d, pal: solvedRef.current(d.pal, true, d.params) };
    history.replace(next);
    installed.current = next;
  }, [redrawAt, history]);
  // the records were replaced as a whole (setup cleared or put back): the document takes the setup now in effect,
  // with the palette it had before a clear that is taken back, else with kept mixes carried over and the rest
  // solved again
  const takeReloaded = (before?: PaletteState) => {
    const d = history.state;
    const setup = Sets.getSetupState();
    const carried =
      before ??
      (d.setup
        ? remapLocks(d.pal, Sets.slotKeys(d.setup), Sets.slotKeys(setup))
        : d.pal);
    history.replace({
      ...d,
      setup,
      ...(model
        ? { pal: before ?? solvedRef.current(carried, true, d.params) }
        : {}),
    });
    installed.current = history.state;
  };
  /** the palette as it was when the last clear or restore began */
  const palBefore = useRef(history.state.pal);
  // a clear can be undone like a step while nothing has been done since
  const [cleared, setCleared] = useState<{
    step: number;
    model: typeof model;
    pal: PaletteState;
    shown: boolean;
  } | null>(null);
  useEffect(() => {
    if (!cleared?.shown) return;
    const t = setTimeout(
      () => setCleared((c) => c && { ...c, shown: false }),
      UNDO_CLEAR_MS,
    );
    return () => clearTimeout(t);
  }, [cleared?.shown]);
  const clearUndoable = !!cleared && history.token().step === cleared.step;
  const setupClear = useClearSetup({
    modelName: model ? name : null,
    onSave: () => mySetup.save(),
    onStart: () => {
      palBefore.current = history.state.pal;
    },
    onCleared: () => {
      takeReloaded();
      setCleared({
        step: history.token().step,
        model,
        pal: palBefore.current,
        shown: true,
      });
      setInfo(null);
    },
    onRestored: (undo) => {
      takeReloaded(undo && cleared?.model === model ? cleared.pal : undefined);
      setCleared(null);
      setInfo('Setup restored');
    },
    onError: fail,
  });
  const stepBack = {
    undo: () => {
      if (clearUndoable) {
        setCleared(null);
        setupClear.undo();
        return true;
      }
      cancelPending();
      const from = history.state.setup;
      const ok = history.undo();
      installed.current = history.state;
      rebakeCause.current = { token: history.token(), join: false };
      restoreSetup(from);
      return ok;
    },
    redo: () => {
      cancelPending();
      const from = history.state.setup;
      const ok = history.redo();
      installed.current = history.state;
      rebakeCause.current = { token: history.token(), join: false };
      restoreSetup(from);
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
    label = 'Re-mix all colours',
    token: Token | null = null,
  ) => {
    if (token)
      history.amend(token, (d) => ({
        ...d,
        pal: solved(d.pal, true, d.params),
      }));
    else edit(label, pal, { solve: 'all' });
  };
  /** Close the inspector; a focus that was inside it goes back to the colour's row. */
  const closeInspector = useCallback(() => {
    const at = document.activeElement;
    if (at?.matches(':focus-visible') && at.closest('aside.right'))
      document
        .querySelector<HTMLElement>('.palette .row.active .ui-rowopen')
        ?.focus();
    setActive(null);
  }, []);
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
      closeInspector();
    };
    document.addEventListener('keydown', onEsc);
    return () => document.removeEventListener('keydown', onEsc);
  }, [closeInspector]);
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
    if (reoptTick === 0 || !shapes.length) return;
    const id = setTimeout(() => {
      const { label, token, derived } = reoptPending.current;
      guardedRef.current(label, token, derived);
    }, REOPT_DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [reoptTick, shapes]);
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
    corr: number;
  } | null>(null);
  const [lateEstimate, setLateEstimate] = useState(false);
  const refining = useSyncExternalStore(subscribeRefineBusy, getRefineBusy);
  // no table is on its way: only then does a count of better mixes stand
  const tableFinal = estimateState === 'finished' && !settling && !refining;
  /** the colours the notice offers to change: the same solve that accepting it applies */
  const lateColours = useMemo(
    () =>
      lateEstimate && tableFinal ? changedColours(pal, areas, solveAgain()) : 0,
    [lateEstimate, tableFinal, pal, areas, params, tableEpoch, corrVersion],
  );
  /** The usual re-solve of the unlocked colours, unless it would change what was exported: then ask first. */
  const guardedReopt = (
    label = 'Update colours for the new estimate',
    token: Token | null = null,
    derived?: { join: boolean },
  ) => {
    if (exported !== null && exported.hash === recipesHash(pal.recipes)) {
      if (exported.epoch === tableEpoch) {
        // the export (or Keep) already decided on this table and these corrections: a late call changes nothing
        if (exported.corr === Corr.getVersion()) return;
      } else {
        // the quick preview's mixes are not what an export would use: the finished estimate comes through here again
        if (Sets.getEstimateState() !== 'finished') return;
        if (changedColours(pal, areas, solveAgain()) > 0) {
          setLateEstimate(true);
          return;
        }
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
      guardedRef.current(undefined, c.token, { join: c.join });
    }
  }, [rebakeDone, model, history]);
  // an edit after the export makes the recorded export obsolete: re-solves go back to the usual behaviour
  useEffect(() => {
    if (exported !== null && exported.hash !== recipesHash(pal.recipes)) {
      setExported(null);
      setLateEstimate(false);
    }
  }, [pal.recipes, exported]);

  // thickness does not change with the orientation
  const asLoaded = useMemo(
    () => objects.map((o) => ({ model: o.source.loaded, colours: o.colours })),
    [shapes],
  );
  const { seeInfo, seeColors, seeExtruders } = useSeeThrough({
    objects: asLoaded,
    stale,
    groups,
    transparency: pal.transparency,
    recipes: pal.recipes,
    fset,
    optics,
    calActive,
    seeFn,
  });

  // a changed filament set can change which slot a see-through group takes (or leave it with none): re-solve those
  const seeMismatch = useMemo(() => {
    if (stale) return false;
    return groups.some((g) => {
      const t = pal.transparency?.[g.id];
      const r = pal.recipes[g.id];
      // an opaque colour left with a colourless clear, after the spool in a slot changed
      if (!t && r && !g.locked) return usesHandOnly(r);
      if (!t || !r || t.percent !== undefined) return false;
      const want = resolveSeeThrough(t, g.target, fset.filaments);
      const single = r.slots.length === 1 ? r.slots[0] : undefined;
      return want
        ? recipeKey(r) !== recipeKey(want)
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
  }, [seeMismatch]);

  // how far each row's target is from the nearest mix this set can print
  const reach = useMemo(
    () => (stale ? {} : reachGroups(groups)),
    [groups, pal.targets, corrVersion, tableEpoch, stale],
  );
  const sizeMax = maxPaletteColors(Sets.activePrinter().physicalSlots);
  const curve = useCallback(
    () =>
      model && !stale
        ? errorCurve(
            pal,
            areas,
            seeFn,
            params.matchMode ?? 'baseline',
            seeMatchOf(objects),
          )
        : [],
    [pal, areas, tableEpoch, stale, model, fset, params.matchMode],
  );
  const viewColors = useMemo(() => {
    const g = preview && groups.find((x) => x.id === preview.id);
    if (!g) return seeColors;
    const rgb = hexToLin(preview.hex);
    return {
      ...seeColors,
      ...Object.fromEntries(g.members.map((e) => [e, rgb])),
    };
  }, [preview, groups, seeColors]);
  const darkVersion = useSyncExternalStore(subscribeDark, getDarkVersion);
  const rowList: Row[] = useMemo(
    () =>
      (stale ? [] : groups).map((g) => {
        const recipe = pal.recipes[g.id];
        const see = seeInfo.get(g.id);
        const printed = see?.slot !== undefined;
        const kind = g.members.every(
          (e) => plateColours?.groupKinds?.[e] === 'part',
        )
          ? ('part' as const)
          : ('paint' as const);
        return {
          id: g.id,
          members: g.members,
          area: g.area,
          target: g.target,
          modelTarget: meanTarget(g.members, modelTargets, areas),
          recipe,
          locked: g.locked,
          custom: g.custom,
          kind,
          ...(kind === 'part'
            ? { chordMm: partOfGroup(objects, g).chord }
            : {}),
          transparency: pal.transparency?.[g.id],
          ...(see ? { seeThrough: see } : {}),
          previewHex: printed && see.hex ? see.hex : displayHex(recipe),
          previewDark: printed && see.hex ? see.dark : darkHex(recipe),
          // a transparent part is matched by its colour over white
          de: printed ? (see.de ?? 0) : groupDe(g, pal, areas, recipe),
          // out of reach: no mix is within the print tolerance (so never beside "Very close")
          ...(!printed && reach[g.id] >= PRINT_TOLERANCE_DE
            ? { mapped: reach[g.id] }
            : {}),
        };
      }),
    [
      groups,
      pal,
      areas,
      corrVersion,
      tableEpoch,
      stale,
      plateColours,
      seeInfo,
      modelTargets,
      reach,
      darkVersion,
    ],
  );
  // what the see-through parts are wanted to be, for the Model view
  const wantedParts = useMemo(() => {
    const out: Record<number, WantedPart> = {};
    for (const r of rowList) {
      const percent = wantedPercent(r);
      if (!percent) continue;
      const part = {
        lin: hexToLin(preview?.id === r.id ? preview.hex : r.target),
        percent,
        mm:
          typeof r.transparency?.thicknessMm === 'number'
            ? r.transparency.thicknessMm
            : partOfGroup(objects, r).mm,
      };
      for (const e of r.members) out[e] = part;
    }
    return out;
  }, [rowList, preview]);
  // the colour each row is to be, by source extruder: the Model view draws this, as its swatch does
  const targetHex = useMemo(() => {
    const out: Record<number, string> = {};
    for (const r of rowList) for (const e of r.members) out[e] = r.target;
    return out;
  }, [rowList]);
  const shownTargets = useMemo(() => {
    const tried = preview && rowList.find((r) => r.id === preview.id);
    if (!tried) return targetHex;
    const out = { ...targetHex };
    for (const e of tried.members) out[e] = preview.hex;
    return out;
  }, [rowList, preview, targetHex]);
  const assignments: ColorAssignment[] = useMemo(
    () =>
      stale
        ? []
        : groups
            .flatMap((g) =>
              g.members.map((e) => assignmentFor(e, pal.recipes[e])),
            )
            .sort((a, b) => a.sourceExtruder - b.sourceExtruder),
    [groups, pal, corrVersion, tableEpoch, stale],
  );
  const summary = useMemo(
    () =>
      model && !stale
        ? summarize(pal, areas, params, seeFn, seeMatchOf(objects))
        : null,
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
  const swatch = useSwatchPlan(swatchColors, tableEpoch, fset);
  // exporting and the dialog change what is kept; both change one of these
  const printedSwatch = useMemo(
    () => hasFittingSwatch(fset),
    [fset, info, showSwatchCal],
  );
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
    cancelConversion();
    addAbort.current.abort();
    addAbort.current = new AbortController();
    setPick(null);
    setSheetTab('palette');
    setDropped(null);
    texSeq.current++;
    loadSeq.current++;
    setBusy(false);
    restoreRef.current = null;
    setRotating(false);
    setSummaryOpen(false);
    setHover(null);
    setProcessing(false);
    setProblem(null);
    setInfo(null);
    history.commit(emptyDoc(params, history.state.setup), 'Clear model');
  };
  /** One orientation change of the selected object as one undo step. */
  const orient = (label: string, next: Rot) =>
    history.commit(
      {
        ...history.state,
        objects: history.state.objects.map((o) =>
          o.id === object?.id ? { ...o, rot: next } : o,
        ),
      },
      label,
    );
  const turnModel = (axis: 'x' | 'y' | 'z', deg: number) =>
    orient('Rotate model', rotated(rot, axis, deg));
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
            physicalSlots: printer.physicalSlots,
            printerName: printer.name,
            settings: printProcess.settings,
            layers: rowList.map((r) => ({
              id: r.id,
              recipe: r.recipe,
              de: r.de,
              transparency: r.transparency,
              target: r.target,
              preview: r.previewHex,
              previewDark: r.previewDark,
              targetDark: wantedDark(r.target, wantedPercent(r)),
              seeThroughSlot: r.seeThrough?.slot,
            })),
            trust,
          })
        : null,
    [showChecklist, fset, printer, printProcess.settings, rowList, trust],
  );
  /** the exporter for the dialog: resolves with the file, or rejects with the reason it refuses */
  const buildExport = async (signal: AbortSignal) => {
    // the same top recipes as the preview, also when asked for before they were computed
    const release = hurryBackground();
    try {
      await ensureTopRecipes(
        assignments.map((a) => a.recipe),
        slopedNeededRef.current(pal.recipes),
      );
    } finally {
      release();
    }
    signal.throwIfAborted();
    return exportScene(
      objects.map((o, i) => ({
        model: oriented[i].model!,
        colours: o.colours,
        name: o.name,
      })),
      assignments,
      {
        seeThroughExtruders: seeExtruders,
        topRecipe: true,
        onTopReport: (r) => console.info('top recipe export', r),
      },
      (job) => exportInWorker(job, signal),
    );
  };
  const saveExport = async (bytes: Uint8Array) => {
    const r = await saveFile(
      `${exportBase}${exportSuffix}.3mf`,
      bytes,
      'model/3mf',
    );
    return { note: r.note };
  };

  const { layerHeight, wallLoops: walls } = printProcess;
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
    if (!plateColours) return;
    const g = groups.find((x) => x.members.includes(id));
    // the stored kind is that of a filament the part may print in (older readers choose by it)
    const slot = t && g && resolveSeeThroughSlot(t, g.target, fset.filaments);
    const kind = fset.filaments.find((f) => f.slot === slot)?.transparency
      ?.kind;
    const next = t && kind ? { ...t, kind } : t;
    const r = setTransparency(pal, groups, plateColours.groupKinds, id, next);
    if (!r.ok) return;
    const recipes = { ...r.state.recipes };
    for (const e of g?.members ?? []) delete recipes[e];
    const own = ownSeeThrough(
      history.state.objects,
      unshareSeeThrough(history.state.objects, { ...r.state, recipes }),
    );
    // one drag of the slider is one undo step, however many values it passes
    edit('Change transparency', own.pal, {
      key: `see:${id}`,
      solve: 'missing',
      extra: { objects: [...own.objects] },
    });
  };
  /**
   * A setting saved before the percentage gets one when the user changes the part's colour or mix: what it
   * shows now, so that the change is matched.
   */
  const withPercent = (p: PaletteState, id: number): PaletteState => {
    const t = p.transparency?.[id];
    if (!t || t.percent !== undefined) return p;
    const row = rowList.find((r) => r.id === id);
    const percent = Math.max(1, row?.seeThrough?.wish ?? 100);
    const transparency = { ...p.transparency };
    for (const e of row?.members ?? [])
      transparency[e] = {
        kind: t.kind,
        percent,
        thicknessMm: t.thicknessMm,
      };
    return { ...p, transparency };
  };
  const onTransparentAdded = (kind: 'clear' | 'tinted') => {
    const loaded = objects[0]?.source.loaded;
    if (!loaded || Object.keys(pal.transparency ?? {}).length) return;
    const parts = rowList.some((r) => r.kind === 'part');
    setSpoolNote({
      model: loaded,
      parts,
      text: parts
        ? `${kind === 'clear' ? 'Clear' : 'Tinted clear'} added. Set a part's transparency to use it.`
        : 'This model has no part that can be transparent.',
    });
  };
  const showParts = () => {
    setSpoolNote(null);
    setShowPrinter(false);
    raiseSheet();
    setSummaryOpen(false);
    setSheetPage(null);
    setSheetTab('palette');
    setActive(null);
    setMarked(
      new Set(rowList.filter((r) => r.kind === 'part').map((r) => r.id)),
    );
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
  const topEpoch = useSyncExternalStore(subscribeTop, getTopEpoch);
  /** the export's decision per triangle, object by object */
  const topMasks = useShallow(oriented.map((o) => o.result?.topMask));
  const slopedNeeded = (recipes: Record<number, Recipe>) =>
    objects.flatMap((o, i) =>
      slopedRecipesNeeded(
        o.source.loaded,
        objectRecipes(o.colours, recipes),
        topMasks[i],
        objectExtruders(o.colours, seeExtruders),
      ),
    );
  // (the export reads it after waiting for the orientation, when this render's is not the latest)
  const slopedNeededRef = useRef(slopedNeeded);
  slopedNeededRef.current = slopedNeeded;
  // the mixes of every colour's upward faces (lib/topRecipe.ts computes their values where the table has none)
  useEffect(() => {
    if (!stale) {
      const used = Object.values(pal.recipes).filter((r) => hasRecipe(r));
      // the preview shows what it has until the values are there; the long search does not hold up the slope colours
      void ensureSlopes(used);
      // (once the mixes are chosen, their own colours too)
      void ensureTopRecipes(used, slopedNeeded(pal.recipes)).then(() =>
        ensureSlopes(used),
      );
    }
  }, [pal.recipes, stale, tableEpoch, calActive, topMasks, seeExtruders]);
  const objectTops = useMemo(
    () =>
      sceneTopRecipesOf(
        objects.map((o, i) => ({
          model: o.source.loaded,
          colours: o.colours,
          topMask: topMasks[i],
        })),
        assignments,
        seeExtruders,
        printer,
      ),
    [
      shapes,
      assignments,
      seeExtruders,
      topEpoch,
      tableEpoch,
      printer,
      topMasks,
    ],
  );
  const geometries = useShallow(
    oriented.map((o) => o.result?.geometry ?? null),
  );
  const estimated = useMemo(
    () =>
      objects.map((o, i) => ({
        geometry: geometries[i] ?? null,
        plate: layout.objects[i]?.plate ?? 0,
        ...(placed ? { process: processFor(o.source.loaded) } : {}),
        groupKinds: o.source.loaded.groupKinds,
        recipes: objectRecipes(o.colours, pal.recipes),
        bandRecipes: objectTops[i]?.slices,
      })),
    [shapes, geometries, layout, printer, pal.recipes, objectTops],
  );
  const common = useMemo(
    () => processOf(printProcess.settings),
    [printProcess.settings],
  );
  const { estimate, rows: useRows } = usePrintEstimate({
    objects: estimated,
    process: placed ? common : proc,
    stale,
    filaments: fset.filaments,
  });
  const corrCount = Corr.count();
  const corrHeld = Corr.quarantineCount();
  const exportCorrections = async () => {
    try {
      const r = await saveFile(
        `${name}_corrections.json`,
        Corr.exportJSON(),
        'application/json',
      );
      setInfo(r.note ?? `Saved ${r.filename}`, { sticky: !!r.note });
    } catch (e) {
      fail('Could not save the file', (e as Error).message);
    }
  };
  const canExport = !!model && setupProblems.length === 0 && !stale;
  // Export needs the finished colour estimate: wait for it, solve the unlocked colours again with it, then open the
  // checklist. When the estimate failed, the export goes on with the simplified preview and says so.
  const [exportWaiting, setExportWaiting] = useState<
    'estimate' | 'slopes' | null
  >(null);
  const exportAbort = useRef<AbortController | null>(null);
  const cancelExportWait = () => exportAbort.current?.abort();
  // what of the files' own settings a project of several drops
  const [dropped, setDropped] = useState<Dropped | null>(null);
  const droppedNote = async (): Promise<Dropped | null> => {
    const all = history.state.objects;
    if (all.length < 2 && !(all[0] && isShare(all[0].source.loaded)))
      return null;
    const zips = new Set(
      all.flatMap(
        (o) =>
          (o.source.loaded.raw as Partial<RawModel> | undefined)?.zip ?? [],
      ),
    );
    return droppedByJoin([...zips], String(printProcess.layerHeight));
  };
  const requestExport = async () => {
    setDropped(await droppedNote());
    let assigned: Record<number, Recipe> | undefined;
    // the export is made of the orientation on screen: its job may still be running
    await settled();
    if (Sets.getEstimateState() === 'provisional') {
      const ac = new AbortController();
      exportAbort.current = ac;
      setExportWaiting('estimate');
      let st: Awaited<ReturnType<typeof Sets.finishEstimate>>;
      try {
        st = await Sets.finishEstimate(ac.signal);
      } catch (e) {
        if ((e as Error).name !== 'AbortError') throw e;
        return; // cancelled: the estimate carries on in the background
      } finally {
        if (exportAbort.current === ac) exportAbort.current = null;
        setExportWaiting(null);
      }
      lastRebake.current = Sets.getRebakeDone();
      // what this export is made with: what the next solve gives, recorded before it is applied
      assigned = solveAgainRef.current(false);
      reoptRef.current('Update colours for the finished estimate');
      setInfo(st === 'simplified' ? 'Rough estimate: no transparency' : null, {
        sticky: true,
      });
    }
    // the sloped faces' colours of a new table: wait for them here, with their progress
    const used = Object.values(assigned ?? pal.recipes).filter((r) =>
      hasRecipe(r),
    );
    const sloped = slopedNeededRef.current(assigned ?? pal.recipes);
    if (!topRecipesReady(sloped)) {
      const ac = new AbortController();
      exportAbort.current = ac;
      setExportWaiting('slopes');
      const release = hurryBackground();
      await Promise.race([
        ensureTopRecipes(used, sloped),
        new Promise<void>((done) =>
          ac.signal.addEventListener('abort', () => done()),
        ),
      ]);
      release();
      if (exportAbort.current === ac) exportAbort.current = null;
      setExportWaiting(null);
      if (ac.signal.aborted) return; // cancelled: the bake carries on in the background
    }
    setExported({
      hash: recipesHash(assigned ?? pal.recipes),
      epoch: getTableEpoch(),
      corr: Corr.getVersion(),
    });
    setLateEstimate(false);
    setShowChecklist(true);
  };
  const pickFor = (take: (files: File[]) => void) => {
    choosing.current = take;
    fileInput.current?.click();
  };
  const openPicker = () => {
    choosing.current = 'open';
    fileInput.current?.click();
  };
  const addPicker = () => {
    choosing.current = 'add';
    fileInput.current?.click();
  };
  const shortcuts = useRef({ open: openPicker, export: () => {} });
  shortcuts.current = {
    open: openPicker,
    export: () => {
      if (canExport && !document.querySelector('.overlay'))
        void requestExport();
    },
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k !== 'o' && k !== 'e') return;
      e.preventDefault();
      shortcuts.current[k === 'o' ? 'open' : 'export']();
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, []);
  const sep = (id: string): MenuEntry => ({ kind: 'sep', id });
  const menus: MenuDef[] = [
    {
      id: 'file',
      label: 'File',
      items: [
        {
          id: 'open',
          label: 'Open model…',
          icon: 'folder-open',
          shortcut: 'Ctrl+O',
          onSelect: openPicker,
        },
        {
          id: 'add',
          label: 'Add model…',
          icon: 'plus',
          disabled: !model,
          onSelect: addPicker,
        },
        {
          id: 'example',
          label: 'Examples…',
          icon: 'box',
          onSelect: () => setShowExamples(true),
        },
        {
          id: 'close',
          label: 'Close model',
          icon: 'x',
          disabled: !model,
          onSelect: clearModel,
        },
        {
          id: 'export',
          label: 'Export 3MF…',
          icon: 'download',
          shortcut: 'Ctrl+E',
          disabled: !canExport,
          onSelect: () => void requestExport(),
        },
        sep('f1'),
        {
          id: 'setup-save',
          label: 'Save setup…',
          icon: 'file-down',
          onSelect: () => void mySetup.save(),
        },
        {
          id: 'setup-load',
          label: 'Load setup…',
          icon: 'upload',
          onSelect: mySetup.choose,
        },
        sep('f2'),
        {
          id: 'corr-export',
          label: 'Export print corrections…',
          icon: 'file-text',
          disabled: !corrCount,
          onSelect: () => void exportCorrections(),
        },
        {
          id: 'corr-import',
          label: 'Import print corrections…',
          icon: 'arrow-down-to-line',
          onSelect: () => corrFile.current?.click(),
        },
      ],
    },
    {
      id: 'edit',
      label: 'Edit',
      items: [
        {
          id: 'undo',
          label: 'Undo',
          icon: 'undo-2',
          shortcut: 'Ctrl+Z',
          disabled: !canUndo,
          onSelect: undo,
        },
        {
          id: 'redo',
          label: 'Redo',
          icon: 'redo-2',
          shortcut: 'Shift+Ctrl+Z',
          disabled: !canRedo,
          onSelect: redo,
        },
        sep('e1'),
        {
          id: 'reopt',
          label: 'Re-mix all colours',
          icon: 'sparkles',
          disabled: !model,
          onSelect: () => reoptimizeAll(),
        },
        {
          id: 'orient-reset',
          label: 'Reset orientation',
          icon: 'rotate-3d',
          disabled: !model || isIdentityRot(rot),
          onSelect: () => orient('Reset orientation', ROT_IDENT),
        },
        {
          id: 'corr-reset',
          label: corrCount
            ? `Reset ${corrCount} print correction${corrCount === 1 ? '' : 's'}`
            : 'Reset print corrections',
          icon: 'rotate-ccw',
          disabled: !corrCount,
          onSelect: () => {
            Corr.clearAll();
            setInfo('Print corrections reset');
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
          label: 'Model colours',
          checked: mode === 'painted',
          radio: true,
          disabled: !model,
          onSelect: () => setMode('painted'),
        },
        {
          id: 'predicted',
          label: 'Predicted print',
          checked: mode === 'predicted',
          radio: true,
          disabled: !model,
          onSelect: () => setMode('predicted'),
        },
        {
          id: 'see',
          label: 'Show transparency',
          checked: transparency,
          disabled: !model,
          onSelect: () => setTransparencyPick(!transparency),
        },
        sep('v1'),
        { kind: 'heading', id: 'v-light', label: 'Lighting' },
        ...LIGHT_PRESETS.map((p) => ({
          id: `light-${p.id}`,
          label: p.label,
          checked: effLight.id === p.id,
          radio: true,
          disabled: !model,
          onSelect: () => pickLight(p.id),
        })),
        sep('v2'),
        {
          id: 'fit',
          label: 'Fit view',
          icon: 'maximize',
          disabled: !model,
          onSelect: () => setResetTick((t) => t + 1),
        },
      ],
    },
    {
      id: 'calibrate',
      label: 'Calibrate',
      items: [
        {
          id: 'setup',
          label: 'Printer and filaments…',
          icon: 'printer',
          onSelect: () => setShowPrinter(true),
        },
        {
          id: 'cal',
          label: 'Calibrate filaments…',
          icon: 'target',
          onSelect: () => setShowCal(true),
        },
        sep('c1'),
        {
          id: 'swatch-print',
          label: 'Print a swatch',
          icon: 'file-down',
          hint: swatchHint(swatch),
          disabled: !swatch || stale,
          onSelect: () => {
            if (swatch)
              void saveSwatch(swatch, name).then((t) =>
                setInfo(t, { sticky: true }),
              );
          },
        },
        {
          id: 'swatch-photo',
          label: 'Photograph a printed swatch…',
          icon: 'camera',
          hint: 'Or compare by eye: "After printing" on a colour.',
          disabled: !printedSwatch && (!swatch || stale),
          onSelect: () => setShowSwatchCal(true),
        },
      ],
    },
    {
      id: 'help',
      label: 'Help',
      items: [
        {
          id: 'guide',
          label: 'Getting started',
          icon: 'circle-help',
          onSelect: () => setGuideOpen(true),
        },
        {
          id: 'credits',
          label: 'Credits and version',
          icon: 'info',
          onSelect: () => setCreditsOpen(true),
        },
      ],
    },
  ];
  // ---- several objects: the list, the palette's filter and pictures, what the viewer draws ----
  const usedBy = (o: PlacedObject) => new Set(Object.values(o.colours));
  const listed = picked && pick?.filter ? usedBy(picked) : null;
  const only =
    listed &&
    new Set(
      rowList
        .filter((r) => r.members.some((e) => listed.has(e)))
        .map((r) => r.id),
    );
  const entries = listShown
    ? objects.map((o) => ({
        id: o.id,
        name: o.name,
        picture: pictureOf(o.source.loaded),
        ids: usedBy(o),
        splittable: canSplit(o),
      }))
    : [];
  const shownRows = several
    ? rowList.map((r) => ({
        ...r,
        users: entries.filter((o) => r.members.some((e) => o.ids.has(e))),
      }))
    : rowList;
  const selectFromList = (id: number) => {
    setActive(null);
    setPick({ id, filter: true });
  };
  const views = frames.flatMap((frame) => {
    // a frame of the model just replaced is still shown until the new one can be drawn
    const found = objects.findIndex((o) => o.id === frame.id);
    // an object of several is drawn once it has its place
    if (placed && found >= 0 && !layout.objects[found]) return [];
    const at = Math.max(0, found);
    const { colours } = objects[at];
    const place = placed ? layout.objects[at] : undefined;
    return {
      frame,
      assignments: objectAssignments(colours, assignments),
      seeThrough: viewColors && objectColours(colours, viewColors),
      wanted: objectWanted(colours, wantedParts),
      solid:
        peel &&
        objectExtruders(
          colours,
          // a colour being tried on a part is shown flat
          preview
            ? seeExtruders.filter(
                (e) =>
                  !groups.find((g) => g.id === preview.id)?.members.includes(e),
              )
            : seeExtruders,
        ),
      hidden: objectExtruders(colours, hiddenExtruders),
      highlight: highlight && objectExtruders(colours, highlight),
      targets: objectTargets(colours, targetHex),
      shownTargets: objectShown(colours, shownTargets),
      // a selection of parts that show through, printed or only wanted: outlined, the same in both views
      outline: highlight?.every(
        (e) => seeExtruders.includes(e) || wantedParts[e],
      )
        ? objectExtruders(colours, highlight)
        : undefined,
      slices: objectTops[at]?.slices,
      offset: place && ([place.dx, place.dy] as const),
    };
  });
  const bedSpec = (o: readonly [number, number]) => ({
    origin: [bedX0 + o[0], bedY0 + o[1]] as [number, number],
    size: [bedX1 - bedX0, bedY1 - bedY0] as [number, number],
  });
  const pickedAt =
    layout.objects[objects.findIndex((o) => o.id === picked?.id)];
  const focus = (() => {
    if (!placed || !layout.objects.length) return undefined;
    // the picked object's plate, or all of them
    const framed = pickedAt ? [pickedAt.plate] : layout.plates.map((_, i) => i);
    const beds = framed.map((i) => bedSpec(layout.plates[i]));
    const on = layout.objects.filter((o) => framed.includes(o.plate));
    return {
      lo: [
        Math.min(...beds.map((b) => b.origin[0])),
        Math.min(...beds.map((b) => b.origin[1])),
        Math.min(...on.map((o) => o.lo[2])),
      ] as const,
      hi: [
        Math.max(...beds.map((b) => b.origin[0] + b.size[0])),
        Math.max(...beds.map((b) => b.origin[1] + b.size[1])),
        Math.max(...on.map((o) => o.hi[2])),
      ] as const,
      plates: layout.plates.length,
    };
  })();
  const mark = pickedAt && {
    x: (pickedAt.lo[0] + pickedAt.hi[0]) / 2,
    y: (pickedAt.lo[1] + pickedAt.hi[1]) / 2,
    z: pickedAt.lo[2] + 0.1,
    r:
      Math.hypot(
        pickedAt.hi[0] - pickedAt.lo[0],
        pickedAt.hi[1] - pickedAt.lo[1],
      ) /
        2 +
      1,
  };
  const openSetupAction = (kind: 'stop' | 'retry' | 'save') => {
    if (kind === 'stop') Sets.stopRebake();
    else if (kind === 'save') void mySetup.save();
    else if (!Sets.retryEstimate())
      void Sets.rebuildActiveTable().catch((e: Error) => {
        if (e instanceof Sets.StaleResultError) return;
        fail('Calibrate again, or load your setup file', e.message);
      });
  };
  const hexes = new Map(fset.filaments.map((f) => [f.slot, f.hex]));
  const lacks = (o: PlacedObject) =>
    !!o.source.files && !!o.source.source?.missing?.length;
  // the picked object first, so that its own button is the one shown
  const lacking = [object, ...objects].find((o) => o && lacks(o));
  const warnings = appWarnings({
    missing: lacking && {
      object: lacking.id,
      kinds: lacking.source.source!.missing!,
    },
    set: fset,
    canAdd: canAddSpool(printer, fset.filaments.length),
    opaqueSeeThrough: rowList.filter(
      (r) => r.seeThrough && !r.seeThrough.candidates.length,
    ).length,
  });
  /** A warning's action: the setup opens on the spool concerned. */
  const onWarning = (action: WarningAction) => {
    setShowChecklist(false);
    const { addTo } = action;
    if (addTo !== undefined)
      return pickFor((files) =>
        inTurn((seq) => completeRef.current(addTo, files, seq)),
      );
    setSpoolRequest({ ...action });
    setShowPrinter(true);
  };
  const loadingNote = (
    <div className="processing" role="status">
      Processing…{' '}
      {onCancelLoading && <Button onClick={onCancelLoading}>Cancel</Button>}
    </div>
  );
  const openTarget = {
    id: 'open',
    label: 'Open',
    icon: 'folder-open' as const,
    onFiles: (fs: Given) => void openFiles(fs),
  };
  const dropTargets = dragging && (
    <DropTargets
      onDone={() => setDragging(false)}
      // nothing to add to before the stored model is there
      targets={
        model
          ? [
              {
                id: 'add',
                label: 'Add to plate',
                icon: 'plus',
                onFiles: addModels,
              },
              openTarget,
            ]
          : [openTarget]
      }
    />
  );
  const historyBar =
    editor || canUndo || canRedo || clearUndoable
      ? {
          canUndo: canUndo || clearUndoable,
          canRedo,
          undoLabel: clearUndoable ? 'Clear setup' : undoLabel,
          redoLabel,
          onUndo: undo,
          onRedo: redo,
        }
      : null;
  const sizeControls = (
    <div className="setpop">
      <label>
        Palette size:{' '}
        <b>
          {pal.size == null
            ? 'no limit'
            : `${pal.size} mixed colour${pal.size === 1 ? '' : 's'}`}
        </b>
        <Slider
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
        compute={curve}
        size={pal.size ?? null}
        max={sizeMax}
      />
      <Button
        icon="rotate-ccw"
        title="Kept mixes stay as they are"
        onClick={() => reoptimizeAll()}
      >
        Re-mix all
      </Button>
    </div>
  );
  const mixControls = (
    <div className="palctl">
      <label className="sliderrow">
        <span className="two">
          <span>Simpler mixes</span>
          <span>Closer colour</span>
        </span>
        <Slider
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
      <div className="matchmode">
        <span aria-hidden="true">Match colours</span>
        <Segmented
          name="Match colours"
          value={params.matchMode ?? 'baseline'}
          onChange={(v) =>
            void chooseMatchMode(
              v,
              v === 'baseline' ? 'Keep hue' : 'Closest colour',
            )
          }
          options={[
            {
              value: 'baseline',
              label: 'Keep hue',
              picture: <Example kind="hue" />,
            },
            {
              value: 'none',
              label: 'Closest colour',
              picture: <Example kind="near" />,
            },
          ]}
        />
        {keptEdits === (params.matchMode ?? 'baseline') && (
          <p className="hint" role="status">
            Colour edits kept; texture colours not redone.
          </p>
        )}
        {sameMixes === pal && (
          <p className="hint" role="status">
            No mix changed.
          </p>
        )}
      </div>
      {source && (
        <label className="sliderrow">
          <span className="two">
            <span>
              Palette colours: <b>{tex.paletteSize}</b>
            </span>
          </span>
          <Slider
            aria-label="Palette colours"
            min={2}
            max={maxPaletteColors(printer.physicalSlots)}
            step={1}
            value={tex.paletteSize}
            {...holdTex}
            onChange={(e) => setTex({ ...tex, paletteSize: +e.target.value })}
          />
        </label>
      )}
    </div>
  );
  const certNote = lessCertain > 0 &&
    calStates.some((c) => c.state !== 'uncalibrated') && (
      <p className="certnote" role="status">
        <Icon name="circle-alert" size={16} />
        <span>
          {lessCertain} colour{lessCertain === 1 ? '' : 's'} less certain:{' '}
          {joinNames(uncalUsed)} {uncalUsed.length > 1 ? 'are' : 'is'} not
          calibrated.
        </span>
      </p>
    );
  /** what the sheet shows in place of the palette */
  const phonePage = !phone
    ? null
    : summaryOpen
      ? 'summary'
      : (sheetPage ?? (activeRow ? 'colour' : null));
  const closePage = () => {
    setSummaryOpen(false);
    setSheetPage(null);
    if (activeRow) closeInspector();
  };
  const changeDir = (d: LightDir) =>
    changeLight({
      ...effLight,
      dirs: { ...effLight.dirs, [effLight.id]: d },
    });
  const resetDir = () => {
    const dirs = { ...effLight.dirs };
    delete dirs[effLight.id];
    changeLight({ ...effLight, dirs });
  };
  const lightProps = {
    onDir: changeDir,
    onDirReset: resetDir,
  };
  const facts = model && (
    <FactsLine
      estimate={estimate}
      open={summaryOpen}
      onToggle={() => {
        setActive(null);
        setSummaryOpen((o) => !o);
        if (phone) {
          setSheetPage(null);
          raiseSheet();
        }
      }}
    >
      <PrintSummary
        estimate={estimate}
        rows={useRows}
        layerHeight={layerHeight}
        walls={walls}
        onClose={() => setSummaryOpen(false)}
      />
    </FactsLine>
  );
  const leftAside = model && (
    <aside
      className={listShown ? 'left multi' : 'left'}
      aria-label="Palette"
      hidden={phonePage !== null}
      data-tab={listShown ? sheetTab : undefined}
    >
      {listShown && (
        <>
          <div className="objtabs">
            <Toggle
              name="Sheet"
              value={sheetTab}
              onChange={(t) => {
                setSheetTab(t);
                raiseSheet();
              }}
              options={[
                { value: 'palette', label: `Palette ${groups.length}` },
                { value: 'objects', label: `Objects ${objects.length}` },
              ]}
            />
            {sheetTab === 'objects' && (
              <IconButton
                icon="plus"
                label="Add model…"
                onClick={addPicker}
              />
            )}
          </div>
          <div className="objbox">
            <div className="objhead">
              <h2>Objects</h2>
              <span className="count">{objects.length}</span>
              <span className="grow" />
              <IconButton
                icon="plus"
                label="Add model…"
                tip="Add model…"
                tipPos="end"
                onClick={addPicker}
              />
            </div>
            <ObjectsList
              objects={entries}
              selected={picked?.id ?? null}
              focus={focusRow}
              onFocused={() => setFocusRow(null)}
              onSelect={selectFromList}
              onRemove={removeModel}
              onSplit={splitModel}
            />
          </div>
        </>
      )}
      <header className="palhead" data-sheet-grip>
        <div className="palrow">
          <h2>Palette</h2>
          {!only && (
            <span className="palcount">
              {groups.length}
              <span className="word">
                {' '}
                colour{groups.length === 1 ? '' : 's'}
              </span>
            </span>
          )}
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
            {phone ? (
              <IconButton
                icon="settings"
                label="Palette settings"
                pressed={pal.size != null}
                onClick={() => {
                  setActive(null);
                  setSummaryOpen(false);
                  setSheetPage('settings');
                  raiseSheet();
                }}
              />
            ) : (
              <Popover
                icon="settings"
                label="Palette settings"
                tip="Palette settings"
                badge={pal.size != null}
                pressed={pal.size != null}
                className="settings"
              >
                {sizeControls}
              </Popover>
            )}
          </PaletteTools>
        </div>
        {only && picked && (
          <div className="palfilter">
            <Chip
              closeLabel="Show all colours"
              onClose={() => setPick(null)}
            >
              <ObjectPicture small src={pictureOf(picked.source.loaded)} />
              <span className="objname">{picked.name}</span>
            </Chip>
            <span className="palcount">
              {only.size} of {groups.length}
            </span>
          </div>
        )}
        {!phone && mixControls}
        {!phone && certNote}
      </header>
      <div className="leftscroll">
        <PalettePanel
          rows={shownRows}
          only={only}
          selected={selected}
          onSelect={select}
          onLock={onLock}
          mixFilaments={fset.filaments}
          calStates={calStates}
          freezeOrder={editingTarget}
          marked={marked}
          order={order}
          farOnly={farOnly}
          hidden={hidden}
          active={active}
          onActive={setActive}
          // on a phone a finger would leave its hover behind, and the model faded
          onHover={phone ? undefined : setHover}
          onToggleHidden={toggleHidden}
          onClearSelection={() => setSelected([])}
          onMerge={() =>
            edit(`Merge ${selected.length} colours`, mergeMany(pal, selected), {
              solve: 'missing',
              extra: { selected: [] },
            })
          }
        />
        {phone && certNote}
        <div className="tools">
          {source && (
            <Section title="Textured model" defaultOpen>
              <div className="controls">
                <label>
                  Size (longest side, mm)
                  <TextField
                    type="number"
                    min={5}
                    max={250}
                    step={1}
                    aria-label="Size (longest side, mm)"
                    value={tex.sizeMm}
                    {...holdTex}
                    onChange={(e) => {
                      const v = +e.target.value;
                      if (v >= 5 && v <= 250) setTex({ ...tex, sizeMm: v });
                    }}
                  />
                </label>
                {texInfo && processing && <p className="note">Updating…</p>}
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
  );
  const rightAside = model &&
    activeRow &&
    (!phone || phonePage === 'colour') && (
      <aside className="right" aria-label="Inspector">
        <Inspector
          back={!!phone}
          row={activeRow}
          rows={rowList}
          params={params}
          mixFilaments={fset.filaments}
          calStates={calStates}
          hidden={hidden.includes(activeRow.id)}
          onClose={closeInspector}
          onLock={onLock}
          onToggleHidden={toggleHidden}
          onPick={(id, recipe) =>
            edit(
              'Pick mix',
              setRecipe(withPercent(pal, id), groups, id, recipe),
            )
          }
          onTarget={(id, hex) => {
            const g = groups.find((x) => x.id === id);
            if (g)
              edit(
                'Change colour',
                editTarget(withPercent(pal, id), g.members, hex),
                {
                  solve: 'missing',
                  key: `target:${id}`,
                },
              );
          }}
          onEditing={setEditingTarget}
          onPreview={(id, hex) => setPreview(hex ? { id, hex } : null)}
          updating={preview?.id === activeRow.id}
          onResetTarget={(id) => {
            const g = groups.find((x) => x.id === id);
            if (g)
              edit(
                'Reset colour',
                restoreTargets(pal, g.members, modelTargets),
                {
                  solve: 'missing',
                },
              );
          }}
          onCustomMix={(id, recipe) =>
            edit(
              'Custom mix',
              setCustomMix(withPercent(pal, id), groups, id, recipe),
              { key: `mix:${id}` },
            )
          }
          onTransparency={onTransparency}
          onAddFilament={
            canAddSpool(printer, fset.filaments.length)
              ? () => onWarning({ label: 'Add filament' })
              : undefined
          }
          onUnmerge={(id) => {
            edit('Unmerge colours', unmerge(pal, groups, id), {
              extra: { selected: [] },
            });
          }}
        />
      </aside>
    );
  return (
    <div className="app shell" data-layout={phone ?? undefined}>
      <TopBar
        modelName={model ? name : (coming?.name ?? null)}
        modelMore={coming ? coming.more : more}
        menus={menus}
        history={historyBar}
        warnings={
          <div className={setupRead ? 'setupbits' : 'setupbits unread'}>
            <WarningChip warnings={warnings} onAction={onWarning} />
          </div>
        }
        chip={
          <div className={setupRead ? 'setupbits' : 'setupbits unread'}>
            <SetupChip
              status={setup}
              hexes={hexes}
              open={showPrinter}
              onToggle={() => setShowPrinter((v) => !v)}
            />
          </div>
        }
        exportButton={
          model
            ? {
                // not while the model is being converted again: the file would hold the old one
                disabled:
                  setupProblems.length > 0 || stale || processing || adding > 0,
                tip:
                  setupProblems[0] ??
                  `Save ${exportBase}${exportSuffix}.3mf for Bambu Studio`,
                onExport: () => void requestExport(),
              }
            : coming
              ? {
                  disabled: true,
                  tip: `Save ${coming.name}${exportSuffix}.3mf for Bambu Studio`,
                  onExport: () => {},
                }
              : null
        }
      />
      <FilePicker
        ref={corrFile}
        accept=".json,application/json"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          try {
            const n = Corr.importJSON(await f.text());
            const skip = Corr.lastImportSkipped();
            setInfo(
              `Imported ${n} corrections` +
                (skip ? `, skipped ${skip} (other filaments)` : ''),
            );
          } catch (er) {
            fail(`${f.name} could not be read`, (er as Error).message);
          }
        }}
      />
      {mySetup.input}
      <main
        className={editor ? 'workspace has-model' : 'workspace'}
        data-inspector={activeRow || coming?.inspector ? 'open' : 'closed'}
        style={
          {
            '--panel-w': `${panelWidth}px`,
            ...(leftWidth === undefined
              ? {}
              : { '--left-user': `${leftWidth}px` }),
          } as CSSProperties
        }
      >
        {!phone && leftAside}
        {coming && !phone && <aside className="left" aria-label="Palette" />}
        {editor && (
          <Splitter
            side="left"
            label="Resize palette"
            // unset = the stylesheet's --left-w at this window width
            value={leftWidth ?? (window.innerWidth <= 1279 ? 272 : 312)}
            min={LEFT_MIN}
            max={LEFT_MAX}
            onChange={(w) => setLeftWidth(clampLeft(w))}
            onReset={() => setLeftWidth(undefined)}
          />
        )}
        <section className={`stage${rotating ? ' turning' : ''}`}>
          {model ? (
            <>
              <Viewer
                objects={views}
                selectedId={object?.id}
                plates={
                  showPlate
                    ? (placed ? layout.plates : [[0, 0] as const]).map(bedSpec)
                    : undefined
                }
                focus={focus}
                mark={mark}
                onSelectObject={
                  several ? (id) => setPick({ id, filter: false }) : undefined
                }
                mode={mode}
                optics={optics}
                transparency={transparency}
                peel={peel}
                resetTick={resetTick}
                light={{ id: effLight.id, dir: dirOf(effLight) }}
                rotate={
                  rotating
                    ? {
                        onTurn: turnModel,
                        onLay: (n) =>
                          orient('Lay on face', mulRot(rot, layOnFaceRot(n))),
                        onLeave: () => setRotating(false),
                      }
                    : undefined
                }
                onPickRegion={(hit) => {
                  if (hit === null) {
                    setPick(null);
                    return setActive(null);
                  }
                  // a click on a model marks it; the palette is not filtered
                  if (several) setPick({ id: hit.id, filter: false });
                  const of = objects.find((o) => o.id === hit.id) ?? object;
                  const id = of?.colours[hit.extruder] ?? hit.extruder;
                  const g = groups.find((x) => x.members.includes(id));
                  if (g) setActive(g.id);
                }}
              />
              {(processing || busy || adding > 0) && loadingNote}
              {dropTargets}
              <div className="stagehead">
                <ViewSwitch mode={mode} onMode={setMode} />
                <StageRail
                  compact={!!phone}
                  onFit={() => setResetTick((t) => t + 1)}
                  light={effLight.id}
                  onLight={pickLight}
                  dir={dirOf(effLight)}
                  {...lightProps}
                  onLightPage={
                    phone
                      ? () => {
                          setActive(null);
                          setSummaryOpen(false);
                          setSheetPage('light');
                          raiseSheet();
                        }
                      : undefined
                  }
                  seeThrough={transparency}
                  onSeeThrough={setTransparencyPick}
                  plate={showPlate}
                  onPlate={setShowPlate}
                  orient={{
                    on: rotating,
                    rotated: !isIdentityRot(rot),
                    onToggle: setRotating,
                    onTurn: turnModel,
                    onReset: () => orient('Reset orientation', ROT_IDENT),
                  }}
                />
              </div>
              {phone && historyBar && (
                <Toolbar name="History" className="stagesteps">
                  <HistoryButtons history={historyBar} />
                </Toolbar>
              )}
              {!phone && facts}
            </>
          ) : coming ? (
            <>
              {loadingNote}
              {dropTargets}
            </>
          ) : (
            <EmptyState
              status={processing ? 'Processing…' : busy ? 'Loading…' : null}
              onCancel={onCancelLoading}
              setup={
                <SetupCard
                  status={setup}
                  printerName={
                    printerComparable(printer)
                      ? printerShortName(printerKey(printer))
                      : printer.name
                  }
                  onChange={() => setShowPrinter(true)}
                  onCalibrate={() => setShowCal(true)}
                  onLoadSetup={hasSetup ? undefined : mySetup.choose}
                />
              }
              onOpen={openPicker}
              onGuide={() => setGuideOpen(true)}
              onExample={(e) => void loadExample(e)}
              onFiles={(fs) => void openFiles(fs)}
            />
          )}
          {exportWaiting && (
            <ExportWait
              name={title}
              stage={exportWaiting}
              onCancel={cancelExportWait}
            />
          )}
          <FilePicker
            ref={fileInput}
            accept={ACCEPT}
            multiple
            onChange={(e) => {
              const fs = [...(e.target.files ?? [])];
              const to = choosing.current;
              choosing.current = 'open';
              if (fs.length) {
                if (typeof to === 'function') to(fs);
                else if (to === 'add') addModels(fs);
                else void openFiles(fs);
              }
              e.target.value = '';
            }}
          />
        </section>
        {(model ? activeRow : coming?.inspector) && (
          <Splitter
            value={panelWidth}
            min={PANEL_MIN}
            max={PANEL_MAX}
            onChange={(w) => setPanelWidth(clampPanel(w))}
            onReset={() => setPanelWidth(PANEL_DEFAULT)}
          />
        )}
        {coming?.inspector && !phone && (
          <aside className="right" aria-label="Inspector" />
        )}
        {!phone && rightAside}
        {phone && editor && (
          <Sheet
            docked={phone === 'side'}
            snap={sheetSnap}
            onSnap={setSheetSnap}
            onDismiss={phonePage ? closePage : undefined}
          >
            {!phonePage && facts}
            {leftAside}
            {rightAside}
            {phonePage && phonePage !== 'colour' && (
              <aside className="page" key={phonePage}>
                {phonePage === 'summary' ? (
                  <SheetPage title="Print summary" onBack={closePage}>
                    <PrintSummary
                      estimate={estimate}
                      rows={useRows}
                      layerHeight={layerHeight}
                      walls={walls}
                    />
                  </SheetPage>
                ) : phonePage === 'light' ? (
                  <SheetPage title="Lighting" onBack={closePage}>
                    <LightPanel
                      value={effLight.id}
                      onPick={pickLight}
                      dir={dirOf(effLight)}
                      {...lightProps}
                    />
                  </SheetPage>
                ) : (
                  <SheetPage title="Palette settings" onBack={closePage}>
                    {mixControls}
                    {sizeControls}
                  </SheetPage>
                )}
              </aside>
            )}
          </Sheet>
        )}
      </main>
      {mySetup.prompt}
      {setupClear.dialogs}
      <div className="messages">
        {problem && (
          <Message
            kind="error"
            detail={problem.detail}
            onClose={() => setProblem(null)}
            actions={
              problem.addFiles ? (
                <LinkButton onClick={() => pickFor(problem.addFiles!.take)}>
                  {problem.addFiles.label}
                </LinkButton>
              ) : (
                problem.openAnother && (
                  <LinkButton onClick={openPicker}>Open another</LinkButton>
                )
              )
            }
          >
            {problem.text}
          </Message>
        )}
        <StorageNotice onSave={() => void mySetup.save()} />
        {cleared?.shown && (
          <Message
            kind="done"
            testId="setup-cleared"
            onClose={() => setCleared((c) => c && { ...c, shown: false })}
            actions={
              <LinkButton
                onClick={() => {
                  setCleared(null);
                  setupClear.undo();
                }}
              >
                Undo
              </LinkButton>
            }
          >
            Setup cleared
          </Message>
        )}
        <RebakeBanner />
        {/* one message at a time: the refinement of the new table stays quiet under its announcement */}
        {info?.text !== UPDATED && <RefineStatus />}
        {lateColours > 0 && (
          <Message
            kind="warn"
            testId="late-estimate"
            closeLabel="Keep export"
            onClose={() => {
              // kept: the guard stays on for every later table, so no route changes these colours silently
              setLateEstimate(false);
              setExported({
                hash: recipesHash(pal.recipes),
                epoch: tableEpoch,
                corr: Corr.getVersion(),
              });
            }}
            actions={
              <LinkButton
                onClick={() => {
                  // the colours the notice counted: the same solve, applied
                  history.commit(
                    {
                      ...history.state,
                      pal: { ...pal, recipes: solveAgain() },
                    },
                    'Update colours for the new estimate',
                  );
                  setLateEstimate(false);
                  setExported(null);
                  setShowChecklist(false);
                }}
              >
                Update and re-export
              </LinkButton>
            }
          >
            {lateColours} {lateColours === 1 ? 'colour has' : 'colours have'} a
            better mix
          </Message>
        )}
        {corrHeld > 0 && (
          <Message
            kind="warn"
            testId="corr-held"
            detail="From an earlier version: filaments unknown."
            actions={
              <>
                <LinkButton
                  onClick={() =>
                    setInfo(
                      `Attached ${Corr.attachQuarantine()} corrections to ${fset.name}`,
                    )
                  }
                >
                  Use
                </LinkButton>
                <LinkButton onClick={() => Corr.discardQuarantine()}>
                  Discard
                </LinkButton>
              </>
            }
          >
            {corrHeld} older correction{corrHeld === 1 ? '' : 's'}: use for{' '}
            {fset.name}?
          </Message>
        )}
        {spoolNote &&
          spoolNote.model === objects[0]?.source.loaded &&
          !Object.keys(pal.transparency ?? {}).length && (
            <Message
              kind="done"
              testId="transparent-added"
              onClose={() => setSpoolNote(null)}
              actions={
                spoolNote.parts && (
                  <LinkButton onClick={showParts}>Show parts</LinkButton>
                )
              }
            >
              {spoolNote.text}
            </Message>
          )}
        {info && (
          <Message
            kind={info.warn ? 'warn' : 'done'}
            onClose={() => setInfo(null)}
            actions={
              info.undo && (
                <LinkButton
                  onClick={() => {
                    setInfo(null);
                    info.undo!();
                  }}
                >
                  Undo
                </LinkButton>
              )
            }
          >
            {info.text}
          </Message>
        )}
      </div>
      {checklist && model && (
        <ExportDialog
          list={checklist}
          estimate={estimate}
          rows={useRows}
          cal={calStates}
          warnings={warnings}
          onWarning={onWarning}
          name={title}
          fileName={`${exportBase}${exportSuffix}.3mf`}
          build={buildExport}
          note={
            dropped?.layerHeight
              ? `Layer height ${printProcess.layerHeight} mm`
              : null
          }
          left={dropped?.left}
          apart={apart}
          save={saveExport}
          onClose={() => setShowChecklist(false)}
        />
      )}
      {showExamples && (
        <ExamplesDialog
          onPick={(e) => void loadExample(e)}
          onAdd={model ? (e) => void addExample(e) : undefined}
          onClose={() => setShowExamples(false)}
        />
      )}
      {showPrinter && (
        <Nested value>
          <SetupPanel
            cal={calStates}
            status={setup}
            trust={trust}
            warnings={warnings}
            request={spoolRequest}
            blackMix={Object.values(pal.recipes).some(
              (r) => hasRecipe(r) && mixesBlackWithColour(r),
            )}
            onAction={openSetupAction}
            onSave={() => void mySetup.save()}
            onLoad={mySetup.choose}
            onClear={setupClear.ask}
            onRestore={setupClear.restore}
            onMessage={(text, o) =>
              o?.error
                ? fail(text, o.detail)
                : setInfo(text, { undo: o?.undo, sticky: !!o?.undo })
            }
            onClose={() => setShowPrinter(false)}
            onTransparentAdded={onTransparentAdded}
            onCalibrate={() => {
              setShowPrinter(false);
              setShowCal(true);
            }}
          />
        </Nested>
      )}
      {showCal && (
        <CalibrationDialog
          onClose={() => setShowCal(false)}
          onOpenSetup={() => {
            setShowCal(false);
            setShowPrinter(true);
          }}
          onSaveSetup={() => void mySetup.save()}
        />
      )}
      {showSwatchCal && (
        <CalibrationDialog
          swatch={stale ? null : swatch}
          onApplied={() => reoptimizeAll('Update colours for the calibration')}
          onClose={() => setShowSwatchCal(false)}
        />
      )}
      {guideOpen && (
        <GettingStarted
          hasModel={!!model}
          canExport={canExport}
          onClose={() => setGuideOpen(false)}
          onOpen={openPicker}
          onExamples={() => setShowExamples(true)}
          onSetup={() => setShowPrinter(true)}
          onColours={() => {
            setMode('predicted');
            if (!model) void loadExample(EXAMPLES[0]);
          }}
          onCalibrate={() => setShowCal(true)}
          onExport={() => void requestExport()}
        />
      )}
      {creditsOpen && (
        <Credits
          onClose={() => setCreditsOpen(false)}
          note={debug ? `Colour table ${TABLE_VERSION}` : undefined}
        />
      )}
    </div>
  );
}
