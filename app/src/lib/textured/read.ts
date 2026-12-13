import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { MTLLoader } from 'three/examples/jsm/loaders/MTLLoader.js';
import { PLYLoader } from 'three/examples/jsm/loaders/PLYLoader.js';
import { srgbToLinear } from '../color';
import { bakeTexture, decodeImage, mimeOf } from './image';
import type { SourceMesh, SurfaceMaterial } from './types';

export interface InputFile {
  name: string;
  data: Uint8Array;
}

const TEXTURED_EXT = ['glb', 'gltf', 'obj', 'ply'];
const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'webp', 'bmp'];
export const extOf = (n: string) => n.toLowerCase().split('.').pop() ?? '';
export const isTexturedName = (n: string) => TEXTURED_EXT.includes(extOf(n));
export const isSupportedName = (n: string) =>
  extOf(n) === '3mf' ||
  isTexturedName(n) ||
  ['mtl', 'bin', ...IMAGE_EXT].includes(extOf(n));
const base = (n: string) =>
  decodeURIComponent(n.replace(/\\/g, '/').split('/').pop()!).toLowerCase();

/**
 * OBJ/PLY vertex colors are the surface albedo (MeshLab, Blender and CloudCompare show them
 * as is). The material's diffuse color there is only a renderer default (MTL Kd 0.8, or our gray
 * fallback), and multiplying it in darkened every palette color by 0.8 (sRGB), a 0.6 factor in
 * linear light. A textured material keeps its own Kd/texture product.
 */
function whiteWhereVertexColored(b: Builder) {
  if (!b.anyCol) return;
  for (const m of b.materials) if (!m.tex) m.flat = 0xffffff;
}

const packSrgb = (c: THREE.Color) => c.getHex(THREE.SRGBColorSpace);

class Builder {
  pos: Float32Array[] = [];
  uv: (Float32Array | null)[] = [];
  uv1: (Float32Array | null)[] = [];
  col: (Float32Array | null)[] = [];
  tris: Uint32Array[] = [];
  triMat: Uint16Array[] = [];
  nv = 0;
  materials: SurfaceMaterial[] = [];
  anyUv = false;
  anyUv1 = false;
  anyCol = false;

  /** vcLinear: vertex colors already linear (glTF); else sRGB (OBJ/PLY) and converted here. */
  add(
    g: THREE.BufferGeometry,
    m: THREE.Matrix4,
    matOfGroup: (materialIndex: number) => number,
    vcLinear: boolean,
    useColors: boolean,
  ) {
    const p = g.getAttribute('position');
    if (!p) return;
    const n = p.count;
    const wp = new Float32Array(n * 3);
    const v = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m);
      wp[i * 3] = v.x;
      wp[i * 3 + 1] = v.y;
      wp[i * 3 + 2] = v.z;
    }
    const grab = (
      a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute | undefined,
      c: number,
    ): Float32Array | null => {
      if (!a) return null;
      const o = new Float32Array(n * c);
      for (let i = 0; i < n; i++)
        for (let k = 0; k < c; k++) o[i * c + k] = a.getComponent(i, k);
      return o;
    };
    const uv = grab(g.getAttribute('uv'), 2);
    const uv1 = grab(g.getAttribute('uv1') ?? g.getAttribute('uv2'), 2);
    let col: Float32Array | null = null;
    if (useColors && g.getAttribute('color')) {
      col = grab(g.getAttribute('color'), 3)!;
      if (!vcLinear)
        for (let i = 0; i < col.length; i++) col[i] = srgbToLinear(col[i]);
    }
    if (uv) this.anyUv = true;
    if (uv1) this.anyUv1 = true;
    if (col) this.anyCol = true;
    const idx = g.getIndex();
    const nt = Math.floor((idx ? idx.count : n) / 3);
    const tri = new Uint32Array(nt * 3);
    for (let i = 0; i < nt * 3; i++) tri[i] = idx ? idx.getX(i) : i;
    const mirror = m.determinant() < 0;
    if (mirror)
      for (let t = 0; t < nt; t++) {
        const s = tri[t * 3 + 1];
        tri[t * 3 + 1] = tri[t * 3 + 2];
        tri[t * 3 + 2] = s;
      }
    const tm = new Uint16Array(nt);
    if (g.groups.length) {
      for (const gr of g.groups) {
        const a = Math.floor((idx ? gr.start : gr.start) / 3);
        const b = Math.min(nt, Math.floor((gr.start + gr.count) / 3));
        for (let t = a; t < b; t++) tm[t] = matOfGroup(gr.materialIndex ?? 0);
      }
    } else tm.fill(matOfGroup(0));
    for (let i = 0; i < tri.length; i++) tri[i] += this.nv;
    this.nv += n;
    this.pos.push(wp);
    this.uv.push(uv);
    this.uv1.push(uv1);
    this.col.push(col);
    this.tris.push(tri);
    this.triMat.push(tm);
  }

  finish(format: string, upAxis: 'y' | 'z', warnings: string[]): SourceMesh {
    const cat = <T extends Float32Array | Uint32Array | Uint16Array>(
      parts: T[],
      C: { new (n: number): T },
    ): T => {
      let len = 0;
      for (const p of parts) len += p.length;
      const o = new C(len);
      let k = 0;
      for (const p of parts) {
        o.set(p as never, k);
        k += p.length;
      }
      return o;
    };
    const fill = (
      parts: (Float32Array | null)[],
      c: number,
      fillv: number,
      any: boolean,
    ) =>
      any
        ? cat(
            parts.map(
              (p, i) =>
                p ?? new Float32Array((this.pos[i].length / 3) * c).fill(fillv),
            ),
            Float32Array,
          )
        : undefined;
    return {
      pos: cat(this.pos, Float32Array),
      uv: fill(this.uv, 2, 0, this.anyUv),
      uv1: fill(this.uv1, 2, 0, this.anyUv1),
      color: fill(this.col, 3, 1, this.anyCol),
      tris: cat(this.tris, Uint32Array),
      triMat: cat(this.triMat, Uint16Array),
      materials: this.materials,
      upAxis,
      warnings,
      format,
    };
  }
}

