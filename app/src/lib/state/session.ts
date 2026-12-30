// Session state: what a desktop app would restore on relaunch. One versioned, serialisable schema:
//
//   localStorage  KEYS.session  { v, prefs, project }     small JSON, debounced autosave
//   IndexedDB     blobs/project-files[-n]                each source's file bytes (large)
//
// `prefs` are global (survive "Clear model"); `project` is per loaded model (cleared with it).
// Printer/filament setup, calibration, library and corrections are global and have their own keys
// (see KEYS); they are not part of this envelope. Docs: docs/state.md.
import type { MatchMode } from '../optimizer';
import { isIdentityRot } from '../orientation';
import type { OptimizerParams } from '../optimizer';
import { DEFAULT_PARAMS } from '../optimizer';
import type { PaletteState, Transparency } from '../palette';
import type { Recipe } from '../types';
import { migrate, type Migrations } from './migrate';
import {
  KEYS,
  idbDelete,
  idbGet,
  idbPut,
  lsReadJSON,
  lsWriteJSON,
} from './storage';

export const SESSION_VERSION = 5;
export const PANEL_MIN = 280;
export const PANEL_MAX = 720;
export const PANEL_DEFAULT = 344;
/**
 * The palette panel (left). Its default comes from the stylesheet (--left-w: 312, 272 under 1280 px), so the
 * stored width is absent until the user resizes it. The minimum is the narrowest default the layout ships.
 */
export const LEFT_MIN = 272;
export const LEFT_MAX = 480;

export type ViewMode = 'painted' | 'predicted';

export interface Prefs {
  /** side panel width in px */
  panelWidth: number;
  /** width of the palette panel; absent = the stylesheet's default */
  leftWidth?: number;
  mode: ViewMode;
  /** null = automatic (on when a filament is see-through) */
  transparency: boolean | null;
  /** the build plate under the model; absent = shown */
  plate?: false;
}

/** One object of the plate (lib/scene/scene.ts PlacedObject) without its geometry. */
export interface ObjectState {
  id: number;
  /** display / export base name */
  name: string;
  /** the file's extruder -> palette colour id */
  colours: Record<number, number>;
  /** the IndexedDB record that holds the object's source files */
  record: string;
  /** a share of the file: the build items it is made of (lib/scene/share.ts); absent = the whole file */
  items?: number[];
  /** of a share: the file's name without its extension */
  file?: string;
  /** print orientation (lib/orientation.ts Rot); absent = as loaded */
  rot?: number[];
  /** footprint centre on the bed; null = as in the file */
  at: [number, number] | null;
  /** textured-model conversion settings (null for painted 3mf) */
  tex: { sizeMm: number; paletteSize: number } | null;
  /** the Match colours mode the texture was converted with (absent: the one of `params`) */
  texMode?: MatchMode;
}

export interface ProjectState {
  objects: ObjectState[];
  /** one palette for the plate, keyed by colour id */
  palette: PaletteState;
  params: OptimizerParams;
  /** group ids hidden in the viewer */
  hidden: number[];
  /** group id of the sticky-highlighted row */
  active: number | null;
}

export interface SessionState {
  v: number;
  prefs: Prefs;
  project: ProjectState | null;
}

export const defaultPrefs = (): Prefs => ({
  panelWidth: PANEL_DEFAULT,
  mode: 'predicted',
  transparency: null,
});
export const emptySession = (): SessionState => ({
  v: SESSION_VERSION,
  prefs: defaultPrefs(),
  project: null,
});

/** The IndexedDB record of the first object's files (the only one before v4). */
export const FILES_KEY = 'project-files';

/**
 * Upgrades by the version they start from. v1 -> v2: palettes may carry `transparency` per extruder; v1 had
 * none, so nothing to rewrite (every group stays opaque). v2 -> v3: filaments of the stored setup gain an
 * optional `material` and `transparency` (sets.ts `cleanSet` reads them); the session envelope itself is
 * unchanged, so the step only moves the version. v3 -> v4: the one model of a project becomes the one object of a
 * plate, its colour ids the model's own extruder numbers, its files the record that is already there. v4 -> v5:
 * objects may be shares of a file; v4 had none.
 */
export const SESSION_MIGRATIONS: Migrations = {
  1: (old) => ({ ...old }),
  2: (old) => ({ ...old }),
  3: (old) => {
    const p = old.project;
    if (!isObj(p)) return { ...old };
    const { name, tex, texMode, rot, ...rest } = p;
    const targets =
      isObj(p.palette) && isObj(p.palette.targets) ? p.palette.targets : {};
    const colours = Object.fromEntries(
      Object.keys(targets).map((e) => [e, +e]),
    );
    return {
      ...old,
      project: {
        ...rest,
        objects: [
          {
            id: 1,
            name,
            colours,
            record: FILES_KEY,
            rot,
            at: null,
            tex,
            texMode,
          },
        ],
      },
    };
  },
  4: (old) => ({ ...old }),
};

// ---- sanitising: anything read back is untrusted ----------------------------------------------------

const isObj = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);
const isNum = (x: unknown): x is number =>
  typeof x === 'number' && Number.isFinite(x);
