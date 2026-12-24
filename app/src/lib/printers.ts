// Printer profiles: how many physical filament slots (heads / AMS slots) a printer has, how many
// components one mixed slot may combine, and which Bambu Studio project template the 3mf export is built
// on. Built in: Bambu P3C (bundled template). Generic: the user uploads an EMPTY project .3mf saved from
// their own printer/preset in Bambu Studio and we reuse its settings and identity files.
import JSZip from 'jszip';
import type { FilamentSet } from './filaments';
import { PRINTER_CATALOGUE } from './printers/catalogue';
import { bedOf, type BedParams } from './printers/bed';
import { modelTemplateFile } from './printers/templates';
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
/**
 * Catalogue model id of an uploaded template, from its printer_model (model name) or printer_settings_id
 * (a nozzle preset name or Bambu setting id); undefined when it matches no catalogue model.
 */
export function catalogueIdOfTemplate(settings: Settings): string | undefined {
  const model = str(settings.printer_model);
  const preset = str(settings.printer_settings_id);
  return PRINTER_CATALOGUE.models.find(
    (m) =>
      (model !== undefined && m.name === model) ||
      (preset !== undefined &&
        Object.values(m.nozzles).some(
          (n) => n.preset === preset || n.settingId === preset,
        )),
  )?.id;
}

/**
 * Identity of the machine a profile stands for, kept with every saved calibration: the catalogue model id
 * (also for an uploaded template that matches a catalogue model), else `custom:<profile id>`. Absent on an
 * old calibration = P3C.
 */
export const printerKey = (p: PrinterProfile): string =>
  p.modelId ??
  (p.template ? catalogueIdOfTemplate(p.template.settings) : undefined) ??
  (p.template ? `custom:${p.id}` : p.id);

/** False for an uploaded template that matches no catalogue model: nothing can be said about printer mismatch. */
export const printerComparable = (p: PrinterProfile): boolean =>
  !printerKey(p).startsWith('custom:');
export const P3C_PROFILE: PrinterProfile = {
  id: P3C_ID,
  name: 'Bambu Lab P3C',
  physicalSlots: 5,
  maxMixComponents: MAX_MIX_COMPONENTS,
  modelId: P3C_ID,
  builtin: true,
};

/** Studio's limits at the pinned tag (Model.hpp 718-721): 32 physical and 64 mixed filaments in one project. */
export const MAX_PHYSICAL_SLOTS = 32;
export const MAX_STUDIO_MIXED = 64;
export const MAX_STUDIO_TOTAL = 96;

/** Printer ids of the removed head-count setting; saved data naming one means the P3C. */
export const isRetiredPrinterId = (id: unknown): boolean =>
  id === 'bambu-p3c-heads' ||
  id === 'bambu-p3c-6head' ||
  id === 'bambu-p3c-6head-colour';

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
 * (printable_area, bed_exclude_area, printer_model, printer_settings_id, nozzle data, gcode...). The P3C
 * and an unknown model id give the P3C template itself.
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

/** Bambu stores most project settings as one-element lists: the value itself, or the first element of a list. */
export const firstValue = (v: unknown): unknown =>
  Array.isArray(v) ? v[0] : v;

/** What the print process of a printer's template says about the layers, read once. */
export interface ProcessSettings {
  /** the template's project settings, as the exported file carries them */
  settings: Settings;
  /** layer height in mm; absent when the template has none */
  layerHeight: number | undefined;
  /** wall count; absent when the template has none */
  wallLoops: number | undefined;
  /** whether Bambu Studio splits each layer into sub-layers per mixed component (on unless the template says 0) */
  mixedSublayer: boolean;
}

export function processSettings(p: PrinterProfile): ProcessSettings {
  const settings = templateOf(p).settings;
  return {
    settings,
    layerHeight: Number(firstValue(settings.layer_height)) || undefined,
    wallLoops: Number(firstValue(settings.wall_loops)) || undefined,
    mixedSublayer:
      String(firstValue(settings.enable_mixed_color_sublayer) ?? '1') !== '0',
  };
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
