import { useEffect, useMemo, useRef, useState } from 'react';
import { hexToLin, linToHex } from '../lib/color';
import * as C from '../lib/corrections';
import {
  optimizeColor,
  predictedLin,
  recipeKey,
  recipeText,
  type OptimizerParams,
} from '../lib/optimizer';
import type { Transparency } from '../lib/palette';
import { moveRecipe, minMixShare } from '../lib/customMix';
import { MAX_COMPONENTS } from '../lib/filaments';
import { materialOf } from '../lib/materials';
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
  /** the mix was set by hand in the mix editor (it is also locked) */
  custom?: boolean;
  /** 'part': a solid part printed through its volume (can be see-through); 'paint': surface colour only. Absent = paint. */
  kind?: 'part' | 'paint';
  /** see-through setting of a solid part (absent = opaque) */
  transparency?: Transparency;
  /** what the see-through setting resolves to (present whenever `transparency` is) */
  seeThrough?: SeeInfo;
}

/** Resolved see-through setting of a layer: the filament it prints in, the thickness used and the estimated colour. */
export interface SeeInfo {
  /** clear or tinted filaments of the active set the part could print in */
  candidates: { slot: number; name: string }[];
  /** slot the part prints in; undefined = the set has no clear or tinted filament, so the part stays opaque */
  slot?: number;
  /** thickness used for the estimate, mm, and whether it was measured from the mesh ('auto') */
  thicknessMm?: number;
  auto?: boolean;
  /** estimated colour of the part (undefined without a filament, or while it is still being calculated) */
  hex?: string;
  /** the same in linear light, for the viewer */
  lin?: [number, number, number];
}

export type LayerOrder = 'model' | 'area' | 'match';
const ORDERS: { id: LayerOrder; label: string }[] = [
  { id: 'model', label: 'Model order' },
  { id: 'area', label: 'Largest first' },
  { id: 'match', label: 'Worst match first' },
];
/** Display order of the layers (a copy; the list itself is never reordered in the saved project). */
export function orderRows(rows: Row[], order: LayerOrder): Row[] {
  const out = [...rows];
  if (order === 'area') out.sort((a, b) => b.area - a.area);
  else if (order === 'match') out.sort((a, b) => b.de - a.de);
  return out;
}

/** Match as a percentage: 100 at dE 0, 0 at dE 20 or more. */
export function matchPercent(de: number): number {
  return Math.min(100, Math.max(0, Math.round(100 - 5 * de)));
}

/** Colour class and out-of-reach flag of a row's match. */
export function matchWord(de: number): {
  word: 'close' | 'fair' | 'far';
  cls: 'ok' | 'good' | 'warn' | 'bad';
  unreachable: boolean;
} {
  if (de <= 2) return { word: 'close', cls: 'ok', unreachable: false };
  if (de <= 4) return { word: 'close', cls: 'good', unreachable: false };
  if (de <= 6) return { word: 'fair', cls: 'warn', unreachable: false };
  return { word: 'far', cls: 'bad', unreachable: true };
}