const intList = (x: unknown): number[] =>
  Array.isArray(x) ? x.filter((n): n is number => Number.isInteger(n)) : [];
export const clampPanel = (w: number): number =>
  Math.min(PANEL_MAX, Math.max(PANEL_MIN, Math.round(w)));
export const clampLeft = (w: number): number =>
  Math.min(LEFT_MAX, Math.max(LEFT_MIN, Math.round(w)));

function cleanRecipe(x: unknown): Recipe | null {
  if (!isObj(x) || !Array.isArray(x.slots) || !Array.isArray(x.ratios))
    return null;
  const slots = x.slots;
  const ratios = x.ratios;
  if (
    slots.length < 1 ||
    slots.length > 3 ||
    slots.length !== ratios.length ||
    !slots.every((n) => Number.isInteger(n) && n >= 1) ||
    !ratios.every((n) => isNum(n) && n >= 0)
  )
    return null;
  return { slots: [...slots] as number[], ratios: [...ratios] as number[] };
}

const HEX = /^#[0-9a-fA-F]{6}$/;

const BACKGROUNDS = ['white', 'black', 'backlit', 'scene'] as const;

function cleanTransparency(x: unknown): Transparency | null {
  if (!isObj(x) || (x.kind !== 'clear' && x.kind !== 'tinted')) return null;
  // 0 percent is opaque: no setting
  if (x.percent === 0) return null;
  const t: Transparency = { kind: x.kind };
  if (isNum(x.percent) && x.percent > 0 && x.percent <= 100)
    t.percent = x.percent;
  if (typeof x.tintHex === 'string' && HEX.test(x.tintHex))
    t.tintHex = x.tintHex;
  if (isNum(x.attenuationMm) && x.attenuationMm > 0)
    t.attenuationMm = x.attenuationMm;
  if (x.thicknessMm === 'auto') t.thicknessMm = 'auto';
  else if (isNum(x.thicknessMm) && x.thicknessMm > 0)
    t.thicknessMm = x.thicknessMm;
  const bg = BACKGROUNDS.find((b) => b === x.background);
  if (bg) t.background = bg;
  if (isNum(x.slot) && Number.isInteger(x.slot) && x.slot > 0) t.slot = x.slot;
  const m = x.mix;
  if (
    isObj(m) &&
    isNum(m.slot) &&
    Number.isInteger(m.slot) &&
    m.slot > 0 &&
    isNum(m.share) &&
    m.share > 0 &&
    m.share < 1
  )
    t.mix = { slot: m.slot, share: m.share };
  return t;
}

export function cleanPalette(x: unknown): PaletteState | null {
  if (!isObj(x) || !isObj(x.targets)) return null;
  const targets: Record<number, string> = {};
  for (const [k, v] of Object.entries(x.targets))
    if (Number.isInteger(+k) && typeof v === 'string' && HEX.test(v))
      targets[+k] = v;
  if (!Object.keys(targets).length) return null;
  const recipes: Record<number, Recipe> = {};
  if (isObj(x.recipes))
    for (const [k, v] of Object.entries(x.recipes)) {
      const r = cleanRecipe(v);
      if (r && Number.isInteger(+k)) recipes[+k] = r;
    }
  const links = Array.isArray(x.links)
    ? x.links.filter(
        (l): l is [number, number] =>
          Array.isArray(l) &&
          l.length === 2 &&
          Number.isInteger(l[0]) &&
          Number.isInteger(l[1]),
      )
    : [];
  const transparency: Record<number, Transparency> = {};
  if (isObj(x.transparency))
    for (const [k, v] of Object.entries(x.transparency)) {
      const t = cleanTransparency(v);
      if (t && Number.isInteger(+k) && +k in targets) transparency[+k] = t;
    }
  return {
    targets,
    recipes,
    ...(Object.keys(transparency).length ? { transparency } : {}),
    locked: intList(x.locked),
    ...(intList(x.custom).some((e) => e in targets)
      ? { custom: intList(x.custom).filter((e) => e in targets) }
      : {}),
    links,
    separated: intList(x.separated),
    // `cap` of older sessions is the palette size; the merge threshold is gone
    ...(isNum(x.size) || isNum(x.cap)
      ? {
          size: Math.max(
            0,
            Math.floor(isNum(x.size) ? x.size : (x.cap as number)),
          ),
        }
      : {}),
    ...(isNum(x.lambda) ? { lambda: Math.max(0, x.lambda) } : {}),
  };
}

function cleanParams(x: unknown): OptimizerParams {
  const o = isObj(x) ? x : {};
  return {
    simplicityPenalty: isNum(o.simplicityPenalty)
      ? o.simplicityPenalty
      : DEFAULT_PARAMS.simplicityPenalty,
    ...(o.matchMode === 'baseline' || o.matchMode === 'none'
      ? { matchMode: o.matchMode }
      : {}),
  };
}

