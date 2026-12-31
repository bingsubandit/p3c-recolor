import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { MTLLoader } from 'three/examples/jsm/loaders/MTLLoader.js';
import { PLYLoader } from 'three/examples/jsm/loaders/PLYLoader.js';
import { srgbToLinear } from '../color';
import { bakeTexture, decodeImage, mimeOf } from './image';
import { fileFinder } from '../files/match';
import { leaf, parts } from '../files/names';
import {
  MISSING_KINDS,
  type MissingKind,
  type SourceMesh,
  type SurfaceMaterial,
} from './types';

export interface InputFile {
  name: string;
  data: Uint8Array;
  /** of several models read together: it is another's, or theirs as much as this one's (files/match.ts) */
  of?: 'theirs' | 'shared';
}

type Find = (ref: string, from?: string) => InputFile | undefined;

const TEXTURED_EXT = ['glb', 'gltf', 'obj', 'ply', 'fbx'];
const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'webp', 'bmp'];
export const extOf = (n: string) => n.toLowerCase().split('.').pop() ?? '';
export const isTexturedName = (n: string) => TEXTURED_EXT.includes(extOf(n));
export const stemOf = (n: string) =>
  leaf(n)
    .toLowerCase()
    .replace(/\.\w+$/, '');
export const isSupportedName = (n: string) =>
  extOf(n) === '3mf' ||
  isTexturedName(n) ||
  ['mtl', 'bin', ...IMAGE_EXT].includes(extOf(n));
/** A model that cannot be read without more files. */
export class MissingFilesError extends Error {
  missing: MissingKind[];
  constructor(missing: MissingKind[]) {
    super('Files are missing');
    this.missing = missing;
  }
}

/** `mesh` marked with the kinds of files it lacks and the references that name them. */
function lacking(
  mesh: SourceMesh,
  has: Set<MissingKind>,
  wants: string[],
): SourceMesh {
  if (has.size) {
    mesh.missing = MISSING_KINDS.filter((k) => has.has(k));
    mesh.wants = wants;
  }
  return mesh;
}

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

interface GltfJson {
  meshes?: { primitives: { material?: number }[] }[];
  materials?: {
    pbrMetallicRoughness?: { baseColorTexture?: { index: number } };
  }[];
  textures?: {
    source?: number;
    extensions?: { EXT_texture_webp?: { source: number } };
  }[];
  images?: { uri?: string }[];
}

/** The colour textures of the materials in use that are files not given; no other map is read. */
function lackedImages(
  json: GltfJson,
  bytesOf: (uri: string) => Uint8Array | undefined,
): string[] {
  return (json.meshes ?? []).flatMap((mesh) =>
    mesh.primitives.flatMap((p) => {
      const t =
        json.materials?.[p.material ?? -1]?.pbrMetallicRoughness
          ?.baseColorTexture;
      const tex = t && json.textures?.[t.index];
      const uri =
        tex &&
        json.images?.[
          tex.extensions?.EXT_texture_webp?.source ?? tex.source ?? -1
        ]?.uri;
      return uri && !/^(data|blob):/.test(uri) && !bytesOf(uri) ? [uri] : [];
    }),
  );
}

