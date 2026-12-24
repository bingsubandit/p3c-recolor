import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import type { ColorAssignment } from '../types';
import { exportP3C } from './export';
import { load, parseModelXml, prusaColours } from './load';
import {
  decodePaint,
  encodePaint,
  expandPaint,
  remapPaintString,
  type PaintNode,
  type Vec3,
} from './paint';

// Hand-made fixtures. A string is the nibble stream reversed (the first nibble is the LAST char).
// PrusaSlicer TriangleSelector.cpp (version_2.9.7) decode_leaf_state: xx = 0b11 leaf (nibble 0xC) then nibble z:
// z != 14 -> state z + 3; z == 14 -> two more nibbles lo, hi, state = (lo | hi << 4) + 17.
const PRUSA: [number, string][] = [
  [0, '0'],
  [1, '4'],
  [2, '8'],
  [3, '0C'],
  [4, '1C'],
  [16, 'DC'], // z = 13, the last state written as one nibble
  [17, '00EC'], // escape, v = 0
  [18, '01EC'], // v = 1: lo 1, hi 0 (a lone z = 15 would also read as 18)
  [40, '17EC'], // v = 23 = 0x17: lo 7, hi 1
  [100, '53EC'], // v = 83 = 0x53: lo 3, hi 5
  [272, 'FFEC'], // v = 255, the largest PrusaSlicer writes
];
// BambuStudio TriangleSelector.cpp (v02.09.02.62) serialize: nibble 0xC, then 0xF per 15 and a final nibble n.
const BAMBU: [number, string][] = [
  [3, '0C'],
  [16, 'DC'],
  [17, 'EC'], // n = 14: the same nibbles that Prusa reads as its escape
  [18, '0FC'],
  [40, '7FFC'], // 37 = 15 + 15 + 7
  [100, '7FFFFFFC'], // 97 = 6 * 15 + 7
];

describe('prusa dialect of paint strings', () => {
  it('hand-made leaf strings decode to their state, states 0..3, 16, 17, 40, 272', () => {
    for (const [state, str] of PRUSA) {
      if (state === 0) continue; // an unpainted root has no string
      expect(decodePaint(str, 'prusa')).toEqual({ state });
      expect(encodePaint({ state }, 'prusa')).toBe(str);
    }
    expect(encodePaint({ state: 0 }, 'prusa')).toBe('');
  });

  it('a lone nibble 15 after 0xC reads as state 18 (decode only, never written)', () => {
    expect(decodePaint('FC', 'prusa')).toEqual({ state: 18 });
  });

  it('hand-made bambu strings are unchanged', () => {
    for (const [state, str] of BAMBU) {
      expect(decodePaint(str)).toEqual({ state });
      expect(decodePaint(str, 'bambu')).toEqual({ state });
      expect(encodePaint({ state })).toBe(str);
    }
  });

  it('the two dialects disagree above 16, so a string read in the wrong one fails or differs', () => {
    expect(() => decodePaint('00EC', 'bambu')).toThrow();
    expect(() => decodePaint('EC', 'prusa')).toThrow();
    expect(decodePaint('0FC')).toEqual({ state: 18 }); // bambu: 0xF repeat
    expect(() => decodePaint('0FC', 'prusa')).toThrow(); // prusa: state 18, then a stray nibble
    // states 0..16 are written the same way by both
    for (const s of [1, 2, 3, 4, 9, 16])
      expect(encodePaint({ state: s }, 'prusa')).toBe(
        encodePaint({ state: s }),
      );
  });

  it('a split with a state 17 child decodes in child-index order', () => {
    // nibbles in stream order: 1 (split, 1 side, special 0), child 1 = state 17 (C E 0 0), child 0 = state 2 (8)
    const str = '800EC1';
    const node = decodePaint(str, 'prusa');
    expect(node).toEqual({
      sides: 1,
      special: 0,
      children: [{ state: 2 }, { state: 17 }],
    });
    expect(encodePaint(node, 'prusa')).toBe(str);
    const tri: [Vec3, Vec3, Vec3] = [
      [0, 0, 0],
      [2, 0, 0],
      [0, 2, 0],
    ];
    const seen: number[] = [];
    expandPaint(node, tri, (_t, s) => seen.push(s));
    expect(seen).toEqual([2, 17]);
  });

  it('round-trips every state 0..272 alone and inside nested splits', () => {
    for (let s = 0; s <= 272; s++) {
      const split: PaintNode = {
        sides: 3,
        special: 0,
        children: [
          { state: s },
          { state: (s * 7) % 273 },
          {
            sides: 2,
            special: 1,
            children: [{ state: 1 }, { state: s }, { state: 2 }],
          },
          { state: 0 },
        ],
      };
      const enc = encodePaint(split, 'prusa');
      expect(decodePaint(enc, 'prusa')).toEqual(split);
      expect(encodePaint(decodePaint(enc, 'prusa'), 'prusa')).toBe(enc);
    }
  });

  it('rejects a state the format cannot carry and truncated escapes', () => {
    expect(() => encodePaint({ state: 273 }, 'prusa')).toThrow();
    expect(() => decodePaint('EC', 'prusa')).toThrow();
    expect(() => decodePaint('0EC', 'prusa')).toThrow();
  });

  it('converts a prusa string to the bambu dialect through remapPaintString', () => {
    const id = (s: number) => s;
    expect(remapPaintString('00EC', id, 'prusa', 'bambu')).toBe('EC'); // state 17
    expect(remapPaintString('17EC', id, 'prusa', 'bambu')).toBe('7FFC'); // state 40
    expect(remapPaintString('8', id, 'prusa', 'bambu')).toBe('8');
    expect(remapPaintString('4C', (s) => s + 1, 'bambu', 'bambu')).toBe('5C'); // 7 + 1 = 8: nibble 5
  });
});

