// Generated multi-object 3MF files (boxes only, no third-party models): what a slicer's project with several objects
// looks like, for the loader, the shares of a file and the export (project/tracker.md U.19).
import JSZip from 'jszip';

export type V3 = [number, number, number];

export interface PartSpec {
  /** corner of smallest x, y, z inside the object, mm */
  at?: V3;
  size: V3;
  extruder?: number;
  /** triangle index (0..11) -> Bambu paint_color code */
  paint?: Record<number, string>;
  subtype?: 'normal_part' | 'modifier_part' | 'negative_part';
}

export interface ObjectSpec {
  name?: string;
  extruder?: number;
  parts: PartSpec[];
}

export interface ItemSpec {
  /** index into `objects` */
  object: number;
  at: V3;
  /** a quarter turn about z */
  turned?: boolean;
  printable?: boolean;
  plate?: number;
}

export interface FileSpec {
  objects: ObjectSpec[];
  items: ItemSpec[];
  colours?: string[];
  /** meshes in the root model instead of a model file per object */
  inline?: boolean;
  /** 1-based object order -> ranges */
  ranges?: Record<number, { min: number; max: number; height: number }[]>;
  extra?: Record<string, string>;
}

/** Fill, pause and ear files as Bambu Studio names them. */
export const VARIABLE_HEIGHTS: Record<string, string> = {
  'Metadata/layer_heights_profile.txt': 'object_id=1|0;0.2;5;0.12;10;0.2\n',
};
export const byHeight = (type: 0 | 1 | 2 | 3 | 4): Record<string, string> => ({
  'Metadata/custom_gcode_per_layer.xml': `<?xml version="1.0" encoding="utf-8"?>\n<custom_gcodes_per_layer>\n<plate>\n<plate_info id="1"/>\n<layer top_z="4" type="${type}" extruder="${type === 1 ? 1 : 2}" color="" extra="" gcode=""/>\n<mode value="MultiExtruder"/>\n</plate>\n</custom_gcodes_per_layer>\n`,
});
export const BRIM_EARS: Record<string, string> = {
  'Metadata/brim_ear_points.txt': 'object_id=1|0 0 0 8\n',
};

const DATE = new Date(Date.UTC(2026, 0, 1));
const HEAD = '<?xml version="1.0" encoding="UTF-8"?>';
const NS =
  'xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06" xmlns:BambuStudio="http://schemas.bambulab.com/package/2021"';

// corners 0..7 by bits x, y, z; wound outwards
const FACES = [
  [0, 2, 3],
  [0, 3, 1],
  [4, 5, 7],
  [4, 7, 6],
  [0, 1, 5],
  [0, 5, 4],
  [2, 6, 7],
  [2, 7, 3],
  [0, 4, 6],
  [0, 6, 2],
  [1, 3, 7],
  [1, 7, 5],
];

function meshXml(id: number, p: PartSpec): string {
  const [x, y, z] = p.at ?? [0, 0, 0];
  const verts = Array.from({ length: 8 }, (_, i) => {
    const vx = x + (i & 1 ? p.size[0] : 0),
      vy = y + (i & 2 ? p.size[1] : 0),
      vz = z + (i & 4 ? p.size[2] : 0);
    return `<vertex x="${vx}" y="${vy}" z="${vz}"/>`;
  });
  const tris = FACES.map(([a, b, c], t) => {
    const paint = p.paint?.[t];
    return `<triangle v1="${a}" v2="${b}" v3="${c}"${paint ? ` paint_color="${paint}"` : ''}/>`;
  });
  return `  <object id="${id}" type="model">\n   <mesh>\n    <vertices>\n${verts.join('\n')}\n    </vertices>\n    <triangles>\n${tris.join('\n')}\n    </triangles>\n   </mesh>\n  </object>`;
}

const model = (resources: string[], build: string[]) =>
  [
    HEAD,
    `<model unit="millimeter" xml:lang="en-US" ${NS} requiredextensions="p">`,
    ' <metadata name="Application">BambuStudio-02.00.00.00</metadata>',
    ' <resources>',
    ...resources,
    ' </resources>',
    build.length ? ` <build>\n${build.join('\n')}\n </build>` : ' <build/>',
    '</model>',
  ].join('\n');