function cleanPrefs(x: unknown): Prefs {
  const o = isObj(x) ? x : {};
  const d = defaultPrefs();
  return {
    panelWidth: isNum(o.panelWidth) ? clampPanel(o.panelWidth) : d.panelWidth,
    ...(isNum(o.leftWidth) ? { leftWidth: clampLeft(o.leftWidth) } : {}),
    mode: o.mode === 'painted' || o.mode === 'predicted' ? o.mode : d.mode,
    transparency: typeof o.transparency === 'boolean' ? o.transparency : null,
    ...(o.plate === false ? { plate: false as const } : {}),
  };
}

/** A stored orientation must be a proper rotation (orthonormal, det +1); anything else is dropped. */
function cleanRot(x: unknown): number[] | null {
  if (!Array.isArray(x) || x.length !== 9 || !x.every(isNum)) return null;
  const r = x as number[];
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++) {
      let d = 0;
      for (let k = 0; k < 3; k++) d += r[i * 3 + k] * r[j * 3 + k];
      if (Math.abs(d - (i === j ? 1 : 0)) > 1e-6) return null;
    }
  const det =
    r[0] * (r[4] * r[8] - r[5] * r[7]) -
    r[1] * (r[3] * r[8] - r[5] * r[6]) +
    r[2] * (r[3] * r[7] - r[4] * r[6]);
  return Math.abs(det - 1) < 1e-6 && !isIdentityRot(r) ? r : null;
}

function cleanColours(x: unknown): Record<number, number> {
  const out: Record<number, number> = {};
  if (isObj(x))
    for (const [k, v] of Object.entries(x))
      if (Number.isInteger(+k) && Number.isInteger(v)) out[+k] = v as number;
  return out;
}

function cleanObject(x: unknown): ObjectState | null {
  if (!isObj(x) || typeof x.name !== 'string' || !Number.isInteger(x.id))
    return null;
  const colours = cleanColours(x.colours);
  if (!Object.keys(colours).length) return null;
  const t = isObj(x.tex) ? x.tex : null;
  const rot = cleanRot(x.rot);
  const at = x.at;
  const items = intList(x.items).filter((i) => i >= 0);
  return {
    id: x.id as number,
    name: x.name,
    colours,
    record:
      typeof x.record === 'string' && x.record.startsWith(FILES_KEY)
        ? x.record
        : FILES_KEY,
    ...(items.length ? { items } : {}),
    ...(items.length && typeof x.file === 'string' ? { file: x.file } : {}),
    at:
      Array.isArray(at) && at.length === 2 && at.every(isNum)
        ? [at[0] as number, at[1] as number]
        : null,
    tex:
      t && isNum(t.sizeMm) && isNum(t.paletteSize)
        ? { sizeMm: t.sizeMm, paletteSize: t.paletteSize }
        : null,
    ...(x.texMode === 'baseline' || x.texMode === 'none'
      ? { texMode: x.texMode }
      : {}),
    ...(rot ? { rot } : {}),
  };
}

function cleanProject(x: unknown): ProjectState | null {
  if (!isObj(x) || !Array.isArray(x.objects)) return null;
  const palette = cleanPalette(x.palette);
  const objects = x.objects
    .map(cleanObject)
    .filter((o): o is ObjectState => o !== null);
  if (!palette || !objects.length) return null;
  return {
    objects,
    palette,
    params: cleanParams(x.params),
    hidden: intList(x.hidden),
    active: Number.isInteger(x.active) ? (x.active as number) : null,
  };
}

/** Parse + migrate + sanitise stored data. Anything unusable gives a clean session (never throws). */
export function parseSession(raw: unknown): SessionState {
  const m = migrate(raw, SESSION_VERSION, SESSION_MIGRATIONS);
  if (!m) return emptySession();
  return {
    v: SESSION_VERSION,
    prefs: cleanPrefs(m.prefs),
    project: cleanProject(m.project),
  };
}

// ---- persistence ----------------------------------------------------------------------------------

export const loadSession = (): SessionState =>
  parseSession(lsReadJSON(KEYS.session));

export const saveSession = (s: SessionState): boolean =>
  lsWriteJSON(KEYS.session, s);

/** One file of a loaded model (a .3mf, or a .glb / .obj / .mtl / texture ... set). */
export interface StoredFile {
  name: string;
  data: ArrayBuffer;
}

export const saveProjectFiles = (
  files: StoredFile[],
  record = FILES_KEY,
): Promise<boolean> => idbPut('blobs', record, files);

export async function loadProjectFiles(
  record = FILES_KEY,
): Promise<StoredFile[] | null> {
  const f = await idbGet<unknown>('blobs', record);
  if (!Array.isArray(f) || !f.length) return null;
  const ok = f.every(
    (x) =>
      isObj(x) && typeof x.name === 'string' && x.data instanceof ArrayBuffer,
  );
  return ok ? (f as StoredFile[]) : null;
}

export const deleteProjectFiles = (record: string): Promise<void> =>
  idbDelete('blobs', record);

/**
 * Forget the loaded model: its files and per-project state. Prefs, printer setup, calibration, library
 * and corrections are global and stay.
 */
export async function clearProject(): Promise<void> {
  saveSession({ ...loadSession(), project: null });
  await idbDelete('blobs', FILES_KEY);
}