describe('prusaColours', () => {
  it('reads filament_colour, falls back to extruder_colour, else undefined', () => {
    expect(
      prusaColours('; a = 1\n; filament_colour = "#FF8000";"#00ff00"\n'),
    ).toEqual(['#FF8000', '#00ff00']);
    expect(
      prusaColours('; filament_colour = ""\n; extruder_colour = "#123456"\n'),
    ).toEqual(['#123456']);
    expect(prusaColours('; nothing = 1\n')).toBeUndefined();
  });
});

const NS =
  'xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:slic3rpe="http://schemas.slic3r.org/3mf/2017/06"';

/** A PrusaSlicer-style 3MF: one object, one indexed mesh, painted triangles carry slic3rpe:mmu_segmentation. */
async function prusaFile(): Promise<Uint8Array> {
  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>',
  );
  zip.file(
    '_rels/.rels',
    '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel-1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>',
  );
  // a tetrahedron (closed); triangle 0 state 17, 1 state 2, 2 split (child 0 state 40, child 1 state 3), 3 unpainted
  zip.file(
    '3D/3dmodel.model',
    `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" ${NS}>
 <metadata name="Application">PrusaSlicer-2.9.0</metadata>
 <metadata name="slic3rpe:Version3mf">1</metadata>
 <resources>
  <object id="1" type="model">
   <mesh>
    <vertices>
     <vertex x="0" y="0" z="0"/>
     <vertex x="10" y="0" z="0"/>
     <vertex x="0" y="10" z="0"/>
     <vertex x="0" y="0" z="10"/>
    </vertices>
    <triangles>
     <triangle v1="0" v2="2" v3="1" slic3rpe:mmu_segmentation="00EC"/>
     <triangle v1="0" v2="1" v3="3" slic3rpe:mmu_segmentation="8"/>
     <triangle v1="1" v2="2" v3="3" slic3rpe:mmu_segmentation="17EC0C1"/>
     <triangle v1="0" v2="3" v3="2"/>
    </triangles>
   </mesh>
  </object>
 </resources>
 <build>
  <item objectid="1" transform="1 0 0 0 1 0 0 0 1 0 0 0"/>
 </build>
</model>`,
  );
  zip.file(
    'Metadata/Slic3r_PE.config',
    '; generated by PrusaSlicer 2.9.0\n; filament_colour = "#FF0000";"#00FF00";"#0000FF"\n',
  );
  return zip.generateAsync({ type: 'uint8array' });
}

describe('loading a PrusaSlicer 3MF', () => {
  it('parses the slic3rpe attribute and marks the mesh as prusa', () => {
    const m = parseModelXml(
      '<model><resources><object id="1"><mesh><vertices><vertex x="0" y="0" z="0"/></vertices><triangles><triangle v1="0" v2="0" v3="0" slic3rpe:mmu_segmentation="8"/></triangles></mesh></object></resources></model>',
    );
    const mesh = m.objects.get('1')!.mesh!;
    expect(mesh.dialect).toBe('prusa');
    expect(mesh.paint).toEqual(['8']);
  });

  it('keeps Bambu meshes in the bambu dialect', () => {
    const m = parseModelXml(
      '<model><resources><object id="1"><mesh><vertices><vertex x="0" y="0" z="0"/></vertices><triangles><triangle v1="0" v2="0" v3="0" paint_color="4C"/></triangles></mesh></object></resources></model>',
    );
    const mesh = m.objects.get('1')!.mesh!;
    expect(mesh.dialect).toBe('bambu');
    expect(mesh.paint).toEqual(['4C']);
  });

  it('loads painted geometry into the shared representation', async () => {
    const m = await load(await prusaFile());
    // 4 triangles, the third is split into 2 sub-triangles: 5 leaf triangles
    expect(m.states.length).toBe(5);
    expect([...m.states]).toEqual([17, 2, 40, 3, 1]);
    expect(m.usedExtruders).toEqual([1, 2, 3, 17, 40]);
    expect(m.sourcePalette).toEqual(['#FF0000', '#00FF00', '#0000FF']);
    expect(m.positions.length).toBe(5 * 9);
  });

  it('exports to Bambu paint_color, with states remapped, and re-loads as the same geometry', async () => {
    const model = await load(await prusaFile());
    const assignments: ColorAssignment[] = model.usedExtruders.map((e, i) => ({
      sourceExtruder: e,
      recipe: { slots: [[1, 2, 3, 4, 5][i]], ratios: [1] },
      previewHex: '#808080',
    }));
    const out = await exportP3C(model, assignments);
    const zip = await JSZip.loadAsync(out);
    const text = await zip.file('3D/3dmodel.model')!.async('string');
    expect(text).not.toContain('slic3rpe:mmu_segmentation');
    expect(text).toContain('paint_color=');
    expect(text).toContain('BambuStudio-');
    const re = await load(out);
    expect(re.states.length).toBe(model.states.length);
    // source extruders 1,2,3,17,40 -> slots 1..5
    const map = new Map([
      [1, 1],
      [2, 2],
      [3, 3],
      [17, 4],
      [40, 5],
    ]);
    expect([...re.states]).toEqual([...model.states].map((s) => map.get(s)));
    expect(
      Buffer.from(re.positions.buffer).equals(
        Buffer.from(model.positions.buffer),
      ),
    ).toBe(true);
  });
});
