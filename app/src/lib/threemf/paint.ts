// Bambu Studio / PrusaSlicer TriangleSelector paint_color serialization.
// Source: https://github.com/bambulab/BambuStudio/blob/master/src/libslic3r/TriangleSelector.cpp
//   (TriangleSelector::serialize / deserialize / perform_split)
// and FacetsAnnotation::get_triangle_as_string / set_triangle_from_string in Model.cpp.
//
// String format: uppercase hex, the nibble stream is stored REVERSED (last char = first nibble).
// Each node is one nibble, value = bit0..bit3 (LSB first):
//   split node: bits0-1 = number of split sides (1..3), bits2-3 = special side (0..2; 0 for 3 sides)
//   leaf node : bits0-1 = 0; bits2-3 = state when state < 3 (0,1,2)
//               bits2-3 = 0b11 (nibble 0xC) escape for state >= 3: followed by
//               zero or more 0xF nibbles (each adds 15) and a final nibble n (0..14): state = 3 + 15*k + n.
// Children of a split node are emitted in REVERSE index order (last child first), depth first.
//
// Two dialects differ only in how a leaf state >= 3 is written (both start with nibble 0xC, then):
//   'bambu' (paint_color, BambuStudio TriangleSelector::serialize at tag v02.09.02.62): zero or more 0xF nibbles
//           (each adds 15) and a final nibble n (0..14): state = 3 + 15*k + n.
//   'prusa' (slic3rpe:mmu_segmentation, PrusaSlicer TriangleSelector.cpp decode_leaf_state at version_2.9.7):
//           one nibble z: z != 14 gives state = z + 3 (3..16, and 18 for z = 15 which PrusaSlicer never writes);
//           z = 14 is an escape followed by two nibbles lo, hi: state = (lo | hi << 4) + 17 (17..272, the
//           serializer writes 17..255).
// The first nibble after a split or leaf node is read in stream order, i.e. from the END of the string.

export type PaintDialect = 'bambu' | 'prusa';

export type PaintLeaf = { state: number };
export interface PaintSplit {
  sides: 1 | 2 | 3;
  special: number;
  /** length sides+1, in child-index order (the order used for geometry) */
  children: PaintNode[];
}
export type PaintNode = PaintLeaf | PaintSplit;

export function isSplit(n: PaintNode): n is PaintSplit {
  return (n as PaintSplit).children !== undefined;
}

function hexVal(c: number): number {
  if (c >= 48 && c <= 57) return c - 48;
  if (c >= 65 && c <= 70) return c - 55;
  if (c >= 97 && c <= 102) return c - 87;
  return -1;
}

/** Decode a paint_color string into a tree. Throws on malformed input. */
export function decodePaint(
  str: string,
  dialect: PaintDialect = 'bambu',
): PaintNode {
  const len = str.length;
  let pos = len - 1; // read from the end
  const next = (): number => {
    if (pos < 0) throw new Error('paint_color truncated: ' + str);
    const v = hexVal(str.charCodeAt(pos--));
    if (v < 0) throw new Error('paint_color has non-hex char: ' + str);
    return v;
  };
  const readNode = (): PaintNode => {
    const code = next();
    const sides = code & 3;
    if (sides === 0) {
      if ((code & 12) === 12 && dialect === 'prusa') {
        const z = next();
        if (z !== 14) return { state: z + 3 };
        const lo = next();
        const hi = next();
        return { state: (lo | (hi << 4)) + 17 };
      }
      if ((code & 12) === 12) {
        let n = next();
        let k = 0;
        while (n === 15) {
          k++;
          n = next();
        }
        return { state: n + 15 * k + 3 };
      }
      return { state: code >> 2 };
    }
    const special = code >> 2;
    if (special > 2 || (sides === 3 && special !== 0))
      throw new Error('paint_color invalid split: ' + str);
    const children: PaintNode[] = new Array(sides + 1);
    for (let i = sides; i >= 0; i--) children[i] = readNode();
    return { sides: sides as 1 | 2 | 3, special, children };
  };
  const root = readNode();
  if (pos >= 0) throw new Error('paint_color has trailing data: ' + str);
  return root;
}

