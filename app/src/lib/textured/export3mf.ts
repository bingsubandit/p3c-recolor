import JSZip from 'jszip';
import { remapPaintString } from '../threemf/paint';
import type { TexturedRaw } from './types';

const NS =
  'xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:BambuStudio="http://schemas.bambulab.com/package/2021" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06" requiredextensions="p"';

export const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
 <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
 <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>
 <Default Extension="png" ContentType="image/png"/>
 <Default Extension="gcode" ContentType="text/x.gcode"/>
</Types>`;

export const ROOT_RELS = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
 <Relationship Target="/3D/3dmodel.model" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>
</Relationships>`;

const MODEL_RELS = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
 <Relationship Target="/3D/Objects/object_1.model" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>
</Relationships>`;

const f32 = (x: number) => String(+x.toPrecision(8));
const esc = (t: string) =>
  t.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const hex8 = (n: number) => n.toString(16).padStart(8, '0');

/**
 * Write triangles first..first+count of raw as an indexed mesh, merging vertices that print to the same
 * coordinates. Writing each triangle with its own three vertices (a "triangle soup") leaves every edge open,
 * and Bambu Studio then reports the object as broken and repairs it.
 */
/** Append items without spreading them into call arguments (a spread of over about 100k items overflows the stack). */
function pushAll<T>(dst: T[], src: readonly T[]): void {
  for (let i = 0; i < src.length; i++) dst.push(src[i]);
}

export function weldedMeshXml(
  verts: ArrayLike<number>,
  tris: ArrayLike<number>,
  first: number,
  count: number,
  triAttr: (t: number) => string = () => '',
): string[] {
  const index = new Map<string, number>();
  const vOut: string[] = [];
  const tOut: string[] = [];
  const id = (v: number) => {
    const key = `x="${f32(verts[v * 3])}" y="${f32(verts[v * 3 + 1])}" z="${f32(verts[v * 3 + 2])}"`;
    let i = index.get(key);
    if (i === undefined) {
      i = vOut.length;
      index.set(key, i);
      vOut.push(`     <vertex ${key}/>`);
    }
    return i;
  };
  for (let t = first; t < first + count; t++) {
    const a = id(tris[t * 3]),
      b = id(tris[t * 3 + 1]),
      c = id(tris[t * 3 + 2]);
    if (a === b || b === c || a === c) continue;
    tOut.push(`     <triangle v1="${a}" v2="${b}" v3="${c}"${triAttr(t)}/>`);
  }
  return [
    '    <vertices>',
    ...vOut,
    '    </vertices>\n    <triangles>',
    ...tOut,
    '    </triangles>',
  ];
}

/**
 * Multi-part variant: one object made of N components (3D/Objects/object_1.model holds one mesh object
 * per part, the root object references them), with an extruder and the shared settings on the object and
 * on every part in model_settings.config. Same layout Bambu Studio writes for an object with several parts.
 */
function buildPartsPackage(
  raw: TexturedRaw & { parts: NonNullable<TexturedRaw['parts']> },
  slotOf: (s: number) => number,
  application: string,
): JSZip {
  const zip = new JSZip();
  const parts = raw.parts;
  const n = parts.length;
  const obj: string[] = [
    `<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" ${NS}>\n <metadata name="BambuStudio:3mfVersion">1</metadata>\n <resources>`,
  ];
  parts.forEach((p, k) => {
    // no spread: a mesh part has millions of lines, far over the argument limit
    obj.push(
      `  <object id="${k + 1}" p:UUID="${hex8(k + 1)}-81cb-4c03-9d28-80fed5dfa1dc" type="model">\n   <mesh>`,
    );
    pushAll(obj, weldedMeshXml(raw.verts, raw.tris, p.first, p.count));
    obj.push('   </mesh>\n  </object>');
  });
  obj.push(' </resources>\n <build/>\n</model>');
  zip.file('3D/Objects/object_1.model', obj.join('\n'));

  const root = n + 1;
  const comps = parts
    .map(
      (_p, k) =>
        `    <component p:path="/3D/Objects/object_1.model" objectid="${k + 1}" p:UUID="${hex8(k + 1)}0000-b206-40ff-9872-83e8017abed1" transform="1 0 0 0 1 0 0 0 1 0 0 0"/>`,
    )
    .join('\n');
  zip.file(
    '3D/3dmodel.model',
    `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" ${NS}>
 <metadata name="Application">${application}</metadata>
 <metadata name="BambuStudio:3mfVersion">1</metadata>
 <resources>
  <object id="${root}" p:UUID="${hex8(root)}-61cb-4c03-9d28-80fed5dfa1dc" type="model">
   <components>
${comps}
   </components>
  </object>
 </resources>
 <build p:UUID="2c7c17d8-22b5-4d84-8835-1976022ea369">
  <item objectid="${root}" p:UUID="${hex8(root + 1)}-b1ec-4553-aec9-835e5b724bb4" transform="1 0 0 0 1 0 0 0 1 0 0 0" printable="1"/>
 </build>
</model>`,
  );

  const metaXml = (m: Record<string, string> | undefined) =>
    Object.entries(m ?? {})
      .map(([k, v]) => `<metadata key="${esc(k)}" value="${esc(v)}"/>`)
      .join('\n    ');
  const set = metaXml(raw.settings);
  const nt = parts.reduce((a, p) => a + p.count, 0);
  const partXml = parts
    .map(
      (p, k) => `    <part id="${k + 1}" subtype="normal_part">
      <metadata key="name" value="${esc(p.name)}"/>
      <metadata key="matrix" value="1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 1"/>
      <metadata key="source_file" value="textured_model"/>
      <metadata key="source_object_id" value="0"/>
      <metadata key="source_volume_id" value="${k}"/>
      <metadata key="source_offset_x" value="0"/>
      <metadata key="source_offset_y" value="0"/>
      <metadata key="source_offset_z" value="0"/>
      <metadata key="extruder" value="${slotOf(p.state)}"/>
      ${p.settings ? metaXml(p.settings) : set}
      <mesh_stat face_count="${p.count}" edges_fixed="0" degenerate_facets="0" facets_removed="0" facets_reversed="0" backwards_edges="0"/>
    </part>`,
    )
    .join('\n');
  zip.file(
    'Metadata/model_settings.config',
    `<?xml version="1.0" encoding="UTF-8"?>
<config>
  <object id="${root}">
    <metadata key="name" value="calibration_plate"/>
    <metadata key="extruder" value="${slotOf(raw.dominantState)}"/>
    ${set}
    <metadata face_count="${nt}"/>
${partXml}
  </object>
  <plate>
    <metadata key="plater_id" value="1"/>
    <metadata key="plater_name" value=""/>
    <metadata key="locked" value="false"/>
    <metadata key="filament_map_mode" value="Auto For Flush"/>
    <model_instance>
      <metadata key="object_id" value="${root}"/>
      <metadata key="instance_id" value="0"/>
      <metadata key="identify_id" value="118"/>
    </model_instance>
  </plate>
  <assemble>
   <assemble_item object_id="${root}" instance_id="0" transform="1 0 0 0 1 0 0 0 1 0 0 0" offset="0 0 0" />
  </assemble>
</config>
`,
  );
  zip.file('[Content_Types].xml', CONTENT_TYPES);
  zip.file('_rels/.rels', ROOT_RELS);
  zip.file('3D/_rels/3dmodel.model.rels', MODEL_RELS);
  return zip;
}