function sniffMime(b: Uint8Array): string {
  if (b[0] === 0x89 && b[1] === 0x50) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  if (b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57) return 'image/webp';
  if (b[0] === 0x42 && b[1] === 0x4d) return 'image/bmp';
  return 'image/png';
}

// ---------------------------------------------------------------- glTF / GLB

function toDataUri(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return 'data:application/octet-stream;base64,' + btoa(s);
}

async function readGltf(
  files: InputFile[],
  main: InputFile,
): Promise<SourceMesh> {
  const warnings: string[] = [];
  const byName = new Map(files.map((f) => [base(f.name), f.data]));
  let data: ArrayBuffer | string;
  const isGlb =
    extOf(main.name) === 'glb' ||
    (main.data[0] === 0x67 && main.data[1] === 0x6c && main.data[2] === 0x54);
  if (isGlb)
    data = main.data.buffer.slice(
      main.data.byteOffset,
      main.data.byteOffset + main.data.byteLength,
    ) as ArrayBuffer;
  else {
    const json = JSON.parse(new TextDecoder().decode(main.data));
    for (const b of json.buffers ?? []) {
      if (b.uri && !/^(data|blob):/.test(b.uri)) {
        const bytes = byName.get(base(b.uri));
        if (!bytes)
          throw new Error(
            `glTF buffer "${b.uri}" was not provided; drop the .bin together with the .gltf`,
          );
        b.uri = toDataUri(bytes);
      }
    }
    data = JSON.stringify(json);
  }

  // Texture loader that bypasses DOM image loading: bytes -> our decoder -> DataTexture (RGBA).
  const texLoader = {
    setCrossOrigin() {
      return this;
    },
    setWithCredentials() {
      return this;
    },
    setRequestHeader() {
      return this;
    },
    setPath() {
      return this;
    },
    setPriority() {
      return this;
    },
    setCache() {
      return this;
    },
    load(
      url: string,
      onLoad: (t: THREE.Texture) => void,
      _p: unknown,
      onError: (e: unknown) => void,
    ) {
      void (async () => {
        let bytes: Uint8Array;
        if (/^(data|blob):/.test(url))
          bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
        else {
          const f = byName.get(base(url));
          if (!f) throw new Error(`texture "${url}" was not provided`);
          bytes = f;
        }
        const img = await decodeImage(bytes, sniffMime(bytes));
        const t = new THREE.DataTexture(new Uint8Array(0), 1, 1);
        (t as unknown as { image: unknown }).image = {
          data: img.data,
          width: img.w,
          height: img.h,
        };
        onLoad(t);
      })().catch((e) => {
        warnings.push(`texture failed to load: ${(e as Error).message}`);
        onError(e);
      });
    },
  };

  const loader = new GLTFLoader();
  loader.register((parser) => {
    (parser as unknown as { textureLoader: unknown }).textureLoader = texLoader;
    return { name: 'P3C_TEXTURE_DECODE' };
  });
  const gltf = await new Promise<{ scene: THREE.Group }>((res, rej) =>
    loader.parse(data, '', res as never, rej),
  );

  gltf.scene.updateMatrixWorld(true);
  const b = new Builder();
  const matIndex = new Map<THREE.Material, number>();
  const texCache = new Map<string, import('./types').TexData>();
  const matFor = async (m: THREE.Material): Promise<number> => {
    let i = matIndex.get(m);
    if (i !== undefined) return i;
    const sm = m as THREE.MeshStandardMaterial;
    const color = sm.color ?? new THREE.Color(1, 1, 1);
    const sc: SurfaceMaterial = { flat: packSrgb(color), uvChannel: 0 };
    const map = sm.map;
    const img = map?.image as
      { data?: ArrayLike<number>; width: number; height: number } | undefined;
    if (map && img?.data) {
      map.updateMatrix();
      const key = `${(map as THREE.Texture).uuid}|${color.r}|${color.g}|${color.b}`;
      let td = texCache.get(key);
      if (!td)
        texCache.set(
          key,
          (td = bakeTexture(
            { w: img.width, h: img.height, data: img.data },
            [color.r, color.g, color.b],
            {
              flipY: map.flipY,
              wrapS: map.wrapS,
              wrapT: map.wrapT,
              matrix: map.matrix.elements.slice(),
            },
          )),
        );
      sc.tex = td;
      sc.uvChannel = map.channel ?? 0;
    } else if (map)
      warnings.push(
        `material "${m.name}": texture could not be decoded, using flat colour`,
      );
    i = b.materials.length;
    b.materials.push(sc);
    matIndex.set(m, i);
    return i;
  };
  const meshes: THREE.Mesh[] = [];
  gltf.scene.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && o.visible) meshes.push(o as THREE.Mesh);
  });
  for (const mesh of meshes) {
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const ids: number[] = [];
    for (const m of mats) ids.push(await matFor(m));
    b.add(
      mesh.geometry,
      mesh.matrixWorld,
      (k) => ids[Math.min(k, ids.length - 1)],
      true,
      mats.some((m) => m.vertexColors),
    );
  }
  if (!b.materials.length) b.materials.push({ flat: 0xcccccc, uvChannel: 0 });
  return b.finish(isGlb ? 'glb' : 'gltf', 'y', warnings);
}

