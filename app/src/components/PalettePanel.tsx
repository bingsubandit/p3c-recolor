import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import * as C from '../lib/corrections';
import { joinNames } from '../lib/joinNames';
import { uncalibratedIn, type FilamentCal } from '../lib/filamentStatus';
import { matchLevel } from '../lib/matchLevel';
import { recipeKey } from '../lib/optimizer';
import type { Transparency } from '../lib/palette';
import type { Recipe } from '../lib/types';
import { Icon } from './Icon';
import { Meter, MixBar } from '../ui/Meter';
import { Popover } from '../ui/Popover';

export interface Row {
  /** Group id (smallest member extruder). */
  id: number;
  members: number[];
  /** Share of surface area, 0..1. */
  area: number;
  target: string;
  /** the colour of the layer in the model (the target before any edit); absent = unknown */
  modelTarget?: string;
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
  /** ΔE00 the gamut map moved the target by (present only when the colour is outside what the set can print) */
  mapped?: number;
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
export const ORDERS: { id: LayerOrder; label: string }[] = [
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

interface Props {
  rows: Row[];
  selected: number[];
  onSelect: (id: number) => void;
  onLock: (id: number) => void;
  /** group ids hidden in the viewer */
  hidden?: number[];
  /** the row shown in the inspector */
  active?: number | null;
  onActive?: (id: number | null) => void;
  /** pointer / keyboard focus over a row (null when it leaves): the viewer highlights the region */
  onHover?: (id: number | null) => void;
  onToggleHidden?: (id: number) => void;
  /** merge the ticked rows into one layer (the button shows only when this is given) */
  onMerge?: () => void;
  /** untick every row */
  onClearSelection?: () => void;
  /** display order of the colours (the saved project keeps the model order) */
  order?: LayerOrder;
  /** list only the colours that are far from the target (ignored while none is) */
  farOnly?: boolean;
  /** filaments of the active set: names and colours for the mix bars */
  mixFilaments?: MixFilament[];
  /** calibration state per filament of the set; rows that mix an uncalibrated one carry a marker */
  calStates?: FilamentCal[];
  /** keep the rows where they are (a target picker is open: a re-sort would move the row being edited) */
  freezeOrder?: boolean;
}

export interface MixFilament {
  /** 1-based physical slot */
  slot: number;
  name: string;
  hex: string;
  material?: string;
  /** not offered in a mix (`SetFilament.calibrationOnly`) */
  calibrationOnly?: boolean;
}

/** Display name of a row: its place in the model order, so sorting the list never renames a colour. */
export const rowName = (rows: Row[], id: number): string =>
  `Colour ${rows.findIndex((r) => r.id === id) + 1}`;

/**
 * The palette: one fixed-height row per colour (name, target to will-print swatches, mix bar, match meter,
 * keep-mix lock, hide). Editing happens in the inspector; a click selects the row.
 */
export function PalettePanel({
  rows,
  selected,
  onSelect,
  onLock,
  hidden = [],
  active = null,
  onActive,
  onHover,
  onToggleHidden,
  onMerge,
  onClearSelection,
  order = 'model',
  farOnly = false,
  mixFilaments,
  calStates = [],
  freezeOrder = false,
}: Props) {
  const listRef = useRef<HTMLDivElement>(null);
  // a region picked in the viewer brings its row into view
  useEffect(() => {
    if (active === null) return;
    listRef.current
      ?.querySelector<HTMLElement>(`[data-layer="${active}"]`)
      ?.scrollIntoView?.({ block: 'nearest' });
  }, [active]);
  // while a target picker is open the rows keep their places: a re-sort would move the row being edited
  const frozen = useRef<number[]>([]);
  const shown = useMemo(() => {
    const keep = (rs: Row[]) =>
      farOnly && rs.some((r) => matchLevel(r.de).far)
        ? rs.filter((r) => matchLevel(r.de).far)
        : rs;
    const sorted = keep(orderRows(rows, order));
    if (!freezeOrder) {
      frozen.current = sorted.map((r) => r.id);
      return sorted;
    }
    const at = (r: Row) => {
      const i = frozen.current.indexOf(r.id);
      return i < 0 ? Infinity : i;
    };
    return keep([...rows]).sort((a, b) => at(a) - at(b));
  }, [rows, order, farOnly, freezeOrder]);
  return (
    <div className="palette">
      <div className="rowcaps" aria-hidden="true">
        <span>Colour</span>
        <span>Mix</span>
        <span>Match</span>
      </div>
      <div ref={listRef} className="rows">
        {shown.map((r) => {
          const key = recipeKey(r.recipe);
          const corrected = C.isCorrected(key);
          const name = rowName(rows, r.id);
          const isHidden = hidden.includes(r.id);
          const unc = uncalibratedIn(r.recipe, calStates);
          const uncText =
            unc.length === 0
              ? ''
              : `${joinNames(unc)} ${unc.length > 1 ? 'are' : 'is'} not calibrated, so this prediction is less certain.`;
          return (
            <div
              key={r.id}
              data-layer={r.id}
              className={`row ${active === r.id ? 'active' : ''} ${isHidden ? 'hid' : ''} ${r.locked ? 'locked' : ''}`}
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
                aria-current={active === r.id ? 'true' : undefined}
                aria-label={name}
                onClick={() => onActive?.(active === r.id ? null : r.id)}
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
                <div
                  className="sw-pair"
                  role="group"
                  aria-label="Target colour and what will print"
                >
                  <span
                    className="sw bordered"
                    style={{ background: r.target }}
                    role="img"
                    aria-label={`Target colour ${r.target.toUpperCase()}`}
                  />
                  <span
                    className="sw bordered"
                    style={{ background: r.previewHex }}
                    role="img"
                    aria-label={`Will print ${r.previewHex.toUpperCase()}`}
                    title={
                      corrected
                        ? 'Predicted print, with the correction you recorded after printing'
                        : undefined
                    }
                  />
                  <Icon name="arrow-right" size={14} className="pairarrow" />
                  {r.locked && (
                    <span className="lockbadge" aria-hidden="true">
                      <Icon name="lock" size={14} />
                    </span>
                  )}
                </div>
                <div className="rowtext">
                  <div className="rowname">
                    <input
                      type="checkbox"
                      className="sel"
                      checked={selected.includes(r.id)}
                      title="Select for merge"
                      aria-label={`Select ${name} for merge`}
                      onClick={(e) => e.stopPropagation()}
                      onChange={() => onSelect(r.id)}
                    />
                    <span
                      className="name"
                      title={
                        r.members.length > 1
                          ? `Merged from ${r.members.length} colours`
                          : undefined
                      }
                    >
                      {name}
                    </span>
                  </div>
                  <MixBar recipe={r.recipe} filaments={mixFilaments} />
                </div>
                <span className="calslot">
                  {r.mapped !== undefined && (
                    <span
                      className="mapmark"
                      role="img"
                      data-testid="mapped-mark"
                      aria-label={`Outside what this set can print: the closest printable colour with the same hue is matched (moved by ΔE ${r.mapped.toFixed(1)})`}
                      data-tip={`Outside what this set can print. The target is first moved to the closest printable colour of the same hue (ΔE ${r.mapped.toFixed(1)}), then matched.`}
                    >
                      <Icon name="circle-dashed" size={16} />
                    </span>
                  )}
                  {unc.length > 0 && (
                    <span
                      className="calmark"
                      role="img"
                      aria-label={`Less certain: ${joinNames(unc)} not calibrated`}
                      data-tip={uncText}
                    >
                      <Icon name="circle-alert" size={16} />
                    </span>
                  )}
                </span>
                <span className="meterslot">
                  {r.seeThrough ? (
                    <span
                      className="seebadge"
                      title="Printed through its volume in a see-through filament"
                    >
                      see-through
                    </span>
                  ) : (
                    <Meter de={r.de} extra={uncText} />
                  )}
                </span>
                <div className="rowbtns" onClick={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    className={`iconbtn hidebtn ${isHidden ? 'on' : ''}`}
                    aria-label={isHidden ? 'Show colour' : 'Hide colour'}
                    aria-pressed={isHidden}
                    title={
                      isHidden
                        ? 'Show this colour in the viewer'
                        : 'Hide this colour in the viewer'
                    }
                    onClick={() => onToggleHidden?.(r.id)}
                  >
                    <Icon name={isHidden ? 'eye-off' : 'eye'} />
                  </button>
                  <button
                    type="button"
                    className={`iconbtn lockbtn ${r.locked ? 'on' : ''}`}
                    aria-label="Keep this mix"
                    aria-pressed={r.locked}
                    title={
                      r.locked
                        ? 'Mix kept. Click for automatic.'
                        : 'Keep this mix: re-optimising leaves it alone'
                    }
                    onClick={() => onLock(r.id)}
                  >
                    <Icon
                      name={r.locked ? 'lock' : 'lock-open'}
                      className={r.locked ? 'fill' : ''}
                    />
                  </button>
                </div>
              </div>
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
            title="Print the ticked colours as one colour"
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

export const fmtPct = (a: number) =>
  (a >= 0.1
    ? (a * 100).toFixed(0)
    : a >= 0.001
      ? (a * 100).toFixed(1)
      : '<0.1') + '%';

/**
 * Icons in the palette header: sort (arrow-up-down), the far-from-target filter, show all hidden colours, and
 * a slot for the settings popover. The state lives with the caller; `PalettePanel` reads `order` and `farOnly`.
 */
export function PaletteTools({
  rows,
  order,
  onOrder,
  farOnly,
  onFarOnly,
  hiddenCount = 0,
  onShowAll,
  children,
}: {
  rows: Row[];
  order: LayerOrder;
  onOrder: (o: LayerOrder) => void;
  farOnly: boolean;
  onFarOnly: (on: boolean) => void;
  hiddenCount?: number;
  onShowAll?: () => void;
  children?: ReactNode;
}) {
  const far = rows.filter((r) => matchLevel(r.de).far).length;
  const label = `${far} ${far === 1 ? 'colour is' : 'colours are'} far from the target`;
  return (
    <span className="paltools">
      {far > 0 && (
        <button
          type="button"
          className={`iconbtn farbtn ${farOnly ? 'on' : ''}`}
          aria-label={label}
          aria-pressed={farOnly}
          data-tip={`${label} (the set cannot reach them). ${farOnly ? 'Showing only these.' : 'Click to list only these.'}`}
          onClick={() => onFarOnly(!farOnly)}
        >
          <Icon name="triangle-alert" />
          <span className="popbadge" aria-hidden="true">
            {far}
          </span>
        </button>
      )}
      {onShowAll && hiddenCount > 0 && (
        <button
          type="button"
          className="iconbtn"
          aria-label="Show all hidden colours"
          data-tip={`Show all hidden colours (${hiddenCount})`}
          onClick={onShowAll}
        >
          <Icon name="eye" />
        </button>
      )}
      {rows.length > 1 && (
        <Popover
          icon="arrow-up-down"
          label="Sort colours"
          tip={`Sort colours: ${ORDERS.find((o) => o.id === order)?.label.toLowerCase()}`}
          pressed={order !== 'model'}
        >
          {(close) => (
            <div
              role="menu"
              aria-label="Order of the colours"
              className="popitems"
            >
              {ORDERS.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={order === o.id}
                  onClick={() => {
                    onOrder(o.id);
                    close();
                  }}
                >
                  <span className="chk">
                    {order === o.id && <Icon name="check" />}
                  </span>
                  {o.label}
                </button>
              ))}
            </div>
          )}
        </Popover>
      )}
      {children}
    </span>
  );
}
