// One object of the plate in the viewer's scene: its mesh, colour table and materials. Draws no DOM.
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { hexToLin, type RGB } from '../lib/color';
import {
  predictedLinPainted,
  predictedLinRegular,
  predictedLinUnder,
  toDisplayLin,
  fromDisplayLin,
  recipeKey,
} from '../lib/optimizer';
import {
  previewOptics,
  transmissiveParams,
  type OpticsSource,
} from '../lib/previewOptics';
import { ROT_IDENT, T_IDENT } from '../lib/orientation';
import { idealRow } from '../lib/idealPane';
import { regionExtruders } from '../lib/orient/job';
import { PAINT_SLICES } from '../lib/topFaceRule';
import type { LoadedModel } from '../lib/types';
import { peelWanted, type PeelSetup } from '../lib/peelSetup';
import { createPaint, LUT_ROWS, LUT_STEPS } from './viewerPaint';
import {
  disposePeelGeometry,
  peelGeometry,
  usePeelRows,
} from './usePeelObject';
import type { PeelObject } from './viewerPeel';
import type { ViewMode, ViewObject } from './Viewer';

/** What an object has in the scene. */
export interface SceneMesh {
  id: number;
  mesh: THREE.Mesh;
  /** bounding sphere and lowest z as the object lies */
  bs: THREE.Sphere;
  zMin: number;
  model: LoadedModel;
  /** where the mesh lies: the 3MF transform */
  t: number[];
  /** the outline of the selected see-through part, drawn over the picture */
  mark?: THREE.LineSegments;
  /** the see-through triangles, while the view peels them (?peel) */
  peel?: PeelObject;
}

/** The viewer's scene, as its objects see it. */
export interface World {
  scene: THREE.Scene;
  /** by object id */
  meshes: Map<number, SceneMesh>;
  render: () => void;
}

/** The sphere around all of them; null with none. */
export function unionOf(meshes: Iterable<SceneMesh>): THREE.Sphere | null {
  let out: THREE.Sphere | null = null;
  for (const m of meshes) out = out ? out.union(m.bs) : m.bs.clone();
  return out;
}

/** The 3MF transform (12 numbers, row-vector convention) as a three.js matrix. */
const matrixOf = (t: readonly number[], m: THREE.Matrix4) =>
  m.set(
    ...([t[0], t[3], t[6], t[9], t[1], t[4], t[7], t[10]] as const),
    ...([t[2], t[5], t[8], t[11], 0, 0, 0, 1] as const),
  );

/** Put the mesh at `t`, turned further by `turn` about `centre` (a ring being dragged). */
export function place(
  mesh: THREE.Mesh,
  t: readonly number[],
  turn?: THREE.Quaternion,
  centre?: THREE.Vector3,
) {
  matrixOf(t, mesh.matrix);
  if (turn && centre) {
    const shift = centre.clone().sub(centre.clone().applyQuaternion(turn));
    mesh.matrix.premultiply(
      new THREE.Matrix4().makeRotationFromQuaternion(turn).setPosition(shift),
    );
  }
  mesh.matrixWorldNeedsUpdate = true;
  mesh.updateMatrixWorld();
}

/** Linear colour of the viewer background, used to fade out the regions that are not highlighted. */
export const FADE_TO: [number, number, number] = [0.88, 0.87, 0.84];
export const FADE = 0.7;
const EMPTY: number[] = [];
const NO_OFFSET: readonly [number, number] = [0, 0];

/**
 * three.js multiplies the transmitted light by the diffuse colour as well as by the attenuation colour.
 * Here the attenuation colour already carries the hue, and the body colour belongs only to the
 * (1 - transmission) diffuse share, so the transmitted term is computed with a white diffuse colour.
 */
function noBodyTint(m: THREE.MeshPhysicalMaterial) {
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace(
      '#include <transmission_fragment>',
      THREE.ShaderChunk.transmission_fragment.replace(
        'material.diffuseContribution,',
        'vec3( 1.0 ),',
      ),
    );
  };
  m.customProgramCacheKey = () => 'p3c-transmission-white';
}