function Badge({ de }: { de: number }) {
  const m = matchWord(de);
  return (
    <span
      className={`badge ${m.cls}`}
      title={`How close the printed colour should look to the target. 100% is identical; ΔE is the underlying colour distance.${m.unreachable ? ' The set cannot reach this color; the closest mix is shown.' : ''}`}
    >
      {matchPercent(de)}% match · <small>ΔE {de.toFixed(1)}</small>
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
  /** merge the ticked rows into one layer (the button shows only when this is given) */
  onMerge?: () => void;
  /** untick every row */
  onClearSelection?: () => void;
  /** show every hidden layer again */
  onShowAll?: () => void;
  /** set (or with undefined clear) the see-through setting of a solid-part layer */
  onTransparency?: (id: number, t: Transparency | undefined) => void;
  /** filaments of the active set (the mix editor shows one slider per filament of the row's material; shown only when `onCustomMix` is given) */
  mixFilaments?: MixFilament[];
  /** the user set the mix of a layer by hand */
  onCustomMix?: (id: number, recipe: Recipe) => void;
  /** "Reset to optimiser": unlock the layer and solve it again */
  onResetMix?: (id: number) => void;
}

export interface MixFilament {
  /** 1-based physical slot */
  slot: number;
  name: string;
  hex: string;
  material?: string;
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
  onMerge,
  onClearSelection,
  onShowAll,
  onTransparency,
  mixFilaments,
  onCustomMix,
  onResetMix,
}: Props) {
  const [open, setOpen] = useState<number | null>(null);
  const [order, setOrder] = useState<LayerOrder>('model');
  const listRef = useRef<HTMLDivElement>(null);
  // a region picked in the viewer opens its layer and brings it into view
  useEffect(() => {
    if (active === null) return;
    setOpen(active);
    listRef.current
      ?.querySelector<HTMLElement>(`[data-layer="${active}"]`)
      ?.scrollIntoView?.({ block: 'nearest' });
  }, [active]);
  // while a target picker is open the rows keep their places: a re-sort under the pointer would move the
  // input (closing a native picker) and the colour being dragged
  const [editing, setEditing] = useState<number | null>(null);
  const frozen = useRef<number[]>([]);
  const shown = useMemo(() => {
    const sorted = orderRows(rows, order);
    if (editing === null) {
      frozen.current = sorted.map((r) => r.id);
      return sorted;
    }
    const at = (r: Row) => {
      const i = frozen.current.indexOf(r.id);
      return i < 0 ? Infinity : i;
    };
    return [...rows].sort((a, b) => at(a) - at(b));
  }, [rows, order, editing]);
  const far = rows.filter((r) => matchWord(r.de).unreachable).length;
  return (
    <div className="palette">
      <div className="layerbar">
        <span className="layercount">
          {rows.length} layer{rows.length === 1 ? '' : 's'}
          {far > 0 && (
            <b className="unreach" title="Colors the set cannot reach">
              {' '}
              · {far} far from the painted color
            </b>
          )}
        </span>
        {rows.length > 1 && (
          <label className="orderpick">
            <span className="vh">Order of the layers</span>
            <select
              aria-label="Order of the layers"
              value={order}
              onChange={(e) => setOrder(e.target.value as LayerOrder)}
            >
              {ORDERS.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
        )}
        {onShowAll && hidden.length > 0 && (
          <button className="ghost small" onClick={onShowAll}>
            Show all
          </button>
        )}
      </div>
      <div ref={listRef}>
        {shown.map((r) => {
          const key = recipeKey(r.recipe);
          const corrected = C.isCorrected(key);
          return (
            <div
              key={r.id}
              data-layer={r.id}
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
                    <TargetPicker
                      target={r.target}
                      onPick={(hex) => onTarget(r.id, hex)}
                      onOpen={(o) => setEditing(o ? r.id : null)}
                    />
                  </label>
                  <span
                    className="sw big"
                    style={{ background: r.previewHex }}
                    title={
                      corrected ? 'Observed print color' : 'Predicted print'
                    }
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
                    {!r.seeThrough && <Badge de={r.de} />}
                    <span className="share" title="Share of surface area">
                      {fmtPct(r.area)}
                    </span>
                    {r.kind === 'part' && (
                      <span
                        className="badge part"
                        title="A solid part: it is printed through its volume, not only on the surface"
                      >
                        solid part
                      </span>
                    )}
                    {r.transparency && (
                      <span
                        className="badge part"
                        title={
                          r.seeThrough?.slot !== undefined
                            ? 'Printed through its volume in a clear or tinted filament. The color shown is an estimate, not calibrated.'
                            : 'The set has no clear or tinted filament, so this part is exported opaque.'
                        }
                      >
                        {r.seeThrough?.slot !== undefined
                          ? 'see-through (estimate)'
                          : 'see-through (no filament)'}
                      </span>
                    )}
                    {r.custom && (
                      <span
                        className="badge part"
                        title="You set this mix by hand. Re-optimize and the switch slider leave it alone."
                      >
                        custom mix
                      </span>
                    )}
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
                  {r.kind === 'part' && onTransparency && (
                    <SeeThrough row={r} onChange={onTransparency} />
                  )}
                  {r.seeThrough?.slot === undefined && (
                    <>
                      {onCustomMix && mixFilaments && (
                        <MixEditor
                          row={r}
                          filaments={mixFilaments}
                          onChange={onCustomMix}
                          onReset={onResetMix}
                        />
                      )}
                      <Adjust recipe={r.recipe} />
                      <Alternatives row={r} params={params} onPick={onPick} />
                    </>
                  )}
                </>
              )}
            </div>
          );
        })}
      </div>
      {onMerge && (
        <div className="mergebar">
          <button
            className="ghost small"
            disabled={selected.length < 2}
            onClick={onMerge}
            title="Print the ticked colors as one color"
          >
            Merge selected
          </button>
          {selected.length > 0 && (
            <>
              <span className="note">{selected.length} ticked</span>
              {onClearSelection && (
                <button className="ghost small" onClick={onClearSelection}>
                  Untick all
                </button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

const fmtPct = (a: number) =>
  (a >= 0.1
    ? (a * 100).toFixed(0)
    : a >= 0.001
      ? (a * 100).toFixed(1)
      : '<0.1') + '%';

/**
 * The target colour input. A picker fires `input` while the user drags and `change` when it closes. The pick
 * is held here as a draft while the picker is open, so a re-render never writes a derived value (a merged
 * row's mean, an upper-case copy) back into the open native picker; it is also sent on every `input`, so the
 * preview follows the drag. The draft is dropped on `change` or blur and the row's own target shows again.
 */
function TargetPicker({
  target,
  onPick,
  onOpen,
}: {
  target: string;
  onPick: (hex: string) => void;
  onOpen: (open: boolean) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const end = () => {
    setDraft(null);
    onOpen(false);
  };
  const endRef = useRef(end);
  endRef.current = end;
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onChange = () => endRef.current();
    el.addEventListener('change', onChange);
    return () => el.removeEventListener('change', onChange);
  }, []);
  return (
    <input
      ref={ref}
      type="color"
      value={draft ?? target.toLowerCase()}
      onChange={(e) => {
        const hex = e.target.value.toLowerCase();
        if (e.nativeEvent.type !== 'change') {
          setDraft(hex);
          onOpen(true);
        }
        onPick(hex.toUpperCase());
      }}
      onBlur={end}
    />
  );
}

/**
 * Custom mix: one slider per filament of the row's material. The sliders always sum to 100%; moving one
 * rescales the non-zero others in proportion. A mix snaps to a printable one of the active table (customMix.ts),
 * so the swatch and the match shown are the table's prediction, with no wait while dragging.
 */
function MixEditor({
  row,
  filaments,
  onChange,
  onReset,
}: {
  row: Row;
  filaments: MixFilament[];
  onChange: (id: number, recipe: Recipe) => void;
  onReset?: (id: number) => void;
}) {
  const mat = materialOf(
    filaments.find((f) => f.slot === row.recipe.slots[0]) ?? {},
  );
  const list = filaments.filter((f) => materialOf(f) === mat);
  const slots = list.map((f) => f.slot);
  const share = (slot: number) => {
    const k = row.recipe.slots.indexOf(slot);
    return k < 0 ? 0 : Math.round(row.recipe.ratios[k] * 100);
  };
  const used = row.recipe.slots.length;
  const full = used >= MAX_COMPONENTS;
  return (
    <div className="custommix">
      <div className="adjhead">
        <span className="lab">Mix</span>
        <span
          className="sw"
          style={{ background: row.previewHex }}
          title="Predicted print of this mix"
          aria-label="Predicted print of this mix"
        />
        <span className="note" aria-label="Match of this mix">
          ΔE {row.de.toFixed(1)}
        </span>
        {row.custom && onReset && (
          <button
            type="button"
            className="ghost small"
            onClick={() => onReset(row.id)}
          >
            Reset to optimiser
          </button>
        )}
      </div>
      {list.map((f) => {
        const v = share(f.slot);
        return (
          <label key={f.slot} className="mixrow">
            <span
              className="sw"
              style={{ background: f.hex }}
              aria-hidden="true"
            />
            <span className="mixname">{f.name}</span>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              aria-label={`Mix ${f.name}`}
              value={v}
              disabled={full && v === 0}
              title={
                full && v === 0
                  ? 'At most 3 filaments per mix: set another one to 0% first'
                  : undefined
              }
              onChange={(e) => {
                const next = moveRecipe(
                  row.recipe,
                  slots,
                  f.slot,
                  +e.target.value,
                );
                if (next) onChange(row.id, next);
              }}
            />
            <output className="mixval">{v}%</output>
          </label>
        );
      })}
      <p className="note">
        Printable mixes only: steps of 5%, each filament at least{' '}
        {Math.round(minMixShare() * 100)}%, up to {MAX_COMPONENTS} filaments. A
        hand-set mix is locked.
      </p>
    </div>
  );
}

function Adjust({ recipe }: { recipe: Recipe }) {
  const key = recipeKey(recipe);
  const corrected = C.isCorrected(key);
  const lin = C.getObserved(key) ?? predictedLin(recipe, 90);
  const set = (kind: C.Nudge) => C.setObserved(key, C.nudgeLin(lin, kind));
  // A picker fires `input` while the user drags and `change` when it closes. A correction re-solves the
  // recipe (by-eye corrections are keyed by recipe), so committing on every `input` made the recipe, and with
  // it this controlled swatch, switch under the open picker: the colour snapped back to the new recipe's
  // prediction. The pick is held here while the picker is open and committed once, on `change` (or blur).
  const [draft, setDraft] = useState<string | null>(null);
  const pickerRef = useRef<HTMLInputElement>(null);
  const commit = (hex: string | null) => {
    setDraft(null);
    if (hex) C.setObserved(key, hexToLin(hex));
  };
  const commitRef = useRef(commit);
  commitRef.current = commit;
  useEffect(() => {
    const el = pickerRef.current;
    if (!el) return;
    const onChange = () => commitRef.current(el.value);
    el.addEventListener('change', onChange);
    return () => el.removeEventListener('change', onChange);
  }, []);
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
            ref={pickerRef}
            type="color"
            aria-label="Observed print color"
            value={draft ?? linToHex(lin).toLowerCase()}
            onInput={(e) => setDraft(e.currentTarget.value)}
            onBlur={() => commit(draft)}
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

/** See-through setting of a solid part: filament, thickness and what it is seen over. */
function SeeThrough({
  row,
  onChange,
}: {
  row: Row;
  onChange: (id: number, t: Transparency | undefined) => void;
}) {
  const t = row.transparency;
  const info = row.seeThrough;
  const kind = t?.kind ?? 'opaque';
  return (
    <div className="seethrough">
      <div className="adjhead">
        <span className="lab">See-through</span>
        <select
          aria-label="See-through"
          value={kind}
          onChange={(e) => {
            const v = e.target.value;
            if (v === 'opaque') onChange(row.id, undefined);
            else
              onChange(row.id, {
                ...t,
                kind: v as 'clear' | 'tinted',
                attenuationMm: t?.attenuationMm ?? 5,
              });
          }}
        >
          <option value="opaque">Opaque</option>
          <option value="clear">Clear</option>
          <option value="tinted">Tinted</option>
        </select>
        {t?.kind === 'tinted' && (
          <input
            type="color"
            aria-label="See-through tint"
            value={(t.tintHex ?? '#88aacc').toLowerCase()}
            onChange={(e) =>
              onChange(row.id, { ...t, tintHex: e.target.value.toUpperCase() })
            }
          />
        )}
        {t && (
          <label className="attn">
            Light passes about
            <input
              type="number"
              min={0.1}
              step={0.5}
              aria-label="See-through distance in mm"
              value={t.attenuationMm ?? 5}
              onChange={(e) => {
                const v = +e.target.value;
                if (v > 0) onChange(row.id, { ...t, attenuationMm: v });
              }}
            />
            mm
          </label>
        )}
      </div>
      {t && (
        <div className="adjhead">
          <label className="attn">
            Thickness
            <input
              type="number"
              min={0.1}
              step={0.5}
              className="wide"
              aria-label="See-through thickness in mm"
              placeholder={
                info?.thicknessMm !== undefined
                  ? `auto (${info.thicknessMm.toFixed(1)})`
                  : 'auto'
              }
              value={typeof t.thicknessMm === 'number' ? t.thicknessMm : ''}
              onChange={(e) => {
                const v = e.target.value === '' ? 'auto' : +e.target.value;
                if (v === 'auto' || v > 0)
                  onChange(row.id, { ...t, thicknessMm: v });
              }}
            />
            mm
          </label>
          <label className="attn">
            Seen over
            <select
              aria-label="See-through background"
              value={t.background ?? 'white'}
              onChange={(e) =>
                onChange(row.id, {
                  ...t,
                  background: e.target.value as 'white' | 'black' | 'backlit',
                })
              }
            >
              <option value="white">White</option>
              <option value="black">Black</option>
              <option value="backlit">Backlit</option>
            </select>
          </label>
          {info && info.candidates.length > 1 && (
            <label className="attn">
              Print in
              <select
                aria-label="See-through filament"
                value={info.slot ?? ''}
                onChange={(e) =>
                  onChange(row.id, { ...t, slot: +e.target.value })
                }
              >
                {info.candidates.map((c) => (
                  <option key={c.slot} value={c.slot}>
                    {c.slot}: {c.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}
      {t && info?.slot === undefined && (
        <p className="note warn" role="status">
          Add a clear or tinted filament to print this see-through.
        </p>
      )}
      {t && info?.slot !== undefined && !info.hex && (
        <p className="note" role="status">
          Calculating the estimate…
        </p>
      )}
      {t && info?.slot !== undefined && info.hex && (
        <p className="note">
          <span
            className="sw"
            style={{ background: info.hex }}
            aria-hidden="true"
          />{' '}
          Estimate, not calibrated: about {(info.thicknessMm ?? 0).toFixed(1)}{' '}
          mm {info.auto ? '(measured on the model) ' : ''}of this filament over{' '}
          {t.background === 'backlit' ? 'a lamp' : (t.background ?? 'white')}.
        </p>
      )}
      <p className="note">
        {t
          ? 'The part is printed through its volume with 100% infill in the clear or tinted filament. The color shown for it is an estimate, not calibrated.'
          : 'Pick Clear or Tinted to print this part see-through.'}
      </p>
    </div>
  );
}
