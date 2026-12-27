// One small package per share of a file (lib/scene/share.ts): its build items, the objects they reach, their
// settings and height ranges. The writer and the assembler then treat it like any other source.
import { scanModel, splice, tag } from './assemble';
import type { ZipEntry } from './exportCore';
import { normPath, scanConfigObjects } from './load';

export interface Share {
  /** indices in the file's build */
  items: readonly number[];
  /** how far each of them goes down, mm */
  drop: number;
}

const ROOT = '3D/3dmodel.model';
const SETTINGS = 'Metadata/model_settings.config';
const RANGES = 'Metadata/layer_config_ranges.xml';
const HEAD = '<?xml version="1.0" encoding="UTF-8"?>';

type Edit = { start: number; end: number; text: string };

/** The packages of the shares, in order; every file of the source is read once. */
export async function carve(
  files: readonly ZipEntry[],
  shares: readonly Share[],
): Promise<ZipEntry[][]> {
  const byName = new Map(files.map((f) => [f.name, f]));
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  const textOf = (name: string): string | undefined => {
    const data = byName.get(name)?.data;
    return data && decoder.decode(data);
  };

  const models = new Map<
    string,
    { text: string; xml: ReturnType<typeof scanModel> }
  >();
  const paths = [ROOT];
  for (let k = 0; k < paths.length; k++) {
    const text = textOf(paths[k]);
    if (text === undefined)
      throw new Error(`3mf model file ${paths[k]} is missing`);
    const xml = scanModel(text);
    models.set(paths[k], { text, xml });
    for (const o of xml.objects)
      for (const c of o.components) {
        const path = c.attrs['p:path'] && normPath(c.attrs['p:path']);
        if (path && !paths.includes(path)) paths.push(path);
      }
  }
  const objectsOf = new Map(
    [...models].map(([path, m]) => [
      path,
      new Map(m.xml.objects.map((o) => [o.id, o])),
    ]),
  );
  const root = models.get(ROOT)!;
  const settings = textOf(SETTINGS);
  const entries = settings === undefined ? [] : scanConfigObjects(settings);
  const ranges = [
    ...(textOf(RANGES) ?? '').matchAll(
      /<object id="(\d+)">([\s\S]*?)<\/object>/g,
    ),
  ];
  // height ranges name objects by their first appearance in the build
  const builtInOrder = [
    ...new Set(root.xml.items.map((i) => i.attrs.objectid)),
  ];

  return shares.map(({ items, drop }) => {
    const chosen = new Set(items);
    const reached = new Map<string, Set<string>>([[ROOT, new Set()]]);
    const reach = (path: string, id: string) => {
      let ids = reached.get(path);
      if (!ids) reached.set(path, (ids = new Set()));
      if (ids.has(id)) return;
      const object = objectsOf.get(path)!.get(id);
      if (!object) throw new Error('3mf references missing object ' + id);
      ids.add(id);
      for (const c of object.components)
        reach(
          c.attrs['p:path'] ? normPath(c.attrs['p:path']) : path,
          c.attrs.objectid,
        );
    };
    const built = new Set<string>();
    const itemEdits: Edit[] = [];
    root.xml.items.forEach((item, index) => {
      if (!chosen.has(index)) {
        const end = item.selfClose
          ? item.end
          : root.text.indexOf('</item>', item.end) + '</item>'.length;
        itemEdits.push({ start: item.start, end, text: '' });
        return;
      }
      built.add(item.attrs.objectid);
      reach(ROOT, item.attrs.objectid);
      if (!drop) return;
      const t = (item.attrs.transform ?? '1 0 0 0 1 0 0 0 1 0 0 0')
        .trim()
        .split(/\s+/)
        .map(Number);
      t[11] -= drop;
      itemEdits.push({
        start: item.start,
        end: item.end,
        text: tag(
          'item',
          {
            ...item.attrs,
            transform: t.map((v) => String(+v.toPrecision(10))).join(' '),
          },
          item.selfClose,
        ),
      });
    });

    const out: ZipEntry[] = [];
    const add = (name: string, text: string) =>
      out.push({
        name,
        dir: false,
        date: byName.get(name)!.date,
        data: encoder.encode(text),
      });
    for (const [path, ids] of reached) {
      const { text, xml } = models.get(path)!;
      const edits = xml.objects
        .filter((o) => !ids.has(o.id))
        .map((o) => ({ start: o.start, end: o.end, text: '' }));
      if (path === ROOT) edits.push(...itemEdits);
      add(
        path,
        splice(
          text,
          edits.sort((a, b) => a.start - b.start),
        ),
      );
    }
    if (settings !== undefined)
      add(
        SETTINGS,
        [
          HEAD,
          '<config>',
          ...entries
            .filter((o) => built.has(o.id))
            .map((o) => '  ' + settings.slice(o.start, o.end)),
          '</config>',
          '',
        ].join('\n'),
      );
    // numbered as the assembler reads them: the built objects in the order of the resources
    const top = root.xml.objects.filter((o) => built.has(o.id));
    const own = top.flatMap((o, k) =>
      ranges
        .filter((r) => builtInOrder[+r[1] - 1] === o.id)
        .map((r) => ` <object id="${k + 1}">${r[2]}</object>`),
    );
    if (own.length)
      add(RANGES, [HEAD, '<objects>', ...own, '</objects>', ''].join('\n'));
    return out;
  });
}