// ---------------------------------------------------------------- OBJ

async function readObj(
  files: InputFile[],
  main: InputFile,
): Promise<SourceMesh> {
  const warnings: string[] = [];
  const byName = new Map(files.map((f) => [base(f.name), f.data]));
  const text = new TextDecoder().decode(main.data);
  const mtlName = /^\s*mtllib\s+(.+)$/m.exec(text)?.[1].trim();
  const mtlFile =
    (mtlName && byName.get(base(mtlName))) ||
    files.find((f) => extOf(f.name) === 'mtl')?.data;
  type Info = { kd?: number[]; map_kd?: string };
  let infos: Record<string, Info> = {};
  if (mtlFile)
    infos = (
      new MTLLoader().parse(
        new TextDecoder().decode(mtlFile),
        '',
      ) as unknown as { materialsInfo: Record<string, Info> }
    ).materialsInfo;
  else if (mtlName)
    warnings.push(`MTL file "${mtlName}" was not provided; using gray`);

  const group = new OBJLoader().parse(text);
  group.updateMatrixWorld(true);
  const b = new Builder();
  const matIndex = new Map<string, number>();
  const texByFile = new Map<string, import('./types').TexData | null>();
  const matFor = async (name: string): Promise<number> => {
    let i = matIndex.get(name);
    if (i !== undefined) return i;
    const info = infos[name];
    const kd = info?.kd ?? [0.8, 0.8, 0.8];
    const flat = new THREE.Color().setRGB(
      kd[0],
      kd[1],
      kd[2],
      THREE.SRGBColorSpace,
    );
    const sc: SurfaceMaterial = { flat: packSrgb(flat), uvChannel: 0 };
    const mapStr = info?.map_kd;
    if (mapStr) {
      const file = mapStr.replace(/(^|\s)-\w+(\s+-?[\d.]+)+/g, ' ').trim();
      const key = base(file);
      if (!texByFile.has(key)) {
        const bytes = byName.get(key);
        if (!bytes) {
          warnings.push(
            `texture "${file}" for material "${name}" was not provided; using flat colour`,
          );
          texByFile.set(key, null);
        } else {
          try {
            const img = await decodeImage(
              bytes,
              mimeOf(file, sniffMime(bytes)),
            );
            // Kd scales the texture in MTL; most exporters write 1 1 1 with a map, so only apply when clearly not white.
            const f = new THREE.Color().setRGB(
              kd[0],
              kd[1],
              kd[2],
              THREE.SRGBColorSpace,
            );
            const fl: [number, number, number] =
              kd.every((x) => Math.abs(x - 1) < 1e-3) ||
              kd.every((x) => x === 0)
                ? [1, 1, 1]
                : [f.r, f.g, f.b];
            texByFile.set(
              key,
              bakeTexture(img, fl, {
                flipY: true,
                wrapS: THREE.RepeatWrapping,
                wrapT: THREE.RepeatWrapping,
                matrix: [1, 0, 0, 0, 1, 0, 0, 0, 1],
              }),
            );
          } catch (e) {
            warnings.push(
              `texture "${file}" could not be decoded: ${(e as Error).message}`,
            );
            texByFile.set(key, null);
          }
        }
      }
      const t = texByFile.get(key);
      if (t) sc.tex = t;
    }
    i = b.materials.length;
    b.materials.push(sc);
    matIndex.set(name, i);
    return i;
  };
  const meshes: THREE.Mesh[] = [];
  group.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
  });
  for (const mesh of meshes) {
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const ids: number[] = [];
    for (const m of mats) ids.push(await matFor(m.name));
    const hasTexture = ids.some((id) => b.materials[id].tex);
    b.add(
      mesh.geometry,
      mesh.matrixWorld,
      (k) => ids[Math.min(k, ids.length - 1)],
      true,
      !hasTexture,
    ); // OBJLoader converts vertex colors to linear
  }
  if (!b.materials.length) b.materials.push({ flat: 0xcccccc, uvChannel: 0 });
  whiteWhereVertexColored(b);
  return b.finish('obj', 'y', warnings);
}

