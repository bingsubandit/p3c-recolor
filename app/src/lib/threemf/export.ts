import JSZip from 'jszip';
import type { ColorAssignment, ExportFn } from '../types';
import template from '../../assets/p3c_project_settings.json';
import type { RawModel } from './load';
import { remapPaintString } from './paint';
import { recipeKey } from '../optimizer';
import { buildTexturedPackage } from '../textured/export3mf';
import type { TexturedRaw } from '../textured/types';
import sliceInfo from '../../assets/p3c_template/slice_info.config?raw';
import filamentSettings1 from '../../assets/p3c_template/filament_settings_1.config?raw';
import filamentSettings2 from '../../assets/p3c_template/filament_settings_2.config?raw';

/** Slicer version of the user's P3C template; written into slice_info and the model Application metadata. */
export const TEMPLATE_APPLICATION = 'BambuStudio-02.09.02.62';

type Settings = Record<string, unknown>;

const N_PHYS = 5;
const WHITE_SLOT = 5;
/** Template slot (1-based 6) whose values are copied for every mixed slot. */
const TEMPLATE_MIXED = 5; // 0-based

export interface SlotPlan {
  /** source extruder -> new slot (1-based) */
  map: Map<number, number>;
  /** mixed assignments in slot order (slot = 6 + index) */
  mixed: ColorAssignment[];
  total: number;
}

export function planSlots(assignments: ColorAssignment[]): SlotPlan {
  const byExt = new Map<number, ColorAssignment>();
  for (const a of assignments) byExt.set(a.sourceExtruder, a);
  const sorted = [...byExt.values()].sort(
    (a, b) => a.sourceExtruder - b.sourceExtruder,
  );
  const map = new Map<number, number>();
  const mixed: ColorAssignment[] = [];
  const slotOfKey = new Map<string, number>(); // identical recipes (merged colors) share one mixed slot
  for (const a of sorted) {
    if (a.recipe.slots.length === 1)
      map.set(a.sourceExtruder, a.recipe.slots[0]);
    else {
      const k = recipeKey(a.recipe);
      let slot = slotOfKey.get(k);
      if (slot === undefined) {
        mixed.push(a);
        slot = N_PHYS + mixed.length;
        slotOfKey.set(k, slot);
      }
      map.set(a.sourceExtruder, slot);
    }
  }
  return { map, mixed, total: N_PHYS + mixed.length };
}

/** Build the P3C project_settings object resized to 5 + M filament slots. */
export function buildP3CSettings(plan: SlotPlan): Settings {
  const T = template as unknown as Settings;
  const n = (T.filament_colour as string[]).length;
  const N = plan.total;
  const tIdx = (i: number) => (i < N_PHYS ? i : TEMPLATE_MIXED);
  const out: Settings = {};

  for (const [k, v] of Object.entries(T)) {
    if (!Array.isArray(v)) {
      out[k] = v;
      continue;
    }
    if (k === 'flush_volumes_matrix') {
      const m: string[] = [];
      for (let i = 0; i < N; i++)
        for (let j = 0; j < N; j++) {
          let ti = tIdx(i),
            tj = tIdx(j);
          // two different mixed slots: use a distinct mixed pair pattern, not the (0) diagonal
          if (i !== j && ti === tj) tj = TEMPLATE_MIXED + 1;
          m.push(v[ti * n + tj]);
        }
      out[k] = m;
    } else if (k === 'different_settings_to_system' || k === 'inherits_group') {
      // [process, filament_1..n, printer]
      const f = v.slice(1, 1 + n);
      const o = [v[0]];
      for (let i = 0; i < N; i++) o.push(f[tIdx(i)]);
      out[k] = o.concat(v.slice(1 + n));
    } else if (k === 'filament_self_index') {
      const b = v.length / n;
      const o: string[] = [];
      for (let i = 0; i < N; i++)
        for (let j = 0; j < b; j++) o.push(String(i + 1));
      out[k] = o;
    } else if (v.length >= n && v.length % n === 0) {
      const b = v.length / n;
      const o: unknown[] = [];
      for (let i = 0; i < N; i++)
        o.push(...v.slice(tIdx(i) * b, (tIdx(i) + 1) * b));
      out[k] = o;
    } else if (
      v.length > 0 &&
      v.every(
        (s) =>
          typeof s === 'string' &&
          /^[A-Za-z_]+:[-\d.,]+$/.test(s) &&
          s.split(':')[1].split(',').length === n,
      )
    ) {
      // e.g. filament_dev_value_count: "name:v,v,v..." with one value per filament
      out[k] = v.map((s: string) => {
        const [name, csv] = s.split(':');
        const vals = csv.split(',');
        const o: string[] = [];
        for (let i = 0; i < N; i++) o.push(vals[tIdx(i)]);
        return name + ':' + o.join(',');
      });
    } else out[k] = v;
  }

  plan.mixed.forEach((a, k) => {
    const j = N_PHYS + k;
    const pairs = a.recipe.slots
      .map((s, i) => [s, a.recipe.ratios[i]] as const)
      .sort((x, y) => x[0] - y[0]);
    (out.filament_is_mixed as string[])[j] = '1';
    (out.filament_mixed_components as string[])[j] = pairs
      .map((p) => p[0])
      .join(',');
    (out.filament_mixed_sublayer_ratios as string[])[j] = pairs
      .map((p) => p[1].toFixed(4))
      .join(',');
    (out.filament_colour as string[])[j] = a.previewHex;
    (out.filament_multi_colour as string[])[j] = a.previewHex;
  });
  return out;
}

