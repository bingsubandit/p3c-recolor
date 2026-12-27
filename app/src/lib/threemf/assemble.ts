// Several sources, each already written by the painted or textured writer in the export's slots, as one Bambu Studio
// project over one or more plates (project/research/multi-object.md, "Export"). Kept: shapes, painting, parts, names
// and per-object settings. Dropped: thumbnails, plates, presets, attachments and a file's own layer heights (with the
// prime tower on, Bambu Studio refuses unequal ones).
import JSZip from 'jszip';
import {
  configMetadata,
  nextTag,
  normPath,
  scanConfigObjects,
  type Tag,
} from './load';
import { CONTENT_TYPES, ROOT_RELS } from '../textured/export3mf';

export interface AssembleSource {
  zip: JSZip;
  /** the object's name, for files that give their objects none */
  name: string;
  /** the writer gave its objects a name of its own: the source's replaces it */
  rename: boolean;
  /** slot of an object without one of its own */
  extruder: number;
  plate: number;
  /** added to every build item, mm (Bambu Studio's world, plate origin included) */
  dx: number;
  dy: number;
}

const ROOT = '3D/3dmodel.model';
const SETTINGS = 'Metadata/model_settings.config';
const RANGES = 'Metadata/layer_config_ranges.xml';
const HEAD = '<?xml version="1.0" encoding="UTF-8"?>';
const CORE_NS = 'http://schemas.microsoft.com/3dmanufacturing/core/2015/02';
const PRODUCTION_NS =
  'http://schemas.microsoft.com/3dmanufacturing/production/2015/06';

const esc = (v: string) =>
  v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
export const tag = (
  name: string,
  attrs: Record<string, string>,
  close: boolean,
) =>
  `<${name}${Object.entries(attrs)
    .map(([k, v]) => ` ${k}="${esc(v)}"`)
    .join('')}${close ? '/' : ''}>`;
const meta = (key: string, value: string | number) =>
  `<metadata key="${key}" value="${esc(String(value))}"/>`;

/** Replace spans of `text` (ascending, not overlapping). */
export function splice(
  text: string,
  edits: { start: number; end: number; text: string }[],
): string {
  const out: string[] = [];
  let at = 0;
  for (const e of edits) {
    out.push(text.slice(at, e.start), e.text);
    at = e.end;
  }
  out.push(text.slice(at));
  return out.join('');
}

interface ObjectXml {
  id: string;
  start: number;
  end: number;
  open: Tag;
  components: Tag[];
}
interface ModelXml {
  root: Tag;
  objects: ObjectXml[];
  items: Tag[];
}

export function scanModel(text: string): ModelXml {
  let root: Tag | undefined;
  let cur: ObjectXml | undefined;
  const objects: ObjectXml[] = [];
  const items: Tag[] = [];
  let build = false;
  for (let p = 0, t; t = nextTag(text, p); p = t.end) {
    if (t.closing) {
      if (t.name === 'object' && cur) {
        cur.end = t.end;
        objects.push(cur);
        cur = undefined;
      } else if (t.name === 'build') build = false;
    } else if (t.name === 'model') root = t;
    else if (t.name === 'object') {
      cur = {
        id: t.attrs.id,
        start: t.start,
        end: t.end,
        open: t,
        components: [],
      };
      if (t.selfClose) {
        objects.push(cur);
        cur = undefined;
      }
    } else if (t.name === 'component' && cur) cur.components.push(t);
    else if (t.name === 'build') build = !t.selfClose;
    else if (t.name === 'item' && build) items.push(t);
  }
  if (!root) throw new Error('3mf model without a <model> element');
  return { root, objects, items };
}

/** Objects refer to materials and colour groups, which are not carried over: colours come from the filaments. */
const noResources = (xml: string): string =>
  xml.includes('pid="')
    ? xml.replace(/\s(?:pid|pindex|p1|p2|p3)="[^"]*"/g, '')
    : xml;

const uuid = (n: number, tail: string) =>
  `${n.toString(16).padStart(8, '0')}-${tail}`;

/** The number of plates of a source file that hold an object. */
export async function platesOf(zip: JSZip): Promise<number> {
  const ms = (await zip.file(SETTINGS)?.async('string')) ?? '';
  return (ms.match(/<plate>[\s\S]*?<\/plate>/g) ?? []).filter((p) =>
    p.includes('<model_instance'),
  ).length;
}