async function readGltf(main: InputFile, find: Find): Promise<SourceMesh> {
  const warnings: string[] = [];
  const bytesOf = (uri: string) => find(uri, main.name)?.data;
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
        const bytes = bytesOf(b.uri);
        if (!bytes)
          throw new MissingFilesError(
            lackedImages(json, bytesOf).length ? ['bin', 'images'] : ['bin'],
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
          const f = bytesOf(url);
          if (!f) return onError(new Error('not provided'));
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
  const gltf = await new Promise<{
    scene: THREE.Group;
    parser: { json: GltfJson };
  }>((res, rej) => loader.parse(data, '', res as never, rej));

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
  const images = b.anyUv ? lackedImages(gltf.parser.json, bytesOf) : [];
  return lacking(
    b.finish(isGlb ? 'glb' : 'gltf', 'y', warnings),
    new Set(images.length ? ['images'] : []),
    images,
  );
}

// ---------------------------------------------------------------- OBJ

async function readObj(
  files: InputFile[],
  main: InputFile,
  find: Find,
): Promise<SourceMesh> {
  const warnings: string[] = [];
  const text = new TextDecoder().decode(main.data);
  const mtlName = /^\s*mtllib\s+(.+)$/m.exec(text)?.[1].trim();
  const mtl =
    (mtlName ? find(mtlName, main.name) : undefined) ?? otherMtl(files, main);
  // found by `find` or not, it is one of the files the model uses
  if (mtl) find(mtl.name);
  const lacked: string[] = [];
  type Info = { kd?: number[]; map_kd?: string };
  let infos: Record<string, Info> = {};
  if (mtl)
    infos = (
      new MTLLoader().parse(
        new TextDecoder().decode(mtl.data),
        '',
      ) as unknown as { materialsInfo: Record<string, Info> }
    ).materialsInfo;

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
      const key = file.toLowerCase();
      if (!texByFile.has(key)) {
        const bytes = find(file, mtl!.name)?.data;
        if (!bytes) {
          lacked.push(file);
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
  const has = new Set<MissingKind>();
  // vertex colours stand in for the material colour, and without uv no texture could be drawn either
  if (mtlName && !mtl && /^\s*usemtl\s/m.test(text) && (b.anyUv || !b.anyCol))
    has.add('mtl');
  if (lacked.length && b.anyUv) has.add('images');
  const wants = has.has('mtl') ? [mtlName!, ...lacked] : lacked;
  return lacking(b.finish('obj', 'y', warnings), has, wants);
}

/**
 * An MTL under another name than the OBJ asks for: the one named like the OBJ, then one beside it, then any. Of
 * several models' MTLs, only one that is this model's alone or has its name.
 */
function otherMtl(files: InputFile[], main: InputFile): InputFile | undefined {
  const mtls = files.filter(
    (f) =>
      extOf(f.name) === 'mtl' &&
      (!f.of || (f.of === 'shared' && stemOf(f.name) === stemOf(main.name))),
  );
  const dirOf = (n: string) => parts(n).slice(0, -1).join('/');
  return (
    mtls.find((f) => stemOf(f.name) === stemOf(main.name)) ??
    mtls.find((f) => dirOf(f.name) === dirOf(main.name)) ??
    mtls[0]
  );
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

// ---------------------------------------------------------------- FBX

const FBX_FIX = 'Re-export it as FBX 2013 or newer (binary) or as glTF.';

async function blobBytes(b: Blob): Promise<Uint8Array> {
  if (typeof b.arrayBuffer === 'function')
    return new Uint8Array(await b.arrayBuffer());
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(new Uint8Array(r.result as ArrayBuffer));
    r.onerror = () => rej(r.error);
    r.readAsArrayBuffer(b);
  });
}

/**
 * FBX (binary or ASCII, version 7000+) through three's FBXLoader, loaded on first use so the main bundle stays small.
 * Embedded textures (Video Content) and external ones (matched against the given files, files/match.ts) both go through
 * our own image decoder, so no DOM image loading is needed. Colours: material colours come out of the loader in linear
 * light; FBXLoader converts vertex colours from sRGB to linear too. A diffuse map replaces the material colour (exporters
 * write a 0.8 gray default next to a texture, which would darken every palette colour). Units: UnitScaleFactor is
 * centimetres per file unit (three only stores it in userData), applied so positions end up in millimetres.
 * Skinned meshes use their bind-pose geometry; animations, cameras and lights are ignored.
 */
async function readFbx(main: InputFile, find: Find): Promise<SourceMesh> {
  const warnings: string[] = [];
  const lacked: string[] = [];
  const { FBXLoader } = await import('three/examples/jsm/loaders/FBXLoader.js');

  // Embedded images become blob URLs inside the loader; capture the bytes instead of creating real object URLs.
  const blobs = new Map<string, Blob>();
  type Fail = { file: string; why: string };
  const failed = new Map<THREE.Texture, Fail>();
  const absent = new Map<THREE.Texture, string>();
  const pending: Promise<void>[] = [];
  const texLoader = {
    path: '' as string | undefined,
    setPath(p: string | undefined) {
      this.path = p;
      return this;
    },
    load(url: string): THREE.Texture {
      const t = new THREE.DataTexture(new Uint8Array(0), 1, 1);
      t.flipY = true; // FBX uv v points up, like OBJ
      const embedded = /^(blob|data):/.test(url);
      const file = embedded ? 'embedded image' : url;
      pending.push(
        (async () => {
          try {
            let bytes: Uint8Array | undefined;
            const blob = blobs.get(url);
            if (blob) bytes = await blobBytes(blob);
            else if (url.startsWith('data:'))
              bytes = Uint8Array.from(
                atob(url.slice(url.indexOf(',') + 1)),
                (c) => c.charCodeAt(0),
              );
            else bytes = find(url, main.name)?.data;
            if (!bytes) {
              absent.set(t, url);
              return;
            }
            const img = await decodeImage(bytes, mimeOf(url, sniffMime(bytes)));
            (t as unknown as { image: unknown }).image = {
              data: img.data,
              width: img.w,
              height: img.h,
            };
          } catch (e) {
            failed.set(t, {
              file,
              why: `could not be decoded: ${(e as Error).message}`,
            });
          }
        })(),
      );
      return t;
    },
  };
  const manager = new THREE.LoadingManager();
  manager.addHandler(
    /\.(png|jpe?g|webp|bmp|gif|tga|tiff?)$/i,
    texLoader as never,
  );

  const buf = main.data.buffer.slice(
    main.data.byteOffset,
    main.data.byteOffset + main.data.byteLength,
  ) as ArrayBuffer;
  const urlApi = URL as unknown as {
    createObjectURL?: (b: Blob) => string;
  };
  const origCreate = urlApi.createObjectURL;
  let nBlob = 0;
  urlApi.createObjectURL = (b: Blob) => {
    const u = `blob:p3c-fbx/${nBlob++}`;
    blobs.set(u, b);
    return u;
  };
  let group: THREE.Group;
  try {
    group = new FBXLoader(manager).parse(buf, '');
  } catch (e) {
    const msg = (e as Error).message.replace(/^THREE\.FBXLoader:\s*/, '');
    throw new Error(`This FBX file could not be read (${msg}). ${FBX_FIX}`);
  } finally {
    if (origCreate) urlApi.createObjectURL = origCreate;
    else delete urlApi.createObjectURL;
  }
  await Promise.all(pending);

  const mmPerUnit =
    ((group.userData as { unitScaleFactor?: number }).unitScaleFactor ?? 1) *
    10;
  const unit = new THREE.Matrix4().makeScale(mmPerUnit, mmPerUnit, mmPerUnit);
  group.updateMatrixWorld(true);
  const b = new Builder();
  const matIndex = new Map<THREE.Material, number>();
  const texCache = new Map<THREE.Texture, import('./types').TexData>();
  const matFor = (m: THREE.Material): number => {
    let i = matIndex.get(m);
    if (i !== undefined) return i;
    const pm = m as THREE.MeshPhongMaterial;
    const color = pm.color ?? new THREE.Color(1, 1, 1);
    const sc: SurfaceMaterial = { flat: packSrgb(color), uvChannel: 0 };
    const map = pm.map;
    const img = map?.image as
      { data?: ArrayLike<number>; width: number; height: number } | undefined;
    if (map && img?.data?.length) {
      let td = texCache.get(map);
      if (!td) {
        map.updateMatrix();
        texCache.set(
          map,
          (td = bakeTexture(
            { w: img.width, h: img.height, data: img.data },
            [1, 1, 1],
            {
              flipY: map.flipY,
              wrapS: map.wrapS,
              wrapT: map.wrapT,
              matrix: map.matrix.elements.slice(),
            },
          )),
        );
      }
      sc.tex = td;
    } else if (map && absent.has(map)) lacked.push(absent.get(map)!);
    else if (map) {
      const f = failed.get(map);
      warnings.push(
        f
          ? `texture "${f.file}" for material "${m.name}" ${f.why}; using flat colour`
          : `material "${m.name}": texture could not be found in the FBX file, using flat colour`,
      );
    }
    i = b.materials.length;
    b.materials.push(sc);
    matIndex.set(m, i);
    return i;
  };
  const meshes: THREE.Mesh[] = [];
  group.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && o.visible) meshes.push(o as THREE.Mesh);
  });
  for (const mesh of meshes) {
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const ids = mats.map(matFor);
    b.add(
      mesh.geometry,
      unit.clone().multiply(mesh.matrixWorld),
      (k) => ids[Math.min(k, ids.length - 1)],
      true, // FBXLoader converts vertex colours from sRGB to linear itself
      mats.some((m) => m.vertexColors),
    );
  }
  if (!b.materials.length) b.materials.push({ flat: 0xcccccc, uvChannel: 0 });
  whiteWhereVertexColored(b);
  return lacking(
    b.finish('fbx', 'y', warnings),
    new Set(lacked.length && b.anyUv ? ['images'] : []),
    lacked,
  );
}

/** Read a textured/vertex-colored model from dropped files (main model + sidecars). */
export async function readTexturedFiles(
  files: InputFile[],
): Promise<SourceMesh> {
  const main = files.find((f) => isTexturedName(f.name));
  if (!main)
    throw new Error(
      'No .glb/.gltf/.obj/.ply/.fbx file among the dropped files',
    );
  const e = extOf(main.name);
  const used = new Set([main]);
  const finder = fileFinder(files);
  const find: Find = (ref, from) => {
    const hit = finder(ref, from);
    if (hit) used.add(hit);
    return hit;
  };
  const mesh =
    e === 'glb' || e === 'gltf'
      ? await readGltf(main, find)
      : e === 'obj'
        ? await readObj(files, main, find)
        : e === 'fbx'
          ? await readFbx(main, find)
          : readPly(main);
  if (!mesh.tris.length) throw new Error('Model has no triangles');
  mesh.used = files.flatMap((f, i) => (used.has(f) ? [i] : []));
  return mesh;
}
