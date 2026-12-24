// Tiny deterministic fixtures for unit, component and e2e tests.
// `npm run fixtures` writes them to tests/fixtures/files/; a unit test checks the checked-in
// files still match this generator.
import JSZip from 'jszip';
import { encodePaint, type PaintNode } from '../../src/lib/threemf/paint';
import {
  LAYOUT_COLORS,
  layoutColor,
  makeCubeGltf,
  makeCubeFbx,
  makeCubeObj,
  makePng,
} from '../../src/lib/textured/testAssets';

export interface Fixture {
  name: string;
  data: Uint8Array;
}

/** Filament colors of the painted cube (extruders 1..3). */
export const CUBE_COLORS = ['#E02020', '#20B040', '#2040E0'];

const NS =
  'xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:BambuStudio="http://schemas.bambulab.com/package/2021"';
const FIXED_DATE = new Date(Date.UTC(2024, 0, 1));

/** Unit cube [0,20]^3 in 12 triangles; z = 0 and z = 20 are the 4 bottom/top triangles. */
function cubeMesh(): { verts: number[]; tris: number[][] } {
  const s = 20;
  const verts = [
    [0, 0, 0],
    [s, 0, 0],
    [s, s, 0],
    [0, s, 0],
    [0, 0, s],
    [s, 0, s],
    [s, s, s],
    [0, s, s],
  ].flat();
  const tris = [
    [0, 2, 1],
    [0, 3, 2], // bottom
    [4, 5, 6],
    [4, 6, 7], // top
    [0, 1, 5],
    [0, 5, 4], // front
    [1, 2, 6],
    [1, 6, 5], // right
    [2, 3, 7],
    [2, 7, 6], // back
    [3, 0, 4],
    [3, 4, 7], // left
  ];
  return { verts, tris };
}

const leaf = (state: number): PaintNode => ({ state });