const meta = (key: string, value: string | number) =>
  `<metadata key="${key}" value="${value}"/>`;

export async function multi3mf(spec: FileSpec): Promise<Uint8Array> {
  const zip = new JSZip();
  const file = (name: string, text: string) =>
    zip.file(name, text, { date: DATE, createFolders: false });
  let nextId = 0;
  const root: string[] = [];
  const configs: string[] = [];
  const rels: string[] = [];
  const ids = spec.objects.map((o, k) => {
    const meshes = o.parts.map(() => ++nextId);
    const id = ++nextId;
    const path = `3D/Objects/object_${k + 1}.model`;
    const xml = o.parts.map((p, i) => meshXml(meshes[i], p));
    if (spec.inline) root.push(...xml);
    else {
      file(path, model(xml, []));
      rels.push(
        `<Relationship Target="/${path}" Id="rel-${k + 1}" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>`,
      );
    }
    root.push(
      `  <object id="${id}" type="model">\n   <components>\n${meshes
        .map(
          (m) =>
            `    <component ${spec.inline ? '' : `p:path="/${path}" `}objectid="${m}" transform="1 0 0 0 1 0 0 0 1 0 0 0"/>`,
        )
        .join('\n')}\n   </components>\n  </object>`,
    );
    configs.push(
      [
        `  <object id="${id}">`,
        ...(o.name ? [`    ${meta('name', o.name)}`] : []),
        `    ${meta('extruder', o.extruder ?? 1)}`,
        ...o.parts.map((p, i) =>
          [
            `    <part id="${meshes[i]}" subtype="${p.subtype ?? 'normal_part'}">`,
            ...(p.extruder ? [`      ${meta('extruder', p.extruder)}`] : []),
            '    </part>',
          ].join('\n'),
        ),
        '  </object>',
      ].join('\n'),
    );
    return id;
  });
  const items = spec.items.map((it) => {
    const [x, y, z] = it.at;
    const r = it.turned ? '0 1 0 -1 0 0 0 0 1' : '1 0 0 0 1 0 0 0 1';
    return `  <item objectid="${ids[it.object]}" transform="${r} ${x} ${y} ${z}" printable="${it.printable === false ? 0 : 1}"/>`;
  });
  file('3D/3dmodel.model', model(root, items));
  const seen = new Map<number, number>();
  const instances = spec.items.map((it) => {
    const id = ids[it.object];
    const n = seen.get(id) ?? 0;
    seen.set(id, n + 1);
    return {
      plate: it.plate ?? 0,
      xml: `    <model_instance>\n      ${meta('object_id', id)}\n      ${meta('instance_id', n)}\n    </model_instance>`,
    };
  });
  const plates = 1 + Math.max(0, ...instances.map((i) => i.plate));
  file(
    'Metadata/model_settings.config',
    [
      HEAD,
      '<config>',
      ...configs,
      ...Array.from({ length: plates }, (_, p) =>
        [
          '  <plate>',
          `    ${meta('plater_id', p + 1)}`,
          ...instances.filter((i) => i.plate === p).map((i) => i.xml),
          '  </plate>',
        ].join('\n'),
      ),
      '</config>',
      '',
    ].join('\n'),
  );
  file(
    'Metadata/project_settings.config',
    JSON.stringify({
      filament_colour: spec.colours ?? [
        '#0086D6',
        '#EC008C',
        '#F4EE2A',
        '#000000',
        '#FFFFFF',
      ],
    }),
  );
  if (spec.ranges)
    file(
      'Metadata/layer_config_ranges.xml',
      [
        HEAD,
        '<objects>',
        ...Object.entries(spec.ranges).map(
          ([id, list]) =>
            ` <object id="${id}">${list
              .map(
                (r) =>
                  `<range min_z="${r.min}" max_z="${r.max}"><option opt_key="extruder">0</option><option opt_key="layer_height">${r.height}</option></range>`,
              )
              .join('')}</object>`,
        ),
        '</objects>',
        '',
      ].join('\n'),
    );
  for (const [name, text] of Object.entries(spec.extra ?? {})) file(name, text);
  if (rels.length)
    file(
      '3D/_rels/3dmodel.model.rels',
      `${HEAD}\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n${rels.join('\n')}\n</Relationships>`,
    );
  file(
    '[Content_Types].xml',
    `${HEAD}\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>`,
  );
  file(
    '_rels/.rels',
    `${HEAD}\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>`,
  );
  return zip.generateAsync({ type: 'uint8array' });
}