/** Encode a tree. A root leaf with state 0 gives "" (no attribute needed). */
export function encodePaint(
  root: PaintNode,
  dialect: PaintDialect = 'bambu',
): string {
  const nibbles: number[] = [];
  const walk = (n: PaintNode) => {
    if (isSplit(n)) {
      nibbles.push(n.sides | (n.special << 2));
      for (let i = n.sides; i >= 0; i--) walk(n.children[i]);
    } else if (n.state < 3) {
      nibbles.push(n.state << 2);
    } else if (dialect === 'prusa') {
      nibbles.push(12);
      if (n.state <= 16) nibbles.push(n.state - 3);
      else if (n.state - 17 <= 255)
        nibbles.push(14, (n.state - 17) & 15, (n.state - 17) >> 4);
      else throw new Error('prusa paint state too large: ' + n.state);
    } else {
      nibbles.push(12);
      let s = n.state - 3;
      while (s >= 15) {
        nibbles.push(15);
        s -= 15;
      }
      nibbles.push(s);
    }
  };
  walk(root);
  if (nibbles.length === 1 && nibbles[0] === 0) return '';
  let out = '';
  for (let i = nibbles.length - 1; i >= 0; i--)
    out += '0123456789ABCDEF'[nibbles[i]];
  return out;
}

/** Return a copy of the tree with every leaf state passed through fn. */
export function mapPaintStates(
  n: PaintNode,
  fn: (s: number) => number,
): PaintNode {
  if (isSplit(n))
    return {
      sides: n.sides,
      special: n.special,
      children: n.children.map((c) => mapPaintStates(c, fn)),
    };
  return { state: fn(n.state) };
}

/** Remap states of a paint_color string. Result "" means unpainted root. */
export function remapPaintString(
  str: string,
  fn: (s: number) => number,
  /** dialect of `str` and of the result (a Prusa string converts to a Bambu one by default) */
  from: PaintDialect = 'bambu',
  to: PaintDialect = 'bambu',
): string {
  return encodePaint(mapPaintStates(decodePaint(str, from), fn), to);
}

export type Vec3 = [number, number, number];
const mid = (a: Vec3, b: Vec3): Vec3 => [
  (a[0] + b[0]) / 2,
  (a[1] + b[1]) / 2,
  (a[2] + b[2]) / 2,
];

/**
 * Child triangles of a split node, following TriangleSelector::perform_split vertex ordering.
 * v = triangle vertices in mesh order. Returns children in child-index order.
 */
export function splitChildren(
  n: PaintSplit,
  v: [Vec3, Vec3, Vec3],
): [Vec3, Vec3, Vec3][] {
  const s = n.special;
  const v0 = v[s % 3],
    v1 = v[(s + 1) % 3],
    v2 = v[(s + 2) % 3];
  switch (n.sides) {
    case 1: {
      const m = mid(v1, v2);
      return [
        [v0, v1, m],
        [m, v2, v0],
      ];
    }
    case 2: {
      const m01 = mid(v0, v1),
        m02 = mid(v0, v2);
      return [
        [v0, m01, m02],
        [m01, v1, m02],
        [v1, v2, m02],
      ];
    }
    default: {
      const m01 = mid(v0, v1),
        m12 = mid(v1, v2),
        m02 = mid(v0, v2);
      return [
        [v0, m01, m02],
        [m01, v1, m12],
        [m12, v2, m02],
        [m01, m12, m02],
      ];
    }
  }
}

/** Visit every leaf sub-triangle (depth first, child-index order) with its state. */
export function expandPaint(
  root: PaintNode,
  v: [Vec3, Vec3, Vec3],
  emit: (tri: [Vec3, Vec3, Vec3], state: number) => void,
): void {
  if (!isSplit(root)) {
    emit(v, root.state);
    return;
  }
  const kids = splitChildren(root, v);
  for (let i = 0; i < kids.length; i++)
    expandPaint(root.children[i], kids[i], emit);
}
