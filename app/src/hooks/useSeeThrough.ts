import { useEffect, useMemo, useState } from 'react';
import type { Row } from '../components/PalettePanel';
import { CHECKER_DARK_R } from '../lib/checker';
import { genericShared } from '../lib/genericOptics';
import { recipeSlabOptics } from '../lib/lightmodel/v2/slabTable';
import { FORM_INDEX } from '../lib/seeThrough';
import { partChord, solidSwatch } from '../lib/seeThroughSolid';
import { reachedPercent, sheetOfOptics, tintGetsCloser } from '../lib/sheetOf';
import { deltaE00, hexToLab, type RGB } from '../lib/color';
import type { FilamentSet } from '../lib/filaments';
import { toDisplayHex, toDisplayLin } from '../lib/optimizer';
import { linToHex } from '../lib/color';
import type { OpticsSource } from '../lib/previewOptics';
import type { Model } from '../lib/lightmodel/model';
import type { Group, SeeThroughSlotFn, Transparency } from '../lib/palette';
import {
  FALLBACK_THICKNESS_MM,
  autoThickness,
  cachedSeeThroughColor,
  partLightModel,
  printsSolid,
  resolveSeeThroughSlot,
  seeThroughColor,
  seeThroughFilaments,
} from '../lib/seeThrough';
import { BACK_K, BACK_W } from '../lib/lightmodel/v2/opacity';
import { DEFAULT_SCENE_R } from '../lib/lightmodel/v2/transparent';
import type { LoadedModel, Recipe } from '../lib/types';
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
  recipes?: Record<number, Recipe>;
  fset: FilamentSet;
  /** the light-model optics a calibrated or estimated set previews with */
  optics: unknown;
  /** whether a calibration is active (the part colour is then computed with the optics) */
  calActive: boolean;
  seeFn: SeeThroughSlotFn;
}

/** Reflectance of each background on the predictions' scale, where 0.85 (BACK_W) shows as white. */
const BEHIND_R = {
  white: BACK_W,
  black: BACK_K,
  scene: DEFAULT_SCENE_R,
  backlit: 0,
} as const;

/**
 * The thicknesses a see-through group shows with, each with the colour ids it holds for: 'auto' is measured object by
 * object (a see-through colour id belongs to one object, `ownSeeThrough`).
 */