/** Files from the source project that must not survive into a P3C project. */
const isStale = (f: string) =>
  /^Metadata\/process_settings_\d+\.config$/.test(f) ||
  f === 'Metadata/filament_sequence.json' ||
  /^Metadata\/plate_\d+\.json$/.test(f);

/** Settings/identity files shared by both export paths (painted-3mf and from-scratch textured). */
function writeP3CProject(zip: JSZip, plan: SlotPlan): void {
  zip.file(
    'Metadata/project_settings.config',
    JSON.stringify(buildP3CSettings(plan), null, 4),
  );
  zip.file('Metadata/slice_info.config', sliceInfo);
  zip.file('Metadata/filament_settings_1.config', filamentSettings1);
  zip.file('Metadata/filament_settings_2.config', filamentSettings2);
  for (const f of Object.keys(zip.files)) if (isStale(f)) zip.remove(f);
}

export const exportP3C: ExportFn = async (model, assignments) => {
  const plan = planSlots(assignments);
  const slotOf = (s: number) => (s === 0 ? 0 : (plan.map.get(s) ?? WHITE_SLOT));
  const gen = (z: JSZip) =>
    z.generateAsync({
      type: 'uint8array',
      compression: 'DEFLATE',
      compressionOptions: { level: 3 },
    });

  if ((model.raw as { kind?: string }).kind === 'textured') {
    const zip = buildTexturedPackage(
      model.raw as TexturedRaw,
      (s) => slotOf(s) || WHITE_SLOT,
      TEMPLATE_APPLICATION,
    );
    writeP3CProject(zip, plan);
    return gen(zip);
  }

  const raw = model.raw as RawModel;
  const zip = (raw.zip as unknown as { clone(): JSZip }).clone();

  // 1. project settings + template identity files
  writeP3CProject(zip, plan);
  // 2. paint_color remap in every model file
  const cache = new Map<string, string>();
  const fix = (s: string) => {
    let r = cache.get(s);
    if (r === undefined) {
      r = remapPaintString(s, slotOf);
      cache.set(s, r);
    }
    return r;
  };
  const modelNames = Object.keys(zip.files).filter(
    (f) => f.endsWith('.model') && !zip.files[f].dir,
  );
  for (const name of modelNames) {
    const text = await zip.file(name)!.async('string');
    if (!text.includes(' paint_color="')) continue;
    zip.file(
      name,
      text.replace(/ paint_color="([^"]*)"/g, (_m, s: string) => {
        const r = fix(s);
        return r ? ` paint_color="${r}"` : '';
      }),
    );
  }

  // 3. object/part extruder metadata
  const msFile = zip.file('Metadata/model_settings.config');
  if (msFile) {
    let ms = await msFile.async('string');
    ms = ms.replace(
      /<metadata key="extruder" value="(\d+)"/g,
      (_m, v: string) =>
        `<metadata key="extruder" value="${slotOf(parseInt(v, 10)) || WHITE_SLOT}"`,
    );
    // objects without an object-level extruder default to extruder 1 in the source
    ms = ms.replace(
      /<object id="([^"]*)">([\s\S]*?)<\/object>/g,
      (whole, _id: string, body: string) => {
        const firstPart = body.indexOf('<part ');
        const head = firstPart < 0 ? body : body.slice(0, firstPart);
        if (head.includes('key="extruder"')) return whole;
        return whole.replace(
          /<object id="[^"]*">/,
          (t) =>
            `${t}\n    <metadata key="extruder" value="${slotOf(1) || WHITE_SLOT}"/>`,
        );
      },
    );
    zip.file('Metadata/model_settings.config', ms);
  } else if (slotOf(1) !== 1) {
    // No model_settings: objects default to extruder 1, so record the remapped slot explicitly.
    const root = (await zip.file('3D/3dmodel.model')?.async('string')) ?? '';
    const build = /<build\b[\s\S]*?<\/build>/.exec(root)?.[0] ?? '';
    const ids = [
      ...new Set([...build.matchAll(/objectid="([^"]*)"/g)].map((x) => x[1])),
    ];
    const slot = slotOf(1) || WHITE_SLOT;
    const objs = ids
      .map(
        (id) =>
          `  <object id="${id}">\n    <metadata key="extruder" value="${slot}"/>\n  </object>\n`,
      )
      .join('');
    zip.file(
      'Metadata/model_settings.config',
      `<?xml version="1.0" encoding="UTF-8"?>\n<config>\n${objs}</config>\n`,
    );
  }

  // 4. slicer version in the root model
  const rootFile = zip.file('3D/3dmodel.model');
  if (rootFile) {
    const t = await rootFile.async('string');
    zip.file(
      '3D/3dmodel.model',
      t.replace(
        /(<metadata name="Application">)[^<]*(<\/metadata>)/,
        `$1${TEMPLATE_APPLICATION}$2`,
      ),
    );
  }

  return gen(zip);
};