/**
 * Build a Bambu-compatible 3mf package from scratch, mirroring the structure Bambu Studio writes:
 * root object (id 2) with one component -> 3D/Objects/object_1.model (object id 1, the mesh).
 * slotOf maps paint states (palette index + 1) to final filament slots; application is the slicer version string.
 */
export function buildTexturedPackage(
  raw: TexturedRaw,
  slotOf: (s: number) => number,
  application: string,
): JSZip {
  if (raw.parts)
    return buildPartsPackage({ ...raw, parts: raw.parts }, slotOf, application);
  const zip = new JSZip();
  const nt = raw.tris.length / 3;

  const cache = new Map<string, string>();
  const fix = (s: string) => {
    let r = cache.get(s);
    if (r === undefined) {
      r = remapPaintString(s, slotOf);
      cache.set(s, r);
    }
    return r;
  };

  const obj: string[] = [
    `<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" ${NS}>\n <metadata name="BambuStudio:3mfVersion">1</metadata>\n <resources>\n  <object id="1" p:UUID="00000001-81cb-4c03-9d28-80fed5dfa1dc" type="model">\n   <mesh>`,
  ];
  pushAll(
    obj,
    weldedMeshXml(raw.verts, raw.tris, 0, nt, (t) => {
      const p = fix(raw.paint[t]);
      return p ? ` paint_color="${p}"` : '';
    }),
  );
  obj.push('   </mesh>\n  </object>\n </resources>\n <build/>\n</model>');
  zip.file('3D/Objects/object_1.model', obj.join('\n'));

  zip.file(
    '3D/3dmodel.model',
    `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" ${NS}>
 <metadata name="Application">${application}</metadata>
 <metadata name="BambuStudio:3mfVersion">1</metadata>
 <resources>
  <object id="2" p:UUID="00000002-61cb-4c03-9d28-80fed5dfa1dc" type="model">
   <components>
    <component p:path="/3D/Objects/object_1.model" objectid="1" p:UUID="00010000-b206-40ff-9872-83e8017abed1" transform="1 0 0 0 1 0 0 0 1 0 0 0"/>
   </components>
  </object>
 </resources>
 <build p:UUID="2c7c17d8-22b5-4d84-8835-1976022ea369">
  <item objectid="2" p:UUID="00000003-b1ec-4553-aec9-835e5b724bb4" transform="1 0 0 0 1 0 0 0 1 0 0 0" printable="1"/>
 </build>
</model>`,
  );

  const metaXml = (m: Record<string, string> | undefined) =>
    Object.entries(m ?? {})
      .map(([k, v]) => `<metadata key="${esc(k)}" value="${esc(v)}"/>`)
      .join('\n    ');
  const ext = slotOf(raw.dominantState);
  zip.file(
    'Metadata/model_settings.config',
    `<?xml version="1.0" encoding="UTF-8"?>
<config>
  <object id="2">
    <metadata key="name" value="textured_model"/>
    <metadata key="extruder" value="${ext}"/>
    ${metaXml(raw.settings)}
    <metadata face_count="${nt}"/>
    <part id="1" subtype="normal_part">
      <metadata key="name" value="textured_model"/>
      <metadata key="matrix" value="1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 1"/>
      <metadata key="source_file" value="textured_model"/>
      <metadata key="source_object_id" value="0"/>
      <metadata key="source_volume_id" value="0"/>
      <metadata key="source_offset_x" value="0"/>
      <metadata key="source_offset_y" value="0"/>
      <metadata key="source_offset_z" value="0"/>
      <metadata key="extruder" value="${ext}"/>
      ${metaXml(raw.settings)}
      <mesh_stat face_count="${nt}" edges_fixed="0" degenerate_facets="0" facets_removed="0" facets_reversed="0" backwards_edges="0"/>
    </part>
  </object>
  <plate>
    <metadata key="plater_id" value="1"/>
    <metadata key="plater_name" value=""/>
    <metadata key="locked" value="false"/>
    <metadata key="filament_map_mode" value="Auto For Flush"/>
    <model_instance>
      <metadata key="object_id" value="2"/>
      <metadata key="instance_id" value="0"/>
      <metadata key="identify_id" value="118"/>
    </model_instance>
  </plate>
  <assemble>
   <assemble_item object_id="2" instance_id="0" transform="1 0 0 0 1 0 0 0 1 0 0 0" offset="0 0 0" />
  </assemble>
</config>
`,
  );
  zip.file('[Content_Types].xml', CONTENT_TYPES);
  zip.file('_rels/.rels', ROOT_RELS);
  zip.file('3D/_rels/3dmodel.model.rels', MODEL_RELS);
  return zip;
}