/** Painted cube with 3 paint colors (+ an unpainted-by-default part, + a split triangle). */
export async function paintedCube3mf(opts: {
  paint?: boolean;
} = {}): Promise<Fixture> {
  const paint = opts.paint ?? true;
  const { verts, tris } = cubeMesh();
  // states per triangle: bottom/top -> 1 (red) / 2 (green), sides alternate 2 / 3
  const states = [1, 1, 2, 2, 3, 3, 3, 3, 2, 3, 1, 3];
  const triXml = tris.map((t, i) => {
    let p = '';
    if (paint) {
      if (i === 8)
        // one split triangle: 1 side split, children painted blue and green
        p = ` paint_color="${encodePaint({ sides: 1, special: 0, children: [leaf(3), leaf(2)] })}"`;
      else p = ` paint_color="${encodePaint(leaf(states[i]))}"`;
    }
    return `    <triangle v1="${t[0]}" v2="${t[1]}" v3="${t[2]}"${p}/>`;
  });
  const vertXml: string[] = [];
  for (let i = 0; i < verts.length; i += 3)
    vertXml.push(
      `    <vertex x="${verts[i]}" y="${verts[i + 1]}" z="${verts[i + 2]}"/>`,
    );
  const model = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" ${NS}>
 <metadata name="Application">BambuStudio-02.00.00.00</metadata>
 <resources>
  <object id="1" type="model">
   <mesh>
    <vertices>
${vertXml.join('\n')}
    </vertices>
    <triangles>
${triXml.join('\n')}
    </triangles>
   </mesh>
  </object>
 </resources>
 <build>
  <item objectid="1" transform="1 0 0 0 1 0 0 0 1 100 100 0" printable="1"/>
 </build>
</model>
`;
  const zip = new JSZip();
  const add = (n: string, t: string) =>
    zip.file(n, t, { date: FIXED_DATE, compression: 'DEFLATE' });
  add(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
 <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
 <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>
</Types>`,
  );
  add(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
 <Relationship Target="/3D/3dmodel.model" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>
</Relationships>`,
  );
  add('3D/3dmodel.model', model);
  if (paint)
    add(
      'Metadata/project_settings.config',
      JSON.stringify({ filament_colour: CUBE_COLORS }),
    );
  add(
    'Metadata/model_settings.config',
    `<?xml version="1.0" encoding="UTF-8"?>
<config>
  <object id="1">
    <metadata key="name" value="cube"/>
    <metadata key="extruder" value="1"/>
  </object>
</config>`,
  );
  return {
    name: paint ? 'painted_cube.3mf' : 'unpainted_cube.3mf',
    data: await zip.generateAsync({
      type: 'uint8array',
      compression: 'DEFLATE',
    }),
  };
}

/**
 * Bambu-style multi-part object (not a checked-in fixture): three 20 mm cubes as parts 1 (normal, extruder 2),
 * 2 (negative_part, extruder 3) and 3 (modifier_part, extruder 3), placed side by side in object 4. Each part id
 * equals its component's object id, as Bambu Studio requires (bbs_3mf.cpp 5695-5700).
 */
export async function negativePartsBambu3mf(): Promise<Uint8Array> {
  const { verts, tris } = cubeMesh();
  const vertXml: string[] = [];
  for (let i = 0; i < verts.length; i += 3)
    vertXml.push(
      `    <vertex x="${verts[i]}" y="${verts[i + 1]}" z="${verts[i + 2]}"/>`,
    );
  const triXml = tris.map(
    (t) => `    <triangle v1="${t[0]}" v2="${t[1]}" v3="${t[2]}"/>`,
  );
  const obj = (id: number) => `  <object id="${id}" type="model">
   <mesh>
    <vertices>
${vertXml.join('\n')}
    </vertices>
    <triangles>
${triXml.join('\n')}
    </triangles>
   </mesh>
  </object>`;
  const comp = (id: number, x: number) =>
    `    <component objectid="${id}" transform="1 0 0 0 1 0 0 0 1 ${x} 0 0"/>`;
  const model = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" ${NS}>
 <metadata name="Application">BambuStudio-02.09.02.62</metadata>
 <resources>
${obj(1)}
${obj(2)}
${obj(3)}
  <object id="4" type="model">
   <components>
${comp(1, 0)}
${comp(2, 30)}
${comp(3, 60)}
   </components>
  </object>
 </resources>
 <build>
  <item objectid="4" transform="1 0 0 0 1 0 0 0 1 60 100 0" printable="1"/>
 </build>
</model>
`;
  const zip = new JSZip();
  const add = (n: string, t: string) =>
    zip.file(n, t, { date: FIXED_DATE, compression: 'DEFLATE' });
  add(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
 <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
 <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>
</Types>`,
  );
  add(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
 <Relationship Target="/3D/3dmodel.model" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>
</Relationships>`,
  );
  add('3D/3dmodel.model', model);
  add(
    'Metadata/project_settings.config',
    JSON.stringify({ filament_colour: CUBE_COLORS }),
  );
  add(
    'Metadata/model_settings.config',
    `<?xml version="1.0" encoding="UTF-8"?>
<config>
  <object id="4">
    <metadata key="name" value="with_negative"/>
    <metadata key="extruder" value="1"/>
    <part id="1" subtype="normal_part">
      <metadata key="name" value="body"/>
      <metadata key="extruder" value="2"/>
    </part>
    <part id="2" subtype="negative_part">
      <metadata key="name" value="hole"/>
      <metadata key="extruder" value="3"/>
    </part>
    <part id="3" subtype="modifier_part">
      <metadata key="name" value="mod"/>
      <metadata key="extruder" value="3"/>
    </part>
  </object>
</config>`,
  );
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

export function texturePng(): Uint8Array {
  return makePng(32, 32, (x, y) => layoutColor(x, y, 32));
}

/** Vertex-colored ASCII PLY cube (8 vertices, 12 triangles), 3 vertex colors. */
export function plyCube(): Fixture {
  const { verts, tris } = cubeMesh();
  const cols = [
    LAYOUT_COLORS[0],
    LAYOUT_COLORS[0],
    LAYOUT_COLORS[1],
    LAYOUT_COLORS[1],
    LAYOUT_COLORS[2],
    LAYOUT_COLORS[2],
    LAYOUT_COLORS[1],
    LAYOUT_COLORS[0],
  ];
  const L = [
    'ply',
    'format ascii 1.0',
    'element vertex 8',
    'property float x',
    'property float y',
    'property float z',
    'property uchar red',
    'property uchar green',
    'property uchar blue',
    'element face 12',
    'property list uchar int vertex_indices',
    'end_header',
  ];
  for (let i = 0; i < 8; i++)
    L.push(
      `${verts[i * 3]} ${verts[i * 3 + 1]} ${verts[i * 3 + 2]} ${cols[i].join(' ')}`,
    );
  for (const t of tris) L.push(`3 ${t.join(' ')}`);
  return {
    name: 'cube_vertex_colors.ply',
    data: new TextEncoder().encode(L.join('\n') + '\n'),
  };
}

/** All checked-in fixtures, keyed by file name. */
export async function buildFixtures(): Promise<Fixture[]> {
  const png = texturePng();
  const glb = makeCubeGltf(png, 'glb').files[0];
  const gltf = makeCubeGltf(png, 'gltf').files;
  const obj = makeCubeObj(png);
  return [
    await paintedCube3mf(),
    await paintedCube3mf({ paint: false }),
    { name: 'textured_cube.glb', data: glb.data },
    ...gltf.map((f) => ({
      name: 'textured_cube_gltf/' + f.name,
      data: f.data,
    })),
    ...obj.map((f) => ({ name: 'textured_cube_obj/' + f.name, data: f.data })),
    ...makeCubeFbx(png, { texture: 'embedded' }).map((f) => ({
      name: 'textured_cube_fbx/' + f.name,
      data: f.data,
    })),
    plyCube(),
  ];
}