/** What of the files' own settings the joined project does without. */
export interface Dropped {
  /** some object or height range had another layer height, or a variable one */
  layerHeight: boolean;
  /** the rest, in the words of the export dialog */
  left: string[];
}

// Bambu Studio's and PrusaSlicer's names
const PROFILES = [
  'Metadata/layer_heights_profile.txt',
  'Metadata/Slic3r_PE_layer_heights_profile.txt',
];
const BY_HEIGHT = [
  'Metadata/custom_gcode_per_layer.xml',
  'Metadata/Prusa_Slicer_custom_gcode_per_print_z.xml',
];
const BRIM_EARS = 'Metadata/brim_ear_points.txt';
/** their custom G-code types: 0 colour change, 1 pause, 2 tool change, 3 template G-code, 4 custom G-code */
const BY_HEIGHT_TYPE = /<(?:layer|code)\b[^>]*?\stype="([0-4])"/g;

export async function droppedByJoin(
  zips: readonly JSZip[],
  layerHeight: string,
): Promise<Dropped> {
  let height = false,
    pauses = false,
    colours = false,
    gcode = false,
    ears = false;
  for (const zip of zips) {
    const text = async (f: string) =>
      (await zip.file(f)?.async('string')) ?? '';
    const heights = [
      ...configMetadata(await text(SETTINGS)).flatMap((m) =>
        m.attrs.key === 'layer_height' ? [m.attrs.value] : [],
      ),
      ...[
        ...(await text(RANGES)).matchAll(
          /<option opt_key="layer_height">([^<]*)<\/option>/g,
        ),
      ].map((m) => m[1]),
    ];
    height ||= heights.some((v) => Number(v) !== Number(layerHeight));
    for (const f of PROFILES) height ||= (await text(f)).includes('|');
    for (const f of BY_HEIGHT)
      for (const [, type] of (await text(f)).matchAll(BY_HEIGHT_TYPE))
        if (type === '1') pauses = true;
        else if (type === '0' || type === '2') colours = true;
        else gcode = true;
    ears ||= (await text(BRIM_EARS)).trim() !== '';
  }
  return {
    layerHeight: height,
    left: [
      ...(pauses ? ['No pauses'] : []),
      ...(colours ? ['No colour changes'] : []),
      ...(gcode ? ['No custom G-code'] : []),
      ...(ears ? ['No brim ears'] : []),
    ],
  };
}