function thicknesses(
  objects: SeeThroughInput['objects'],
  ids: readonly number[],
  set: number | 'auto' | undefined,
): { ids: readonly number[]; mm: number; chord?: number }[] {
  const found = objects.flatMap((o) => {
    const members = localIds(o.colours, ids);
    return members.length
      ? [
          {
            ids: members.map((e) => o.colours[e]),
            mm:
              typeof set === 'number'
                ? set
                : (autoThickness(o.model, members)?.mm ??
                  FALLBACK_THICKNESS_MM),
            chord: partChord(o.model, members),
          },
        ]
      : [];
  });
  return found.length
    ? found
    : [{ ids, mm: typeof set === 'number' ? set : FALLBACK_THICKNESS_MM }];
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
    recipes,
    fset,
    optics,
    calActive,
    seeFn,
  } = i;
  const [tick, setTick] = useState(0);
  const data = useMemo(() => {
    const out = new Map<number, NonNullable<Row['seeThrough']>>();
    const pending: (() => void)[] = [];
    const lins: Record<number, RGB> = {};
    if (!objects.length || stale) return { out, pending, lins };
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
      const sheet = optics
        ? sheetOfOptics(optics as OpticsSource, fset.filaments)
        : undefined;
      if (t.percent !== undefined) {
        // matched by percentage: the mix in the palette is the one that prints
        const recipe = recipes?.[g.id];
        const printed = printsSolid(t, g.target, recipe, fset.filaments);
        const slot =
          printed && sheet
            ? recipe!.slots.find((s) => candidates.some((c) => c.slot === s))
            : undefined;
        const found = thicknesses(objects, g.members, t.thicknessMm);
        found.forEach(({ ids, mm, chord }, k) => {
          let shown: { hex: string; dark: string; lin: RGB } | undefined;
          // a part that takes an opaque mix still says what that reaches
          const reached =
            sheet && recipe && candidates.length
              ? reachedPercent(sheet(recipe, mm, chord ?? 0))
              : 0;
          if (slot !== undefined) {
            const pair = sheet!(recipe!, mm, chord ?? 0);
            const dark = sheetOfOptics(
              optics as OpticsSource,
              fset.filaments,
              CHECKER_DARK_R,
            )(recipe!, mm, chord ?? 0).white;
            shown = {
              lin: pair.white,
              hex: linToHex(pair.white),
              dark: linToHex(dark),
            };
            for (const id of ids) lins[id] = pair.white;
          }
          if (k === 0)
            out.set(g.id, {
              candidates,
              slot,
              thicknessMm: mm,
              auto: typeof t.thicknessMm !== 'number',
              wish: t.percent!,
              reached,
              tintHelps:
                slot !== undefined &&
                tintGetsCloser(
                  g.target,
                  t.percent!,
                  mm,
                  chord ?? 0,
                  sheet!(recipe!, mm, chord ?? 0),
                ),
              ...(shown
                ? {
                    hex: shown.hex,
                    dark: shown.dark,
                    de: deltaE00(hexToLab(g.target), hexToLab(shown.hex)),
                  }
                : {}),
            });
        });
        continue;
      }
      const slot = resolveSeeThroughSlot(t, g.target, fset.filaments);
      if (slot === undefined) {
        // the percentage a setting saved before it stands for, when nothing can print it
        out.set(g.id, { candidates, wish: 100, reached: 0 });
        continue;
      }
      const auto = typeof t.thicknessMm !== 'number';
      const fil = fset.filaments.find((f) => f.slot === slot);
      const recipe = seeFn(t, g.target);
      const mixed =
        typeof recipe === 'object' && recipe.slots.length > 1
          ? recipe
          : undefined;
      const mix = mixed && { recipe: mixed, filaments: fset.filaments };
      // the part's recipe in the light the peeled view draws it with
      let solid: ReturnType<typeof recipeSlabOptics> | undefined;
      if (typeof recipe === 'object' && optics)
        try {
          solid = recipeSlabOptics(
            recipe,
            optics as OpticsSource,
            fset.filaments,
            genericShared().ri,
          );
        } catch {
          solid = undefined; // not covered by the optics: the swatch as before
        }
      thicknesses(objects, g.members, t.thicknessMm).forEach(
        ({ ids, mm, chord }, k) => {
          const ruled = (behind: number) => {
            // the sheet table holds the refracting surface only
            if (solid?.n !== FORM_INDEX || !chord || t.background === 'backlit')
              return undefined;
            const lin = solidSwatch(solid, mm, chord, behind).map((v) =>
              Math.min(1, Math.max(0, v)),
            ) as RGB;
            return { lin, hex: linToHex(lin), thicknessMm: mm };
          };
          const c =
            ruled(BEHIND_R[t.background ?? 'white']) ??
            cachedSeeThroughColor(t, mm, fil, lightModel, mix);
          if (!c)
            pending.push(
              () => void seeThroughColor(t, mm, fil, lightModel, mix),
            );
          const shown = c && shownSeeThrough(c, t.background);
          // the row's dark squares: the same part over the checker's dark tone (none when lit from behind)
          let dark: string | undefined;
          if (k === 0 && t.background !== 'backlit') {
            const over = { ...t, background: 'scene' as const };
            const d =
              ruled(CHECKER_DARK_R) ??
              cachedSeeThroughColor(
                over,
                mm,
                fil,
                lightModel,
                mix,
                CHECKER_DARK_R,
              );
            if (d) dark = shownSeeThrough(d, over.background).hex;
            else
              pending.push(
                () =>
                  void seeThroughColor(
                    over,
                    mm,
                    fil,
                    lightModel,
                    mix,
                    undefined,
                    CHECKER_DARK_R,
                  ),
              );
          }
          if (shown) for (const id of ids) lins[id] = shown.lin;
          // the row shows the first object's
          if (k === 0) {
            const reached =
              sheet && typeof recipe === 'object'
                ? reachedPercent(sheet(recipe, mm, chord ?? 0))
                : 0;
            out.set(g.id, {
              candidates,
              slot,
              thicknessMm: mm,
              auto,
              wish: reached,
              reached,
              ...(c
                ? { de: deltaE00(hexToLab(g.target), hexToLab(c.hex)) }
                : {}),
              ...shown,
              ...(dark ? { dark } : {}),
            });
          }
        },
      );
    }
    return { out, pending, lins };
    // `tick` is read by nothing: it only asks for the colours that were computed since to be read again
  }, [
    objects,
    groups,
    transparency,
    recipes,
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
  const seeColors = useMemo(
    () => (Object.keys(data.lins).length ? data.lins : undefined),
    [data],
  );
  const seeExtruders = useMemo(
    () =>
      groups
        .filter((g) => {
          const t = transparency?.[g.id];
          return (
            !stale &&
            !!objects.length &&
            !!t &&
            printsSolid(t, g.target, recipes?.[g.id], fset.filaments)
          );
        })
        .flatMap((g) => g.members),
    [objects, stale, groups, transparency, recipes, fset],
  );
  return { seeInfo, seeColors, seeExtruders };
}
