// Printer profiles: how many physical filament slots (heads / AMS slots) a printer has, how many
// components one mixed slot may combine, and which Bambu Studio project template the 3mf export is built
// on. Built in: Bambu P3C (bundled template). Generic: the user uploads an EMPTY project .3mf saved from
// their own printer/preset in Bambu Studio and we reuse its settings and identity files.
import JSZip from 'jszip';
import type { FilamentSet } from './filaments';
import { bedOf, type BedParams } from './printers/bed';
import { loadModelTemplateFile, modelTemplateFile } from './printers/templates';
import p3cSettings from '../assets/p3c_project_settings.json';
import p3cSliceInfo from '../assets/p3c_template/slice_info.config?raw';
import p3cFilament1 from '../assets/p3c_template/filament_settings_1.config?raw';
import p3cFilament2 from '../assets/p3c_template/filament_settings_2.config?raw';

/** Slicer version of the user's P3C template; written into slice_info and the model Application metadata. */
export const TEMPLATE_APPLICATION = 'BambuStudio-02.09.02.62';

export type Settings = Record<string, unknown>;

/** The files of an empty Bambu Studio project that identify the printer/preset. */
export interface ProjectTemplate {
  /** Metadata/project_settings.config (parsed JSON) */
  settings: Settings;
  /** Metadata/slice_info.config text */
  sliceInfo: string;
  /** Metadata/filament_settings_N.config files: file name -> text */
  filamentSettings: { file: string; text: string }[];
  /** slicer version string, e.g. BambuStudio-02.09.02.62 */
  application: string;
}

export interface PrinterProfile {
  id: string;
  name: string;
  /** physical filament slots (heads / AMS slots); mixed slots are numbered from physicalSlots + 1 */
  physicalSlots: number;
  /** most components one mixed slot may combine (Bambu Studio export supports 3) */
  maxMixComponents: number;
  /** catalogue model (src/lib/printers/catalogue.json) whose bed the calibration and export use; absent: the P3C bed */
  modelId?: string;
  /** built-in profiles use the bundled P3C template */
  builtin?: boolean;
  /** uploaded project template (absent for the built-in P3C) */
  template?: ProjectTemplate;
  /** what was read from the uploaded template, for display */
  info?: TemplateInfo;
}

/** The exporter writes up to 3 components per mixed slot; the catalogue has no per-model limit. */
export const MAX_MIX_COMPONENTS = 3;
export const P3C_ID = 'bambu-p3c';
export const P3C_PROFILE: PrinterProfile = {
  id: P3C_ID,
  name: 'Bambu Lab P3C',
  physicalSlots: 5,
  maxMixComponents: MAX_MIX_COMPONENTS,
  modelId: P3C_ID,
  builtin: true,
};

export const P3C_TEMPLATE: ProjectTemplate = {
  settings: p3cSettings as unknown as Settings,
  sliceInfo: p3cSliceInfo,
  filamentSettings: [
    { file: 'Metadata/filament_settings_1.config', text: p3cFilament1 },
    { file: 'Metadata/filament_settings_2.config', text: p3cFilament2 },
  ],
  application: TEMPLATE_APPLICATION,
};

const modelTemplates = new Map<string, ProjectTemplate>();
/**
 * Template of a catalogue model: the P3C template with the model's machine and process keys laid over it
 * (printable_area, bed_exclude_area, printer_model, printer_settings_id, nozzle data, gcode...). The P3C,
 * an unknown model id and a model whose template is not loaded yet (see `ensureTemplate`) give the P3C
 * template itself. Stays synchronous so the P3C path is unchanged.
 */
export function modelTemplate(modelId?: string): ProjectTemplate {
  const f =
    modelId && modelId !== P3C_ID ? modelTemplateFile(modelId) : undefined;
  if (!f) return P3C_TEMPLATE;
  let t = modelTemplates.get(modelId!);
  if (!t) {
    t = {
      ...P3C_TEMPLATE,
      settings: { ...P3C_TEMPLATE.settings, ...f.keys },
    };
    modelTemplates.set(modelId!, t);
  }
  return t;
}

/** An uploaded template keeps its own; else the active catalogue model's; else the P3C's. */
export const templateOf = (p: PrinterProfile): ProjectTemplate =>
  p.template ?? modelTemplate(p.modelId);

let notice: string | null = null;
const noticeSubs = new Set<() => void>();
/** Message for the user when a picked printer's data could not be loaded and the P3C's is used instead. */
export const getTemplateNotice = (): string | null => notice;
export const subscribeTemplateNotice = (fn: () => void): (() => void) => {
  noticeSubs.add(fn);
  return () => void noticeSubs.delete(fn);
};
function setNotice(m: string | null): void {
  if (m === notice) return;
  notice = m;
  noticeSubs.forEach((f) => f());
}

/**
 * Loads the template of the profile's catalogue model (lazy chunk; the P3C and uploaded templates need
 * none). On failure or an unknown model the P3C template is used and a notice is set; the notice is cleared
 * once a printer loads fine.
 */