// ---------------------------------------------------------------- PLY

function readPly(main: InputFile): SourceMesh {
  const buf = main.data.buffer.slice(
    main.data.byteOffset,
    main.data.byteOffset + main.data.byteLength,
  ) as ArrayBuffer;
  const g = new PLYLoader().parse(buf);
  if (!g.getIndex() && !g.getAttribute('position'))
    throw new Error('PLY has no geometry');
  if (!g.getIndex())
    throw new Error('PLY has no faces (point clouds are not supported)');
  const b = new Builder();
  b.materials.push({ flat: 0xcccccc, uvChannel: 0 });
  const ca = g.getAttribute('color');
  // PLYLoader already converts sRGB bytes to its working (linear) space.
  b.add(g, new THREE.Matrix4(), () => 0, true, !!ca);
  whiteWhereVertexColored(b);
  return b.finish('ply', 'z', []);
}

/** Read a textured/vertex-colored model from dropped files (main model + sidecars). */
export async function readTexturedFiles(
  files: InputFile[],
): Promise<SourceMesh> {
  const main = files.find((f) => isTexturedName(f.name));
  if (!main)
    throw new Error('No .glb/.gltf/.obj/.ply file among the dropped files');
  const e = extOf(main.name);
  const mesh =
    e === 'glb' || e === 'gltf'
      ? await readGltf(files, main)
      : e === 'obj'
        ? await readObj(files, main)
        : readPly(main);
  if (!mesh.tris.length) throw new Error('Model has no triangles');
  return mesh;
}
