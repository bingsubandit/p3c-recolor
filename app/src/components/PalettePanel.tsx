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

/** Plain-words match quality of a row (the number stays in the tooltip). */
export function matchWord(de: number): {
  word: 'close' | 'fair' | 'far';
  cls: string;
  unreachable: boolean;
} {
  if (de <= 4) return { word: 'close', cls: 'good', unreachable: false };
  if (de <= 6) return { word: 'fair', cls: 'warn', unreachable: false };
  return { word: 'far', cls: 'bad', unreachable: true };
}

function Badge({ de }: { de: number }) {
  const m = matchWord(de);
  return (
    <span
      className={`badge ${m.cls}`}
      title={`ΔE ${de.toFixed(1)} between the painted color and the predicted print: ${deNote(de).label}${m.unreachable ? '. The set cannot reach this color; the closest mix is shown.' : ''}`}
    >
      Match: {m.word}
      {m.unreachable && (
        <b className="unreach" aria-label="out of reach">
          {' '}
          !
        </b>
      )}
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
  /** group ids hidden in the viewer */
  hidden?: number[];
  /** sticky-highlighted row */
  active?: number | null;
  onActive?: (id: number | null) => void;
  /** pointer / keyboard focus over a row (null when it leaves): the viewer highlights the region */
  onHover?: (id: number | null) => void;
  onToggleHidden?: (id: number) => void;
}

const Eye = ({ off }: { off: boolean }) => (
  <svg
    viewBox="0 0 24 24"
    width="16"
    height="16"
    aria-hidden="true"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z" />
    <circle cx="12" cy="12" r="3" />
    {off && <path d="M3 3l18 18" />}
  </svg>
);
const Lock = ({ on }: { on: boolean }) => (
  <svg
    viewBox="0 0 24 24"
    width="16"
    height="16"
    aria-hidden="true"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <rect x="4" y="11" width="16" height="10" rx="2" />
    <path d={on ? 'M8 11V7a4 4 0 0 1 8 0v4' : 'M8 11V7a4 4 0 0 1 7.5-2'} />
  </svg>
);

export function PalettePanel({
  rows,
  params,
  selected,
  onSelect,
  onPick,
  onTarget,
  onLock,
  onUnmerge,
  hidden = [],
  active = null,
  onActive,
  onHover,
  onToggleHidden,
}: Props) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <div className="palette">
      {rows.map((r) => {
        const key = recipeKey(r.recipe);
        const corrected = C.isCorrected(key);
        return (
          <div
            key={r.id}
            className={`row ${open === r.id ? 'open' : ''} ${active === r.id ? 'active' : ''} ${hidden.includes(r.id) ? 'hid' : ''}`}
            onMouseEnter={() => onHover?.(r.id)}
            onMouseLeave={() => onHover?.(null)}
            onFocus={() => onHover?.(r.id)}
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null))
                onHover?.(null);
            }}
          >
            <div
              className="rowhead"
              tabIndex={0}
              aria-expanded={open === r.id}
              onClick={() => {
                setOpen(open === r.id ? null : r.id);
                onActive?.(active === r.id ? null : r.id);
              }}
              onKeyDown={(e) => {
                if (
                  e.target === e.currentTarget &&
                  (e.key === 'Enter' || e.key === ' ')
                ) {
                  e.preventDefault();
                  e.currentTarget.click();
                }
              }}
            >
              <input
                type="checkbox"
                className="sel"
                checked={selected.includes(r.id)}
                title="Select for merge"
                aria-label={`Select color ${r.members.map((m) => '#' + m).join(' ')} for merge`}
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
                </div>
              </div>
              <div className="rowbtns" onClick={(e) => e.stopPropagation()}>
                <button
                  type="button"
                  className={`iconbtn ${hidden.includes(r.id) ? 'on' : ''}`}
                  aria-label={
                    hidden.includes(r.id) ? 'Show color' : 'Hide color'
                  }
                  aria-pressed={hidden.includes(r.id)}
                  title={
                    hidden.includes(r.id)
                      ? 'Show this color in the viewer'
                      : 'Hide this color in the viewer'
                  }
                  onClick={() => onToggleHidden?.(r.id)}
                >
                  <Eye off={hidden.includes(r.id)} />
                </button>
                <button
                  type="button"
                  className={`iconbtn ${r.locked ? 'on' : ''}`}
                  aria-label={r.locked ? 'Unlock recipe' : 'Lock recipe'}
                  aria-pressed={r.locked}
                  title={
                    r.locked
                      ? 'Locked: Re-optimize skips this color (click to unlock)'
                      : 'Lock recipe: Re-optimize skips this color'
                  }
                  onClick={() => onLock(r.id)}
                >
                  <Lock on={r.locked} />
                </button>
              </div>
            </div>
            {open === r.id && (
              <>
                {r.members.length > 1 && (
                  <div className="rowtools">
                    <button
                      className="ghost small"
                      onClick={() => onUnmerge(r.id)}
                    >
                      Unmerge ({r.members.length})
                    </button>
                  </div>
                )}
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
          title="Pick the color you actually see on the printed swatch"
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
