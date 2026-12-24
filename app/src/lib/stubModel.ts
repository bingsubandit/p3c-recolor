import type { LoadedModel } from './types';

// Small stand-in model: four colored solids so UI can be developed without the 3mf loader.
type V = [number, number, number];

export function makeStubModel(): LoadedModel {
  const pos: number[] = [];
  const st: number[] = [];
  const tri = (a: V, b: V, c: V, s: number) => {
    pos.push(...a, ...b, ...c);
    st.push(s);
  };
  const quad = (a: V, b: V, c: V, d: V, s: number) => {
    tri(a, b, c, s);
    tri(a, c, d, s);
  };
  const box = (
    x: number,
    y: number,
    z: number,
    w: number,
    d: number,
    h: number,
    s: number,
  ) => {
    const p = (i: number, j: number, k: number): V => [
      x + i * w,
      y + j * d,
      z + k * h,
    ];
    quad(p(0, 0, 0), p(0, 1, 0), p(1, 1, 0), p(1, 0, 0), s);
    quad(p(0, 0, 1), p(1, 0, 1), p(1, 1, 1), p(0, 1, 1), s);
    quad(p(0, 0, 0), p(1, 0, 0), p(1, 0, 1), p(0, 0, 1), s);
    quad(p(1, 0, 0), p(1, 1, 0), p(1, 1, 1), p(1, 0, 1), s);
    quad(p(1, 1, 0), p(0, 1, 0), p(0, 1, 1), p(1, 1, 1), s);
    quad(p(0, 1, 0), p(0, 0, 0), p(0, 0, 1), p(0, 1, 1), s);
  };
  box(0, 0, 0, 40, 40, 6, 4);
  box(4, 4, 6, 14, 14, 14, 1);
  box(22, 4, 6, 14, 14, 8, 2);
  {
    // sloped wedge in color 3
    const a: V = [4, 22, 6],
      b: V = [18, 22, 6],
      c: V = [18, 36, 6],
      d: V = [4, 36, 6];
    const e: V = [4, 22, 22],
      f: V = [18, 22, 22];
    quad(a, b, f, e, 3);
    quad(d, c, b, a, 3);
    tri(a, e, d, 3);
    tri(b, c, f, 3);
    quad(e, f, c, d, 3);
  }
  {
    // sphere with gradient of states by latitude (also exercises varied angles)
    const cx = 30,
      cy = 29,
      cz = 14,
      R = 8,
      N = 28,
      M = 20;
    const pt = (i: number, j: number): V => {
      const th = (Math.PI * j) / M,
        ph = (2 * Math.PI * i) / N;
      return [
        cx + R * Math.sin(th) * Math.cos(ph),
        cy + R * Math.sin(th) * Math.sin(ph),
        cz + R * Math.cos(th),
      ];
    };
    for (let j = 0; j < M; j++)
      for (let i = 0; i < N; i++) {
        const s = j < M / 2 ? 3 : 2;
        const a = pt(i, j),
          b = pt(i + 1, j),
          c = pt(i + 1, j + 1),
          d = pt(i, j + 1);
        if (j > 0) tri(a, d, b, s);
        if (j < M - 1) tri(b, d, c, s);
      }
  }
  return {
    positions: new Float32Array(pos),
    states: new Uint16Array(st),
    sourcePalette: ['#E8318C', '#2FA7A0', '#F2C230', '#6B3FA0'],
    usedExtruders: [1, 2, 3, 4],
    raw: null,
  };
}
