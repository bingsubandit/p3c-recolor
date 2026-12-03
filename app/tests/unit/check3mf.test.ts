// tools/check_3mf.py warns about pieces too long to photograph close up (docs/bambu-studio-notes.md checklist).
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { check3mf, hasPython } from '../check3mf';

const NS =
  'xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06"';

/** Closed, outward box mesh as a 3mf object. */
function boxObject(
  id: number,
  [x0, y0, z0]: [number, number, number],
  [x1, y1, z1]: [number, number, number],
): string {
  const v = [
    [x0, y0, z0],
    [x1, y0, z0],
    [x1, y1, z0],
    [x0, y1, z0],
    [x0, y0, z1],
    [x1, y0, z1],
    [x1, y1, z1],
    [x0, y1, z1],
  ];
  const t = [
    [0, 2, 1],
    [0, 3, 2],
    [4, 5, 6],
    [4, 6, 7],
    [0, 1, 5],
    [0, 5, 4],
    [1, 2, 6],
    [1, 6, 5],
    [2, 3, 7],
    [2, 7, 6],
    [3, 0, 4],
    [3, 4, 7],
  ];
  return (
    `<object id="${id}" type="model"><mesh><vertices>` +
    v.map(([x, y, z]) => `<vertex x="${x}" y="${y}" z="${z}"/>`).join('') +
    '</vertices><triangles>' +
    t.map(([a, b, c]) => `<triangle v1="${a}" v2="${b}" v3="${c}"/>`).join('') +
    '</triangles></mesh></object>'
  );
}

/** A 3mf with one build object made of the given boxes (as components of one object when there are several). */
async function make3mf(
  boxes: [[number, number, number], [number, number, number]][],
  filaments?: {
    n: number;
    mixed?: Record<number, string>;
    extruders: number[];
  },
): Promise<Uint8Array> {
  const meshes = boxes.map((b, i) => boxObject(i + 1, b[0], b[1])).join('');
  const obj =
    boxes.length === 1
      ? ''
      : `<object id="100" type="model"><components>${boxes
          .map((_, i) => `<component objectid="${i + 1}"/>`)
          .join('')}</components></object>`;
  const id = boxes.length === 1 ? 1 : 100;
  const model = `<?xml version="1.0" encoding="UTF-8"?><model unit="millimeter" ${NS}><resources>${meshes}${obj}</resources><build><item objectid="${id}"/></build></model>`;
  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
  );
  zip.file('3D/3dmodel.model', model);
  if (filaments) {
    const { n, mixed = {}, extruders } = filaments;
    const col = (f: (j: number) => string) =>
      Array.from({ length: n }, (_, j) => f(j + 1));
    zip.file(
      'Metadata/project_settings.config',
      JSON.stringify({
        filament_colour: col(() => '#FFFFFF'),
        filament_is_mixed: col((j) => (mixed[j] ? '1' : '0')),
        filament_mixed_components: col((j) => mixed[j] ?? ''),
      }),
    );
    const parts = boxes
      .map(
        (_, i) =>
          `<part id="${i + 1}" subtype="normal_part"><metadata key="extruder" value="${extruders[i]}"/></part>`,
      )
      .join('');
    zip.file(
      'Metadata/model_settings.config',
      `<config><object id="${boxes.length === 1 ? 1 : 100}">${parts}</object></config>`,
    );
  }
  return zip.generateAsync({ type: 'uint8array' });
}

describe.skipIf(!hasPython())('check_3mf.py: too long to photograph', () => {
  it('warns about an object longer than 130 mm in x', async () => {
    const out = check3mf(
      await make3mf([
        [
          [0, 0, 0],
          [246, 22, 5],
        ],
      ]),
    );
    expect(out).toMatch(/^OK/);
    expect(out).toMatch(
      /WARNING .*x extent 246 mm > 130 mm: too long to photograph close up/,
    );
  });

  it('warns about an object longer than 130 mm in y', async () => {
    const out = check3mf(
      await make3mf([
        [
          [0, 0, 0],
          [20, 131, 5],
        ],
      ]),
    );
    expect(out).toMatch(
      /WARNING .*y extent 131 mm > 130 mm: too long to photograph close up/,
    );
  });

  it('is silent at exactly 130 mm and below', async () => {
    const out = check3mf(
      await make3mf([
        [
          [0, 0, 0],
          [130, 129.9, 5],
        ],
      ]),
    );
    expect(out).toMatch(/^OK/);
    expect(out).not.toMatch(/WARNING/);
  });

  it('measures separate pieces of one object separately, but a long chain of touching parts as one', async () => {
    // two 100 mm pieces 20 mm apart in one object: 220 mm overall, but each can be photographed on its own
    const apart = check3mf(
      await make3mf([
        [
          [0, 0, 0],
          [100, 20, 5],
        ],
        [
          [120, 0, 0],
          [220, 20, 5],
        ],
      ]),
    );
    expect(apart).not.toMatch(/WARNING/);
    // the same two parts touching form one 200 mm piece
    const touching = check3mf(
      await make3mf([
        [
          [0, 0, 0],
          [100, 20, 5],
        ],
        [
          [100, 0, 0],
          [200, 20, 5],
        ],
      ]),
    );
    expect(touching).toMatch(/x extent 200 mm > 130 mm/);
  });
});

describe.skipIf(!hasPython())('check_3mf.py: unused filament slots', () => {
  const two: [[number, number, number], [number, number, number]][] = [
    [
      [0, 0, 0],
      [10, 10, 5],
    ],
    [
      [20, 0, 0],
      [30, 10, 5],
    ],
  ];

  it('is silent when every physical and mixed slot is used (components count as used)', async () => {
    const out = check3mf(
      await make3mf(two, { n: 4, mixed: { 4: '1,2' }, extruders: [3, 4] }),
    );
    expect(out).toMatch(/^OK/);
    expect(out).not.toMatch(/WARNING/);
  });

  it('warns about an unused mixed slot and an unused physical slot', async () => {
    const out = check3mf(
      await make3mf(two, {
        n: 5,
        mixed: { 4: '1,2', 5: '1,3' },
        extruders: [1, 2],
      }),
    );
    expect(out).toMatch(/^OK/);
    expect(out).toMatch(/mixed filament slot 4 \(of 5\) is not used/);
    expect(out).toMatch(/mixed filament slot 5 \(of 5\) is not used/);
    expect(out).toMatch(/non-mixed filament slot 3 \(of 5\) is not used/);
    expect(out).not.toMatch(/slot 1 /);
  });
});