interface Props {
  world: World;
  object: ViewObject;
  mode: ViewMode;
  optics?: OpticsSource;
  transparency: boolean;
  /** ?peel: see-through rows are peeled instead of drawn through three.js transmission */
  peel?: PeelSetup;
  /** whether this object draws something see-through */
  onSeeThrough: (id: number, on: boolean) => void;
}

export function ViewerObject({
  world,
  object,
  mode,
  optics,
  transparency,
  peel,
  onSeeThrough,
}: Props) {
  const {
    frame,
    assignments,
    seeThrough,
    hidden = EMPTY,
    highlight: chosen = null,
    outline,
    slices,
    solid: printedSolid = EMPTY,
    wanted,
    targets,
    shownTargets,
  } = object;
  const { id, base, prepared, pose, result } = frame;

  // one paint and opaque material for as long as this place in the list is used. Made while rendering, so that
  // the mesh is in the scene before the viewer's own effects look for it (a disposed material can be used again)
  const [surface] = useState(() => {
    const opaque = new THREE.MeshLambertMaterial({
      vertexColors: true,
      // inverted faces (bad winding in OBJ/PLY) are shaded from the viewer's side instead of vanishing
      side: THREE.DoubleSide,
    });
    const paint = createPaint();
    paint.apply(opaque);
    return { paint, opaque };
  });
  useEffect(
    () => () => {
      surface.opaque.dispose();
      surface.paint.dispose();
    },
    [surface],
  );

  const sc = useMemo((): SceneMesh => {
    const geo = new THREE.BufferGeometry();
    const corners = base.positions.length / 3;
    geo.setAttribute('position', new THREE.BufferAttribute(base.positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(prepared.normals, 3));
    geo.setAttribute('aRegion', new THREE.BufferAttribute(prepared.region, 1));
    geo.setAttribute(
      'aFace',
      new THREE.BufferAttribute(prepared.faces, 4, true),
    );
    geo.setAttribute(
      'aTop',
      new THREE.BufferAttribute(new Uint8Array(corners), 1),
    );
    // in the model's own frame: the mesh matrix turns it
    const { center, radius } = prepared.bounds;
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(...center), radius);
    const mesh = new THREE.Mesh(geo, surface.opaque);
    mesh.matrixAutoUpdate = false;
    return {
      id,
      mesh,
      bs: geo.boundingSphere.clone(),
      zMin: prepared.bounds.zMin,
      model: base,
      t: T_IDENT,
    };
  }, [surface, base, prepared, id]);

  useEffect(() => {
    world.scene.add(sc.mesh);
    world.meshes.set(sc.id, sc);
    return () => {
      world.scene.remove(sc.mesh);
      sc.mesh.geometry.dispose();
      world.meshes.delete(sc.id);
    };
  }, [world, sc]);

  // where the model lies: the mesh's matrix follows it
  const [dx, dy] = object.offset ?? NO_OFFSET;
  useEffect(() => {
    const t = dx || dy ? [...pose.t] : pose.t;
    if (t !== pose.t) {
      (t as number[])[9] += dx;
      (t as number[])[10] += dy;
    }
    sc.t = t;
    const [x, y, z] = pose.bounds.center;
    sc.bs.center.set(x + dx, y + dy, z);
    sc.bs.radius = pose.bounds.radius;
    sc.zMin = pose.bounds.zMin;
    place(sc.mesh, t);
    world.render();
  }, [world, sc, pose.t, dx, dy]);

  // the finished orientation: the faces in the top recipe and the angle of every corner to the bed
  useEffect(() => {
    const r = result?.rot ?? ROT_IDENT;
    surface.paint.uniforms.uUp.value.set(r[2], r[5], r[8]);
    const top = sc.mesh.geometry.getAttribute('aTop') as THREE.BufferAttribute;
    if (result) {
      top.array = result.cornerTop;
    } else (top.array as Uint8Array).fill(0);
    top.needsUpdate = true;
    world.render();
  }, [world, sc, result]);

  // the Model view peels the parts wanted see-through, drawn as ideal panes; the printed view what prints so
  const ideal = mode !== 'predicted';
  const wants = transparency && Object.keys(wanted ?? {}).length > 0;
  const solid = ideal ? Object.keys(wanted ?? {}).map(Number) : printedSolid;
  const peeling =
    !!peel &&
    transparency &&
    (ideal ? wants : peelWanted(peel.filaments, assignments, solid));
  const printed = usePeelRows(
    peeling && !ideal ? peel : undefined,
    assignments,
    optics,
    seeThrough,
    solid,
  );
  const wantedRows = useMemo(
    () =>
      peeling && ideal
        ? new Map(
            Object.entries(wanted!).map(([e, w]) => [
              +e,
              idealRow(fromDisplayLin(w.lin), w.percent, w.mm, peel.print.wall),
            ]),
          )
        : undefined,
    [peeling, ideal, peel, wanted && JSON.stringify(wanted)],
  );
  const rows = ideal ? wantedRows : printed;
  // the see-through extruders in the order of their rows, and the tables: the triangles are listed anew only when
  // these change
  const peelKey = rows ? [...rows.keys()].join() : '';
  const peelRows = useRef<PeelObject['rows']>([]);

  // Materials per region: translucent recipes get a transmissive material (own geometry group, the
  // triangles are listed through an index buffer so the colour attribute keeps its order); all other
  // regions stay on the single cheap Lambert material with no groups.
  useEffect(
    () => {
      const { mesh, model } = sc;
      const { opaque } = surface;
      const geo = mesh.geometry;
      const fallback = model.usedExtruders[0] ?? 1;
      const mats: THREE.Material[] = [opaque];
      const matOf = new Map<number, number>();
      const hide = new Set(hidden);
      const wantTrans =
        !peeling && !!optics && transparency && mode === 'predicted';
      for (const a of wantTrans ? assignments : []) {
        if (seeThrough?.[a.sourceExtruder]) continue;
        let o;
        try {
          o = previewOptics(a.recipe, optics!);
        } catch {
          continue; // recipe not covered by the optics: stay opaque
        }
        if (!o.translucent) continue;
        const p = transmissiveParams(o);
        mats.push(
          new THREE.MeshPhysicalMaterial({
            vertexColors: true,
            transmission: p.transmission,
            thickness: p.thickness,
            attenuationColor: new THREE.Color().setRGB(
              ...p.attenuationColor,
              THREE.LinearSRGBColorSpace,
            ),
            attenuationDistance: p.attenuationDistance,
            roughness: p.roughness,
            // matte like the opaque material: no headlight highlight, so see-through parts keep the same lighting
            specularIntensity: 0,
            ior: p.ior,
            side: THREE.DoubleSide,
          }),
        );
        noBodyTint(mats[mats.length - 1] as THREE.MeshPhysicalMaterial);
        surface.paint.apply(mats[mats.length - 1]);
        matOf.set(a.sourceExtruder, mats.length - 1);
      }
      // peeled rows: drawn by the peel, still picked. Until it can draw them, and only then, a stand-in like the
      // opaque material does
      const rowOf = new Map<number, number>();
      let stand: THREE.Material | undefined;
      if (rows?.size) {
        stand = opaque.clone();
        surface.paint.apply(stand);
        mats.push(stand);
        for (const e of rows.keys()) {
          rowOf.set(e, rowOf.size);
          matOf.set(e, mats.length - 1);
        }
      }
      if (matOf.size || hide.size || wants) {
        const states = model.states;
        const n = states.length;
        const mi = new Uint8Array(n);
        const counts = new Array<number>(mats.length).fill(0);
        for (let i = 0; i < n; i++) {
          const e = states[i] || fallback;
          mi[i] = matOf.get(e) ?? 0;
          if (!hide.has(e)) counts[mi[i]]++;
        }
        const start = new Array<number>(mats.length).fill(0);
        for (let k = 1; k < mats.length; k++)
          start[k] = start[k - 1] + counts[k - 1];
        const next = [...start];
        const index = new Uint32Array(
          (start[mats.length - 1] + counts[mats.length - 1]) * 3,
        );
        for (let i = 0; i < n; i++) {
          if (hide.has(states[i] || fallback)) continue;
          const o = next[mi[i]]++ * 3;
          index[o] = i * 3;
          index[o + 1] = i * 3 + 1;
          index[o + 2] = i * 3 + 2;
        }
        geo.setIndex(new THREE.BufferAttribute(index, 1));
        geo.clearGroups();
        mats.forEach((_, k) => {
          if (counts[k]) geo.addGroup(start[k] * 3, counts[k] * 3, k);
        });
        if (matOf.size) mesh.material = mats;
        onSeeThrough(id, matOf.size > 0 || wants);
      }
      // what an opaque colour gives back, for the light inside a part it is printed onto
      const of = new Map(assignments.map((a) => [a.sourceExtruder, a]));
      const found = peelGeometry(mesh, model, rowOf, hide, solid, (e) => {
        const a = of.get(e);
        return mode === 'predicted' && a
          ? predictedLinRegular(a.recipe, 0)
          : fromDisplayLin(
              hexToLin(targets?.[e] ?? model.sourcePalette[e - 1] ?? '#cccccc'),
            );
      });
      if (found) sc.peel = { ...found, rows: peelRows.current, stand };
      world.render();
      return () => {
        if (sc.peel) disposePeelGeometry(sc.peel.geometry);
        sc.peel = undefined;
        geo.setIndex(null);
        geo.clearGroups();
        mesh.material = opaque;
        for (const m of mats) if (m !== opaque) m.dispose();
        onSeeThrough(id, false);
        world.render();
      };
    },
    [
      world,
      sc,
      mode,
      assignments,
      optics,
      transparency,
      hidden,
      seeThrough,
      peeling,
      peelKey,
      solid.join(),
      wants,
      // the committed colours only: a colour being dragged does not list the triangles anew
      peeling && ideal ? targets : undefined,
    ],
  );

  // A selected part that shows through (printed or wanted) has no colour of its own to stand out by, and fading the
  // others turns the picture pale: its edges are drawn instead and nothing fades, peeled or not.
  const marked = transparency && !!outline;
  const highlight = marked ? null : chosen;
  const markKey = marked ? outline.join() : '';
  useEffect(() => {
    if (!markKey) return;
    const { mesh, model } = sc;
    const own = new Set(markKey.split(',').map(Number));
    const unseen = new Set(hidden);
    const fallback = model.usedExtruders[0] ?? 1;
    const all = mesh.geometry.getAttribute('position').array;
    const picked: number[] = [];
    for (let i = 0; i < model.states.length; i++) {
      const e = model.states[i] || fallback;
      if (own.has(e) && !unseen.has(e))
        picked.push(...all.slice(i * 9, i * 9 + 9));
    }
    if (!picked.length) return;
    const faces = new THREE.BufferGeometry();
    faces.setAttribute('position', new THREE.Float32BufferAttribute(picked, 3));
    const lines = new THREE.LineSegments(
      new THREE.EdgesGeometry(faces, 30),
      new THREE.LineBasicMaterial({
        color:
          getComputedStyle(document.documentElement)
            .getPropertyValue('--accent-base')
            .trim() || '#bf3199',
        depthTest: false,
      }),
    );
    faces.dispose();
    lines.raycast = () => {};
    lines.renderOrder = 1;
    mesh.add(lines);
    sc.mark = lines;
    world.render();
    return () => {
      mesh.remove(lines);
      lines.geometry.dispose();
      lines.material.dispose();
      sc.mark = undefined;
      world.render();
    };
  }, [world, sc, markKey, hidden, result]);

  // the peeled rows' tables, and which of them a highlighted row fades
  useEffect(() => {
    if (!rows) return;
    const dim = highlight ? new Set(highlight) : null;
    peelRows.current = [...rows].map(([e, row]) => ({
      ...row,
      dim: !!dim && !dim.has(e),
    }));
    if (sc.peel) sc.peel = { ...sc.peel, rows: peelRows.current };
    world.render();
  }, [world, sc, rows, highlight]);

  // the colour of each mix at every surface angle: kept while only a flat colour (see-through, a drag) changes
  const mixLuts = useMemo(() => {
    const sliceLuts = new Map<number, Float32Array[]>();
    const lutRegular = new Map<number, Float32Array>();
    const lutUnder = new Map<number, Float32Array>();
    if (mode !== 'predicted') return { sliceLuts, lutRegular, lutUnder };
    const of = new Map(assignments.map((a) => [a.sourceExtruder, a]));
    const lutOf = (colour: (angle: number) => RGB) => {
      const t = new Float32Array(LUT_STEPS * 3);
      for (let k = 0; k < LUT_STEPS; k++) t.set(toDisplayLin(colour(k)), k * 3);
      return t;
    };
    const painted = new Map<string, Float32Array>();
    for (const e of regionExtruders(base.usedExtruders)) {
      const a = of.get(e);
      if (!a) continue;
      const regular = lutOf((k) => predictedLinRegular(a.recipe, k));
      lutRegular.set(e, regular);
      lutUnder.set(
        e,
        lutOf((k) => predictedLinUnder(a.recipe, k)),
      );
      // the mix the export paints on each slice's faces (slices of a band share it); without one, the wall recipe
      sliceLuts.set(
        e,
        Array.from({ length: PAINT_SLICES }, (_, b) => {
          const mix = slices?.[b]?.[e];
          if (!mix) return regular;
          const key = recipeKey(mix);
          let lut = painted.get(key);
          if (!lut) {
            lut = lutOf((k) => predictedLinPainted(mix, k));
            painted.set(key, lut);
          }
          return lut;
        }),
      );
    }
    return { sliceLuts, lutRegular, lutUnder };
  }, [base, mode, assignments, slices]);

  // the colour table the shader reads: one row per region for top, regular and downward faces
  useEffect(() => {
    const regions = regionExtruders(base.usedExtruders);
    const table = new Float32Array(regions.length * LUT_ROWS * LUT_STEPS * 4);
    const dim = highlight ? new Set(highlight) : null;
    regions.forEach((e, region) => {
      const col = hexToLin(
        (mode === 'predicted' ? undefined : shownTargets?.[e]) ??
          base.sourcePalette[e - 1] ??
          '#cccccc',
      );
      const flat = mode === 'predicted' ? seeThrough?.[e] : undefined;
      const regular = mixLuts.lutRegular.get(e);
      // a downward face, a thin roof or a colour without a mix of its slice shows the wall recipe
      // (the rows of viewerPaint.ts)
      const rows = [
        ...(mixLuts.sliceLuts.get(e) ??
          new Array<Float32Array | undefined>(PAINT_SLICES)),
        regular,
        mixLuts.lutUnder.get(e) ?? regular,
      ];
      rows.forEach((lut, row) => {
        for (let k = 0; k < LUT_STEPS; k++) {
          const o = ((region * LUT_ROWS + row) * LUT_STEPS + k) * 4;
          for (let ch = 0; ch < 3; ch++) {
            const v = flat
              ? flat[ch]
              : mode === 'predicted' && lut
                ? lut[k * 3 + ch]
                : col[ch];
            table[o + ch] =
              dim && !dim.has(e) ? v * (1 - FADE) + FADE_TO[ch] * FADE : v;
          }
        }
      });
    });
    surface.paint.setTable(table);
    world.render();
  }, [
    world,
    surface,
    base,
    mode,
    mixLuts,
    highlight,
    seeThrough,
    shownTargets,
  ]);

  return null;
}