export async function ensureTemplate(p: PrinterProfile): Promise<void> {
  if (p.template || !p.modelId || p.modelId === P3C_ID) {
    setNotice(null);
    return;
  }
  let ok = false;
  try {
    ok = !!(await loadModelTemplateFile(p.modelId));
  } catch {
    ok = false;
  }
  setNotice(
    ok
      ? null
      : `The settings for ${p.name} could not be loaded, so the Bambu Lab P3C settings are used for now. Check your connection and select the printer again.`,
  );
}

export interface TemplateInfo {
  /** printer preset name (printer_settings_id) */
  printerName: string;
  /** parent preset the printer inherits from, when any */
  inherits?: string;
  /** filaments in the template project */
  filamentCount: number;
  application: string;
  /** whether the template's Bambu Studio writes mixed-filament settings */
  supportsMixed: boolean;
}

const str = (v: unknown): string | undefined => {
  const x = Array.isArray(v) ? v[0] : v;
  return typeof x === 'string' && x && x !== 'None' ? x : undefined;
};

/** Read an empty Bambu Studio project and turn it into a template + a readable summary. */
export async function parseTemplate3mf(
  bytes: ArrayBuffer | Uint8Array,
): Promise<{ template: ProjectTemplate; info: TemplateInfo }> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(bytes);
  } catch {
    throw new Error('Not a .3mf (zip) file');
  }
  const ps = zip.file('Metadata/project_settings.config');
  if (!ps)
    throw new Error(
      'No Metadata/project_settings.config: save an empty project from Bambu Studio (File > Save Project As) and upload that',
    );
  let settings: Settings;
  try {
    settings = JSON.parse(await ps.async('string')) as Settings;
  } catch {
    throw new Error('project_settings.config is not valid JSON');
  }
  const colours = settings.filament_colour;
  if (!Array.isArray(colours) || !colours.length)
    throw new Error('The project has no filaments (filament_colour missing)');
  const sliceInfo = zip.file('Metadata/slice_info.config');
  const filamentSettings: ProjectTemplate['filamentSettings'] = [];
  const fnames = Object.keys(zip.files)
    .filter((f) => /^Metadata\/filament_settings_\d+\.config$/.test(f))
    .sort(
      (a, b) =>
        parseInt(a.replace(/\D/g, ''), 10) - parseInt(b.replace(/\D/g, ''), 10),
    );
  for (const file of fnames)
    filamentSettings.push({
      file,
      text: await zip.file(file)!.async('string'),
    });
  const model = await zip.file('3D/3dmodel.model')?.async('string');
  const application =
    (model &&
      /<metadata name="Application">([^<]*)<\/metadata>/.exec(model)?.[1]) ||
    /key="X-BBL-Client-Version" value="([^"]*)"/
      .exec((await sliceInfo?.async('string')) ?? '')?.[1]
      ?.replace(/^/, 'BambuStudio-') ||
    TEMPLATE_APPLICATION;
  const template: ProjectTemplate = {
    settings,
    sliceInfo:
      (await sliceInfo?.async('string')) ??
      `<?xml version="1.0" encoding="UTF-8"?>\n<config>\n  <header>\n    <header_item key="X-BBL-Client-Type" value="slicer"/>\n    <header_item key="X-BBL-Client-Version" value="${application.replace(/^BambuStudio-/, '')}"/>\n  </header>\n</config>\n`,
    filamentSettings,
    application,
  };
  const info: TemplateInfo = {
    printerName:
      str(settings.printer_settings_id) ??
      str(settings.printer_model) ??
      'Bambu Studio printer',
    inherits: str(settings.inherits),
    filamentCount: colours.length,
    application,
    supportsMixed: Array.isArray(settings.filament_is_mixed),
  };
  return { template, info };
}

/** Profile from an uploaded template; physical slots default to the template's filament count. */
export function profileFromTemplate(
  id: string,
  t: { template: ProjectTemplate; info: TemplateInfo },
  physicalSlots = t.info.filamentCount,
  name = t.info.printerName,
): PrinterProfile {
  return {
    id,
    name,
    physicalSlots: Math.max(1, Math.floor(physicalSlots)),
    maxMixComponents: MAX_MIX_COMPONENTS,
    template: t.template,
    info: t.info,
  };
}

// ---- active profile (read by the exporter, strip and calibration plate builders) --------------------

let activeSetRef: FilamentSet | undefined;
/** Filament set whose colors fill the physical slots of an export (undefined: the template's own colors). */
export const getActiveFilamentSet = (): FilamentSet | undefined => activeSetRef;
export function setActiveFilamentSet(s: FilamentSet | undefined): void {
  activeSetRef = s;
}

let active: PrinterProfile = P3C_PROFILE;
export const getActivePrinter = (): PrinterProfile => active;
export function setActivePrinter(p: PrinterProfile): void {
  active = p;
}
/** Bed of the active printer (centre, usable box, exclude areas). */
export const getActiveBed = (): BedParams => bedOf(active);
