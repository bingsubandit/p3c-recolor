import { useEffect, useMemo, useState } from 'react';
import type { Row } from '../components/PalettePanel';
import type { RGB } from '../lib/color';
import type { FilamentSet } from '../lib/filaments';
import { toDisplayHex, toDisplayLin } from '../lib/optimizer';
import type { Model } from '../lib/lightmodel/model';
import type { Group, SeeThroughSlotFn, Transparency } from '../lib/palette';
import {
  FALLBACK_THICKNESS_MM,
  autoThickness,
  cachedSeeThroughColor,
  partLightModel,
  resolveSeeThroughSlot,
  seeThroughColor,
  seeThroughFilaments,
  seeThroughMixOptions,
} from '../lib/seeThrough';
import type { LoadedModel } from '../lib/types';
import { localIds, type ColourMap } from '../lib/scene/scene';

/** Over a lit board or scene the colour is shown white-relative like every print colour; backlit it is not. */
export const shownSeeThrough = (
  c: { lin: RGB; hex: string },
  background: Transparency['background'],
) =>
  background === 'backlit'
    ? { hex: c.hex, lin: c.lin }
    : { hex: toDisplayHex(c.lin), lin: toDisplayLin(c.lin) };

export interface SeeThroughInput {
  /** the plate's objects, as loaded; group members are colour ids (lib/scene/scene.ts) */
  objects: readonly { model: LoadedModel; colours: ColourMap }[];
  /** the palette's recipes belong to another table: nothing is computed */
  stale: boolean;
  groups: Group[];
  transparency: Record<number, Transparency> | undefined;
  fset: FilamentSet;
  /** the light-model optics a calibrated or estimated set previews with */
  optics: unknown;
  /** whether a calibration is active (the part colour is then computed with the optics) */
  calActive: boolean;
  seeFn: SeeThroughSlotFn;
}

/** 'auto' thickness of a colour: measured on the first object that has it. */
function plateThickness(
  objects: SeeThroughInput['objects'],
  ids: readonly number[],
): number | undefined {
  for (const o of objects) {
    const members = localIds(o.colours, ids);
    if (members.length) return autoThickness(o.model, members)?.mm;
  }
  return undefined;
}

/**
 * See-through groups: the slot, thickness and estimated colour of each (undefined slot = stays opaque). The
 * colour is a Monte Carlo estimate (up to a few hundred ms for a thick clear part): it is computed one at a
 * time after the paint and read from the cache; until then `hex` is undefined.
 */
export function useSeeThrough(i: SeeThroughInput): {
  seeInfo: Map<number, NonNullable<Row['seeThrough']>>;
  /** linear colour of every extruder of a see-through group whose colour is known; undefined with none */
  seeColors: Record<number, RGB> | undefined;
  /** every extruder of a group that prints in a see-through slot */
  seeExtruders: number[];
} {
  const {
    objects,
    stale,
    groups,
    transparency,
    fset,
    optics,
    calActive,
    seeFn,
  } = i;
  const [tick, setTick] = useState(0);
  const data = useMemo(() => {
    const out = new Map<number, NonNullable<Row['seeThrough']>>();
    const pending: (() => void)[] = [];
    if (!objects.length || stale) return { out, pending };
    // the slot's filament in the active light model is the material of the part. The model is the calibration or the
    // set's published estimate (the mix path's model); while the estimate runs there is none and the group's tint
    // prior shows, as the provisional preview. Never the synchronous composeModel fallback.
    const lightModel = partLightModel(calActive, () => optics as Model);
    const candidates = seeThroughFilaments(fset.filaments).map((f) => ({
      slot: f.slot,
      name: f.name,
    }));
    for (const g of groups) {
      const t = transparency?.[g.id];
      if (!t) continue;
      const slot = resolveSeeThroughSlot(t, fset.filaments);
      if (slot === undefined) {
        out.set(g.id, { candidates });
        continue;
      }
      const auto = typeof t.thicknessMm !== 'number';
      const mm = auto
        ? (plateThickness(objects, g.members) ?? FALLBACK_THICKNESS_MM)
        : (t.thicknessMm as number);
      const fil = fset.filaments.find((f) => f.slot === slot);
      const recipe = seeFn(t);
      const mixed =
        typeof recipe === 'object' && recipe.slots.length > 1
          ? recipe
          : undefined;
      const mix = mixed && { recipe: mixed, filaments: fset.filaments };
      const c = cachedSeeThroughColor(t, mm, fil, lightModel, mix);
      if (!c)
        pending.push(() => void seeThroughColor(t, mm, fil, lightModel, mix));
      out.set(g.id, {
        candidates,
        slot,
        mixes: seeThroughMixOptions(slot, fset.filaments),
        mix: mixed && t.mix,
        thicknessMm: mm,
        auto,
        ...(c && shownSeeThrough(c, t.background)),
      });
    }
    return { out, pending };
    // `tick` is read by nothing: it only asks for the colours that were computed since to be read again
  }, [
    objects,
    groups,
    transparency,
    fset,
    stale,
    tick,
    optics,
    calActive,
    seeFn,
  ]);
  useEffect(() => {
    if (!data.pending.length) return;
    const h = setTimeout(() => {
      data.pending[0]();
      setTick((n) => n + 1);
    }, 30);
    return () => clearTimeout(h);
  }, [data]);
  const seeInfo = data.out;
  const seeColors = useMemo(() => {
    const out: Record<number, RGB> = {};
    for (const g of groups) {
      const lin = seeInfo.get(g.id)?.lin;
      if (lin) for (const e of g.members) out[e] = lin;
    }
    return Object.keys(out).length ? out : undefined;
  }, [groups, seeInfo]);
  const seeExtruders = useMemo(
    () =>
      groups
        .filter((g) => seeInfo.get(g.id)?.slot !== undefined)
        .flatMap((g) => g.members),
    [groups, seeInfo],
  );
  return { seeInfo, seeColors, seeExtruders };
}