export async function assembleProject(
  sources: readonly AssembleSource[],
  opts: { application: string; plates: number; layerHeight: string },
): Promise<JSZip> {
  const out = new JSZip();
  const namespaces = new Map<string, string>([
    ['xmlns', CORE_NS],
    ['xmlns:BambuStudio', 'http://schemas.bambulab.com/package/2021'],
    ['xmlns:p', PRODUCTION_NS],
  ]);
  const rootObjects: string[] = [];
  const items: string[] = [];
  const rels: string[] = [];
  const configs: string[] = [];
  const ranges: string[] = [];
  const assemble: string[] = [];
  const plates: string[][] = Array.from({ length: opts.plates }, () => []);
  let nextId = 0;
  let files = 0;
  let order = 0;
  let instances = 0;

  for (const source of sources) {
    const n = await platesOf(source.zip);
    if (n > 1) throw new Error(`${source.name}.3mf has ${n} plates`);
    // the root model and every model file its components name
    const models = new Map<string, { text: string; xml: ModelXml }>();
    const paths = [ROOT];
    for (let k = 0; k < paths.length; k++) {
      const file = source.zip.file(paths[k]);
      if (!file) throw new Error(`3mf model file ${paths[k]} is missing`);
      const text = await file.async('string');
      const xml = scanModel(text);
      models.set(paths[k], { text, xml });
      for (const o of xml.objects)
        for (const c of o.components) {
          const path = c.attrs['p:path'] && normPath(c.attrs['p:path']);
          if (path && !paths.includes(path)) paths.push(path);
        }
    }
    const ids = new Map<string, number>();
    const key = (path: string, id: string) => `${path}#${id}`;
    const newPath = new Map<string, string>();
    for (const [path, { xml }] of models) {
      for (const o of xml.objects) ids.set(key(path, o.id), ++nextId);
      for (const [k, v] of Object.entries(xml.root.attrs))
        if (k.startsWith('xmlns') && !namespaces.has(k)) namespaces.set(k, v);
      if (path !== ROOT)
        newPath.set(path, `3D/Objects/object_${++files}.model`);
    }
    const childOf = (path: string, c: Tag) => ({
      path: c.attrs['p:path'] ? normPath(c.attrs['p:path']) : path,
      id: c.attrs.objectid,
    });
    const objectXml = (path: string, o: ObjectXml): string => {
      const { text } = models.get(path)!;
      const id = ids.get(key(path, o.id))!;
      const attrs: Record<string, string> = { ...o.open.attrs, id: String(id) };
      delete attrs.pid;
      delete attrs.pindex;
      if (attrs['p:UUID'])
        attrs['p:UUID'] = uuid(id, '61cb-4c03-9d28-80fed5dfa1dc');
      const edits = [
        {
          start: o.open.start,
          end: o.open.end,
          text: tag('object', attrs, o.open.selfClose),
        },
        ...o.components.map((c, k) => {
          const child = childOf(path, c);
          const to = ids.get(key(child.path, child.id));
          if (to === undefined)
            throw new Error(`3mf component points at no object: ${child.id}`);
          const a: Record<string, string> = {
            ...c.attrs,
            objectid: String(to),
          };
          if (a['p:path']) a['p:path'] = '/' + newPath.get(child.path);
          if (a['p:UUID'])
            a['p:UUID'] = uuid(id * 65536 + k, 'b206-40ff-9872-83e8017abed1');
          return {
            start: c.start,
            end: c.end,
            text: tag('component', a, c.selfClose),
          };
        }),
      ].map((e) => ({ ...e, start: e.start - o.start, end: e.end - o.start }));
      return noResources(splice(text.slice(o.start, o.end), edits));
    };

    for (const [path, { xml }] of models) {
      if (path === ROOT) {
        rootObjects.push(...xml.objects.map((o) => objectXml(path, o)));
        continue;
      }
      const to = newPath.get(path)!;
      rels.push(
        `<Relationship Target="/${to}" Id="rel-${rels.length + 1}" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>`,
      );
      out.file(
        to,
        [
          HEAD,
          tag('model', xml.root.attrs, false),
          ' <resources>',
          ...xml.objects.map((o) => objectXml(path, o)),
          ' </resources>',
          ' <build/>',
          '</model>',
        ].join('\n'),
      );
    }

    // build items, moved to their place
    const root = models.get(ROOT)!.xml;
    const built = new Set(root.items.map((i) => i.attrs.objectid));
    const top = root.objects.filter((o) => built.has(o.id));
    const count = new Map<number, number>();
    for (const item of root.items) {
      const id = ids.get(key(ROOT, item.attrs.objectid));
      if (id === undefined)
        throw new Error(
          `3mf build item points at no object: ${item.attrs.objectid}`,
        );
      const t = (item.attrs.transform ?? '1 0 0 0 1 0 0 0 1 0 0 0')
        .trim()
        .split(/\s+/)
        .map(Number);
      t[9] += source.dx;
      t[10] += source.dy;
      const transform = t.map((v) => String(+v.toPrecision(10))).join(' ');
      const attrs: Record<string, string> = {
        ...item.attrs,
        objectid: String(id),
        transform,
      };
      delete attrs['p:path'];
      if (attrs['p:UUID'])
        attrs['p:UUID'] = uuid(instances, 'b1ec-4553-aec9-835e5b724bb4');
      items.push('  ' + tag('item', attrs, true));
      const instance = count.get(id) ?? 0;
      count.set(id, instance + 1);
      plates[source.plate].push(
        `    <model_instance>\n      ${meta('object_id', id)}\n      ${meta('instance_id', instance)}\n      ${meta('identify_id', 118 + instances)}\n    </model_instance>`,
      );
      assemble.push(
        `   <assemble_item object_id="${id}" instance_id="${instance}" transform="${transform}" offset="0 0 0" />`,
      );
      instances++;
    }

    // object and part settings
    const ms = (await source.zip.file(SETTINGS)?.async('string')) ?? '';
    const entries = new Map(scanConfigObjects(ms).map((o) => [o.id, o]));
    for (const o of top) {
      const id = ids.get(key(ROOT, o.id))!;
      const entry = entries.get(o.id);
      if (!entry) {
        configs.push(
          `  <object id="${id}">\n    ${meta('name', source.name)}\n    ${meta('extruder', source.extruder)}\n  </object>`,
        );
        continue;
      }
      // a part's id is the id of the mesh object it sets
      const children = new Map(
        o.components.map((c) => {
          const child = childOf(ROOT, c);
          return [child.id, ids.get(key(child.path, child.id))!];
        }),
      );
      let text = ms.slice(entry.start, entry.end);
      const edits = [
        {
          start: entry.start,
          end: entry.openEnd,
          text: `<object id="${id}">`,
        },
        ...entry.parts.map((part) => ({
          start: part.start,
          end: part.openEnd,
          text: tag(
            'part',
            {
              ...part.attrs,
              id: String(children.get(part.attrs.id) ?? id),
            },
            part.selfClose,
          ),
        })),
      ];
      text = splice(
        text,
        edits.map((e) => ({
          ...e,
          start: e.start - entry.start,
          end: e.end - entry.start,
        })),
      );
      const changed = configMetadata(text).flatMap((m) => {
        if (m.attrs.key === 'layer_height') return [{ ...m, text: '' }];
        if (source.rename && m.attrs.key === 'name')
          return [{ ...m, text: meta('name', source.name) }];
        return [];
      });
      text = splice(text, changed);
      if (!configMetadata(text).some((m) => m.attrs.key === 'name'))
        text = text.replace('>', `>\n    ${meta('name', source.name)}`);
      configs.push('  ' + text);
    }

    // height ranges name objects by their order
    const own = (await source.zip.file(RANGES)?.async('string')) ?? '';
    for (const m of own.matchAll(/<object id="(\d+)">([\s\S]*?)<\/object>/g)) {
      if (+m[1] < 1 || +m[1] > top.length) continue;
      const body = m[2].replace(
        /(<option opt_key="layer_height">)[^<]*(<\/option>)/g,
        `$1${opts.layerHeight}$2`,
      );
      ranges.push(` <object id="${order + +m[1]}">${body}</object>`);
    }
    order += top.length;
  }

  const model = tag(
    'model',
    {
      unit: 'millimeter',
      'xml:lang': 'en-US',
      ...Object.fromEntries(namespaces),
      ...(rels.length ? { requiredextensions: 'p' } : {}),
    },
    false,
  );
  out.file(
    ROOT,
    [
      HEAD,
      model,
      ` <metadata name="Application">${opts.application}</metadata>`,
      ' <metadata name="BambuStudio:3mfVersion">1</metadata>',
      ' <resources>',
      ...rootObjects,
      ' </resources>',
      ' <build p:UUID="2c7c17d8-22b5-4d84-8835-1976022ea369">',
      ...items,
      ' </build>',
      '</model>',
    ].join('\n'),
  );
  const plateXml = plates.map(
    (on, i) =>
      `  <plate>\n    ${meta('plater_id', i + 1)}\n    ${meta('plater_name', '')}\n    ${meta('locked', 'false')}\n    ${meta('filament_map_mode', 'Auto For Flush')}\n${on.join('\n')}\n  </plate>`,
  );
  out.file(
    SETTINGS,
    [
      HEAD,
      '<config>',
      ...configs,
      ...plateXml,
      '  <assemble>',
      ...assemble,
      '  </assemble>',
      '</config>',
      '',
    ].join('\n'),
  );
  if (ranges.length)
    out.file(
      RANGES,
      [HEAD, '<objects>', ...ranges, '</objects>', ''].join('\n'),
    );
  out.file('[Content_Types].xml', CONTENT_TYPES);
  out.file('_rels/.rels', ROOT_RELS);
  if (rels.length)
    out.file(
      '3D/_rels/3dmodel.model.rels',
      [
        HEAD,
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
        ...rels,
        '</Relationships>',
      ].join('\n'),
    );
  return out;
}
