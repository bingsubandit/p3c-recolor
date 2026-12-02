import { useMemo, useState } from 'react';
import { hexToLin, linToHex } from '../lib/color';
import * as C from '../lib/corrections';
import {
  optimizeColor,
  predictedLin,
  recipeKey,
  recipeText,
  type OptimizerParams,
} from '../lib/optimizer';
import type { Recipe } from '../lib/types';

export interface Row {
  /** Group id (smallest member extruder). */
  id: number;
  members: number[];
  /** Share of surface area, 0..1. */
  area: number;
  target: string;
  recipe: Recipe;
  previewHex: string;
  de: number;
  locked: boolean;
}

export function deNote(de: number): { label: string; cls: string } {
  if (de <= 2) return { label: 'excellent match', cls: 'ok' };
  if (de <= 4) return { label: 'close match', cls: 'good' };
  if (de <= 6) return { label: 'noticeable difference', cls: 'warn' };
  return { label: 'out of reach', cls: 'bad' };
}

function Badge({ de }: { de: number }) {
  const n = deNote(de);
  return (
    <span className={`badge ${n.cls}`} title={n.label}>
      ΔE {de.toFixed(1)} · {n.label}
    </span>
  );
}

interface Props {
  rows: Row[];
  params: OptimizerParams;
  selected: number[];
  onSelect: (id: number) => void;
  onPick: (id: number, recipe: Recipe) => void;
  onTarget: (id: number, hex: string) => void;
  onLock: (id: number) => void;
  onUnmerge: (id: number) => void;
}

export function PalettePanel({
  rows,
  params,
  selected,
  onSelect,
  onPick,
  onTarget,
  onLock,
  onUnmerge,
}: Props) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <div className="palette">
      {rows.map((r) => {
        const key = recipeKey(r.recipe);
        const corrected = C.isCorrected(key);
        return (
          <div key={r.id} className={`row ${open === r.id ? 'open' : ''}`}>
            <div
              className="rowhead"
              onClick={() => setOpen(open === r.id ? null : r.id)}
            >
              <input
                type="checkbox"
                className="sel"
                checked={selected.includes(r.id)}
                title="Select for merge / swap"
                onClick={(e) => e.stopPropagation()}
                onChange={() => onSelect(r.id)}
              />
              <div className="sw-pair">
                <label
                  className="sw big"
                  style={{ background: r.target }}
                  title="Target color (click to edit)"
                  onClick={(e) => e.stopPropagation()}
                >
                  <input
                    type="color"
                    value={r.target}
                    onChange={(e) =>
                      onTarget(r.id, e.target.value.toUpperCase())
                    }
                  />
                </label>
                <span
                  className="sw big"
                  style={{ background: r.previewHex }}
                  title={corrected ? 'Observed print color' : 'Predicted print'}
                />
              </div>
              <div className="rowtext">
                <div className="recipe">
                  <span className="ext">
                    {r.members.map((m) => '#' + m).join(' ')}
                  </span>{' '}
                  {recipeText(r.recipe)}
                </div>
                <div className="badges">
                  <Badge de={r.de} />
                  <span className="share" title="Share of surface area">
                    {fmtPct(r.area)}
                  </span>
                  {corrected && (
                    <span
                      className="badge corr"
                      title="Uses a color you entered after printing"
                    >
                      corrected
                    </span>
                  )}
                  {r.locked && (
                    <span
                      className="badge lock"
                      title="Re-optimize skips this color"
                    >
                      locked
                    </span>
                  )}
                </div>
              </div>
            </div>
            {open === r.id && (
              <>
                <div className="rowtools">
                  <button className="ghost small" onClick={() => onLock(r.id)}>
                    {r.locked ? 'Unlock recipe' : 'Lock recipe'}
                  </button>
                  {r.members.length > 1 && (
                    <button
                      className="ghost small"
                      onClick={() => onUnmerge(r.id)}
                    >
                      Unmerge ({r.members.length})
                    </button>
                  )}
                </div>
                <Adjust recipe={r.recipe} />
                <Alternatives row={r} params={params} onPick={onPick} />
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}

const fmtPct = (a: number) =>
  (a >= 0.1
    ? (a * 100).toFixed(0)
    : a >= 0.001
      ? (a * 100).toFixed(1)
      : '<0.1') + '%';

function Adjust({ recipe }: { recipe: Recipe }) {
  const key = recipeKey(recipe);
  const corrected = C.isCorrected(key);
  const lin = C.getObserved(key) ?? predictedLin(recipe, 90);
  const set = (kind: C.Nudge) => C.setObserved(key, C.nudgeLin(lin, kind));
  return (
    <div className="adjust">
      <div className="adjhead">
        <span className="lab">Adjust to print</span>
        <label
          className="sw"
          style={{ background: linToHex(lin) }}
          title="Pick the color you actually see on the printed strip"
        >
          <input
            type="color"
            value={linToHex(lin).toLowerCase()}
            onChange={(e) => C.setObserved(key, hexToLin(e.target.value))}
          />
        </label>
        {corrected && (
          <button className="ghost small" onClick={() => C.reset(key)}>
            Reset
          </button>
        )}
      </div>
      <div className="nudges">
        <button className="ghost small" onClick={() => set('lighter')}>
          Lighter
        </button>
        <button className="ghost small" onClick={() => set('darker')}>
          Darker
        </button>
        <button className="ghost small" onClick={() => set('warmer')}>
          Warmer
        </button>
        <button className="ghost small" onClick={() => set('cooler')}>
          Cooler
        </button>
        <button className="ghost small" onClick={() => set('moreSaturated')}>
          More saturated
        </button>
        <button className="ghost small" onClick={() => set('lessSaturated')}>
          Less saturated
        </button>
      </div>
    </div>
  );
}

function Alternatives({
  row,
  params,
  onPick,
}: {
  row: Row;
  params: OptimizerParams;
  onPick: Props['onPick'];
}) {
  const alts = useMemo(
    () => optimizeColor(row.target, params).alternatives,
    [row.target, params, row.previewHex],
  );
  return (
    <ul className="alts">
      {alts.map((a) => (
        <li
          key={recipeKey(a.recipe)}
          className={recipeKey(a.recipe) === recipeKey(row.recipe) ? 'sel' : ''}
          onClick={() => onPick(row.id, a.recipe)}
        >
          <span className="sw" style={{ background: a.previewHex }} />
          <span className="recipe">{recipeText(a.recipe)}</span>
          <Badge de={a.de} />
        </li>
      ))}
    </ul>
  );
}