/** The file with only these build items (an object without one is left out). */
export function onlyItems(spec: FileSpec, items: number[]): FileSpec {
  const kept = items.map((i) => spec.items[i]);
  const objects = [...new Set(kept.map((i) => i.object))];
  return {
    ...spec,
    objects: objects.map((o) => spec.objects[o]),
    items: kept.map((i) => ({ ...i, object: objects.indexOf(i.object) })),
    ranges: undefined,
    extra: undefined,
  };
}

const cube = (size: number, extruder: number, x = 0): PartSpec => ({
  at: [x, 0, 0],
  size: [size, size, size],
  extruder,
  paint: { 2: '8', 3: '8', 10: '0C' },
});

/** The fixtures of U.19, by name. */
export const MULTI: Record<string, FileSpec> = {
  painted: {
    objects: [
      { name: 'Body', parts: [cube(20, 1)] },
      { name: 'Lid', parts: [cube(12, 5)] },
    ],
    items: [
      { object: 0, at: [60, 60, 0] },
      { object: 1, at: [130, 80, 0] },
    ],
  },
  modifier: {
    objects: [
      {
        name: 'Vase',
        parts: [
          cube(20, 1),
          { size: [10, 10, 30], subtype: 'modifier_part', extruder: 2 },
          { at: [20, 0, 0], size: [8, 8, 8], extruder: 4 },
        ],
      },
      { name: 'Base', parts: [cube(15, 3)] },
    ],
    items: [
      { object: 0, at: [60, 60, 0] },
      { object: 1, at: [130, 80, 0], printable: false },
    ],
  },
  copies: {
    objects: [
      { name: 'Peg', parts: [{ size: [30, 10, 8], paint: { 2: '8' } }] },
    ],
    items: [
      { object: 0, at: [60, 60, 0] },
      { object: 0, at: [130, 80, 0], turned: true },
    ],
  },
  plates: {
    objects: [
      { name: 'One', parts: [cube(20, 1)] },
      { name: 'Two', parts: [cube(18, 2)] },
      { name: 'Three', parts: [cube(16, 3)] },
    ],
    items: [
      { object: 0, at: [118, 118, 0], plate: 0 },
      { object: 1, at: [425.2, 118, 0], plate: 1 },
      { object: 2, at: [118, -189.2, 0], plate: 2 },
    ],
  },
  inlay: {
    objects: [
      { name: 'Body', parts: [{ size: [30, 30, 6], extruder: 1 }] },
      { name: 'Inlay', parts: [{ size: [10, 10, 2], extruder: 2 }] },
    ],
    items: [
      { object: 0, at: [100, 100, 0] },
      { object: 1, at: [110, 110, 5] },
    ],
  },
  stacked: {
    objects: [
      { parts: [{ size: [30, 30, 10], extruder: 1 }] },
      { parts: [{ size: [20, 20, 10], extruder: 2, paint: { 2: '0C' } }] },
    ],
    items: [
      { object: 0, at: [100, 100, 0] },
      { object: 1, at: [105, 105, 10] },
    ],
  },
  ranges: {
    objects: [
      { name: 'Low', parts: [cube(20, 1)] },
      { name: 'High', parts: [cube(20, 2)] },
    ],
    items: [
      { object: 0, at: [60, 60, 0] },
      { object: 1, at: [130, 80, 0] },
    ],
    ranges: {
      1: [{ min: 0, max: 5, height: 0.12 }],
      2: [{ min: 5, max: 10, height: 0.16 }],
    },
  },
  seeThrough: {
    objects: [
      {
        name: 'Window',
        parts: [
          { size: [20, 20, 4], extruder: 1 },
          { at: [20, 0, 0], size: [20, 20, 2], extruder: 3 },
        ],
      },
      { name: 'Pane', parts: [{ size: [15, 15, 8], extruder: 3 }] },
    ],
    items: [
      { object: 0, at: [60, 60, 0] },
      { object: 1, at: [130, 80, 0] },
    ],
  },
};
