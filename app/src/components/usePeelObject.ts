// What one object hands the peeled view: which of its rows are see-through, their wall tables, and the triangles.
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import type { RGB } from '../lib/color';
import { genericShared } from '../lib/genericOptics';
import { recipeSlabOptics, slabLookup } from '../lib/lightmodel/v2/slabTable';
import {
  cachedLightRow,
  loadLightRow,
} from '../lib/lightmodel/v2/slabTableRun';
import type { LightRow } from '../lib/peelLight';
import { shellGrounds } from '../lib/peelGround';
import { shellsOf } from '../lib/peelParts';
import type { PeelSetup } from '../lib/peelSetup';
import { MIN_TRANSMITTANCE, type OpticsSource } from '../lib/previewOptics';
import type { ColorAssignment, LoadedModel } from '../lib/types';
import { PEEL_MAX_PARTS, PEEL_MAX_ROWS, type PeelObject } from './viewerPeel';

const mean = (v: ArrayLike<number>) => (v[0] + v[1] + v[2]) / 3;

/**
 * The see-through rows by source extruder, once their tables are there (until then they stay opaque). A row is
 * see-through when its wall passes MIN_TRANSMITTANCE of the light, the rule of the view without peeling, here read
 * from the table; a see-through part (`solid`) always is. A part shown as a flat colour only is not.
 */
export function usePeelRows(
  peel: PeelSetup | undefined,
  assignments: readonly ColorAssignment[],
  optics: OpticsSource | undefined,
  flat: Record<number, unknown> | undefined,
  solid: readonly number[],
): ReadonlyMap<number, LightRow> | undefined {
  const [loaded, setLoaded] = useState(0);
  // by value: the list is made anew at every render
  const solidKey = solid.join();
  const wanted = useMemo(() => {
    if (!peel || !optics) return [];
    return assignments.flatMap((a) => {
      const e = a.sourceExtruder;
      const whole = solid.includes(e);
      if (flat?.[e] && !whole) return [];
      let o;
      try {
        o = recipeSlabOptics(
          a.recipe,
          optics,
          peel.filaments,
          genericShared().ri,
        );
      } catch {
        return []; // recipe not covered by the optics: stay opaque
      }
      const mua = o.mut.map((m, c) => m * (1 - o.alb[c])) as RGB;
      // without scattering a wall passes at least as much as with it: spares the tables of opaque mixes
      const most = mean(mua.map((m) => Math.exp(-m * peel.print.wall)));
      if (!whole && most < MIN_TRANSMITTANCE) return [];
      return [{ e, o, whole }];
    });
  }, [peel, assignments, optics, flat, solidKey]);
  useEffect(() => {
    let gone = false;
    const wall = peel?.print.wall ?? 0;
    for (const w of wanted)
      if (!cachedLightRow(w.o, wall))
        void loadLightRow(w.o, wall).then(() => {
          if (!gone) setLoaded((n) => n + 1);
        });
    return () => {
      gone = true;
    };
  }, [wanted]);
  const last = useRef<ReadonlyMap<number, LightRow>>(new Map());
  return useMemo(() => {
    if (!peel) return undefined;
    const rows = new Map<number, LightRow>();
    for (const w of wanted) {
      // while a changed mix's table is made, the part keeps the one it was drawn with
      const row =
        cachedLightRow(w.o, peel.print.wall) ?? last.current.get(w.e);
      if (
        row &&
        (w.whole ||
          mean(slabLookup(row.table, peel.print.wall).t) >= MIN_TRANSMITTANCE)
      )
        rows.set(w.e, row);
    }
    last.current = rows;
    return rows;
    // `loaded` is read by nothing: it asks for the tables that came since to be read
  }, [peel, wanted, loaded]);
}

/**
 * The geometry of the see-through triangles (the mesh's own positions and normals) with each corner's shell and row;
 * null when there is nothing to peel. `rowOf`: row index by source extruder.
 */
export function peelGeometry(
  mesh: THREE.Mesh,
  model: LoadedModel,
  rowOf: ReadonlyMap<number, number>,
  hidden: ReadonlySet<number>,
  solid: readonly number[],
  /** reflectance of the opaque colour of an extruder, on the light model's scale */
  opaque: (extruder: number) => RGB,
): Omit<PeelObject, 'rows'> | null {
  if (!rowOf.size) return null;
  const { states } = model;
  const n = states.length;
  const fallback = model.usedExtruders[0] ?? 1;
  const shells = shellsOf(model);
  const whole = new Set(solid);
  const solidShell = new Array<boolean>(shells.closed.length).fill(false);
  const data = new Float32Array(n * 6);
  const index: number[] = [];
  for (let i = 0; i < n; i++) {
    const e = states[i] || fallback;
    const shell = shells.of[i];
    if (whole.has(e)) solidShell[shell] = true;
    const row = rowOf.get(e);
    if (row === undefined || row >= PEEL_MAX_ROWS || hidden.has(e)) continue;
    // past the last number the facing and row leave room for, shells count as open walls
    const part = Math.min(shell, PEEL_MAX_PARTS - 1);
    for (let k = 0; k < 3; k++) {
      data[(i * 3 + k) * 2] = part;
      data[(i * 3 + k) * 2 + 1] = row;
    }
    index.push(i * 3, i * 3 + 1, i * 3 + 2);
  }
  if (!index.length) return null;
  const geometry = new THREE.BufferGeometry();
  for (const name of ['position', 'normal'])
    geometry.setAttribute(name, mesh.geometry.getAttribute(name));
  geometry.setAttribute('aPeel', new THREE.BufferAttribute(data, 2));
  geometry.setIndex(index);
  const grounds = shellGrounds(model, shells, solidShell, (i) => {
    const e = states[i] || fallback;
    return rowOf.has(e) || hidden.has(e) ? null : opaque(e);
  });
  return {
    geometry,
    mesh,
    parts: shells.closed.slice(0, PEEL_MAX_PARTS).map((closed, k) => ({
      // the number that stands for every shell past it cannot pair them
      closed:
        closed &&
        !(k === PEEL_MAX_PARTS - 1 && shells.closed.length > PEEL_MAX_PARTS),
      flip: shells.inward[k],
      solid: solidShell[k],
      ...grounds[k],
    })),
  };
}

/** The shared attributes stay with the mesh: only what this geometry owns is freed. */
export function disposePeelGeometry(g: THREE.BufferGeometry) {
  g.deleteAttribute('position');
  g.deleteAttribute('normal');
  g.dispose();
}
