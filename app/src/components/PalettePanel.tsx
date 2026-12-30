import { Menu } from '../ui/Menu';
import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import * as C from '../lib/corrections';
import { joinNames } from '../lib/joinNames';
import { uncalibratedIn, type FilamentCal } from '../lib/filamentStatus';
import { matchLevel } from '../lib/matchLevel';
import { checkerDark } from '../lib/checker';
import { hexToLin, linToHex } from '../lib/color';
import { percentDistance, wantedPair } from '../lib/onestep/seeMatch';
import { visiblyOff } from '../lib/seeOff';
import { recipeKey } from '../lib/optimizer';
import type { Transparency } from '../lib/palette';
import type { Recipe } from '../lib/types';
import {
  Button,
  Checkbox,
  Icon,
  IconButton,
  LinkButton,
  ListRow,
  Meter,
  MixBar,
  SplitSwatch,
} from '../ui';
import { ObjectPicture } from './ObjectsList';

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
  /** a see-through print colour: it over the checker's dark tone */
  previewDark?: string;
  de: number;
  locked: boolean;
  /** the mix was set by hand in the mix editor (it is also locked) */
  custom?: boolean;
  /** 'part': a solid part printed through its volume (can be see-through); 'paint': surface colour only. Absent = paint. */
  kind?: 'part' | 'paint';
  /** see-through setting of a solid part (absent = opaque) */
  transparency?: Transparency;
  /** ΔE00 to the nearest mix the set can print (present only when no mix is within the print tolerance) */
  mapped?: number;
  /** what the see-through setting resolves to (present whenever `transparency` is) */
  seeThrough?: SeeInfo;
  /** mean chord of a solid part, mm (its sides let light out) */
  chordMm?: number;
  /** the objects that use the colour, with their pictures (several objects only) */
  users?: { id: number; name: string; picture?: string }[];
}

/** A transparent part as it shows: the spool it prints in, its percentage and estimated colour. */
export interface SeeInfo {
  /** clear or tinted filaments of the active set */
  candidates: { slot: number; name: string }[];
  /** a transparent spool the part prints in; undefined = it prints opaque */
  slot?: number;
  /** thickness used for the estimate, mm, and whether it was measured from the mesh ('auto') */
  thicknessMm?: number;
  auto?: boolean;
  /** wanted transparency and what the print reaches, percent */
  wish?: number;
  reached?: number;
  /** ΔE00 of the colour over white to the wanted one */
  de?: number;
  /** estimated colour of the part (undefined without a filament, or while it is still being calculated) */
  hex?: string;
  /** it over the checker's dark tone */
  dark?: string;
  /** a transparent filament in the wanted colour would get visibly closer */
  tintHelps?: boolean;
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
  else if (order === 'match')
    out.sort((a, b) => rowDistance(b) - rowDistance(a));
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
  /** list only these rows (names stay those of the full list) */
  only?: ReadonlySet<number> | null;
  /** rows pointed at */
  marked?: ReadonlySet<number>;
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

/** most pictures a row shows, a count taking the place of one; the objects without a picture of their own are counted */
const MAX_PICTURES = 3;

function RowUsers({ users }: { users: NonNullable<Row['users']> }) {
  // one picture per model, however often it was added
  const models = [
    ...new Map(users.map((u) => [`${u.name}\n${u.picture}`, u])).values(),
  ];
  const all = models.length === users.length && models.length <= MAX_PICTURES;
  const shown = all ? models : models.slice(0, MAX_PICTURES - 1);
  const names = users.map((u) => u.name).join(', ');
  return (
    <span className="rowusers" role="img" aria-label={names} title={names}>
      {shown.map((u) => (
        <ObjectPicture key={u.id} small src={u.picture} />
      ))}
      {shown.length < users.length && (
        <span className="rowmore">+{users.length - shown.length}</span>
      )}
    </span>
  );
}

/** What a solid part's row says: the percentage the print reaches, 0 while it prints opaque. */
export const seePercent = (r: Row): number =>
  r.seeThrough?.slot === undefined ? 0 : (r.seeThrough.reached ?? 0);

/** Wanted transparency of a row, percent; 0 is opaque. */
export const wantedPercent = (r: Row): number =>
  r.transparency ? (r.transparency.percent ?? r.seeThrough?.wish ?? 0) : 0;

/** The model side of a see-through wish over the checker's dark tone; undefined for an opaque one. */
export const wantedDark = (
  target: string,
  percent: number,
): string | undefined =>
  percent > 0
    ? linToHex(checkerDark(wantedPair(hexToLin(target), percent)))
    : undefined;

/** What `SplitSwatch` takes beside the two colours of a row. */
export function seeSwatch(r: Row) {
  const wish = wantedPercent(r);
  return wish > 0
    ? {
        modelDark: wantedDark(r.target, wish),
        modelPercent: wish,
        printPercent: seePercent(r),
      }
    : {};
}

const transparencyOff = (r: Row) =>
  wantedPercent(r) > 0 &&
  visiblyOff(hexToLin(r.target), wantedPercent(r), seePercent(r));

/** Far from the target in colour, or visibly in transparency. */
export const rowFar = (r: Row): boolean =>
  matchLevel(r.de).far || transparencyOff(r);

/** Colour and transparency distance, added as the match adds them. */
export const rowDistance = (r: Row): number =>
  wantedPercent(r) > 0
    ? Math.hypot(
        r.de,
        percentDistance(hexToLin(r.target), wantedPercent(r), seePercent(r)),
      )
    : r.de;

/** The transparency mark: the print's percentage, and the wanted one before it where the two look different. */
export function SeeMark({ row, chip }: { row: Row; chip?: boolean }) {
  const off = transparencyOff(row);
  // in the inspector's chip the plain percentage needs no name of its own
  if (chip && !off)
    return (
      <>
        <Icon name="droplets" /> {seePercent(row)} %
      </>
    );
  return (
    <span
      className={`seemark${off ? ' off' : ''}`}
      role="img"
      aria-label={
        off
          ? `Transparency ${wantedPercent(row)} percent wanted, print reaches ${seePercent(row)} percent`
          : `Transparency ${seePercent(row)} percent`
      }
      data-tip="Transparency"
      data-tip-pos="end"
    >
      <Icon name="droplets" size={16} />
      {off && (
        <>
          <span aria-hidden="true">{wantedPercent(row)}%</span>
          <Icon name="arrow-right" size={14} />
        </>
      )}
      <span aria-hidden="true">{seePercent(row)}%</span>
    </span>
  );
}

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
  only = null,
  marked,
}: Props) {
  const listRef = useRef<HTMLDivElement>(null);
  // a region picked in the viewer brings its row into view
  useEffect(() => {
    if (active === null) return;
    listRef.current
      ?.querySelector<HTMLElement>(`[data-layer="${active}"]`)
      ?.scrollIntoView?.({ block: 'nearest' });
  }, [active]);
  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>('.row.marked')
      ?.scrollIntoView?.({ block: 'nearest' });
  }, [marked]);
  // while a target picker is open the rows keep their places: a re-sort would move the row being edited
  const frozen = useRef<number[]>([]);
  const shown = useMemo(() => {
    const keep = (rs: Row[]) =>
      farOnly && rs.some(rowFar) ? rs.filter(rowFar) : rs;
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
  const listed = only ? shown.filter((r) => only.has(r.id)) : shown;
  // with nothing calibrated the setup chip says so once; a mark per row would only repeat it
  const partly = calStates.some((c) => c.state !== 'uncalibrated');
  return (
    <div className={`palette${selected.length ? ' ticking' : ''}`}>
      <div ref={listRef} className="rows">
        {listed.map((r) => {
          const key = recipeKey(r.recipe);
          const corrected = C.isCorrected(key);
          const name = rowName(rows, r.id);
          const isHidden = hidden.includes(r.id);
          const unc = uncalibratedIn(r.recipe, calStates);
          const uncText =
            unc.length === 0
              ? ''
              : `${joinNames(unc)} not calibrated: less certain.`;
          return (
            <div
              key={r.id}
              data-layer={r.id}
              className={`row ${active === r.id ? 'active' : ''} ${isHidden ? 'hid' : ''} ${r.locked ? 'locked' : ''} ${marked?.has(r.id) ? 'marked' : ''}`}
              onMouseEnter={() => onHover?.(r.id)}
              onMouseLeave={() => onHover?.(null)}
              onFocus={() => onHover?.(r.id)}
              onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null))
                  onHover?.(null);
              }}
            >
              <ListRow
                className="rowhead"
                label={name}
                current={active === r.id}
                onPress={() => onActive?.(active === r.id ? null : r.id)}
              >
                <SplitSwatch
                  model={r.target}
                  print={r.previewHex}
                  printDark={r.previewDark}
                  {...seeSwatch(r)}
                  locked={r.locked}
                  printNote={corrected ? 'Matched to your print' : undefined}
                />
                <div className="rowtext">
                  <div className="rowname">
                    <Checkbox
                      className="sel"
                      checked={selected.includes(r.id)}
                      aria-label={`Select ${name} to merge`}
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
                    {r.users && <RowUsers users={r.users} />}
                    {marked?.has(r.id) && (
                      <span className="vh">, solid part</span>
                    )}
                  </div>
                  <MixBar recipe={r.recipe} filaments={mixFilaments} />
                </div>
                <span className="calslot">
                  {r.kind === 'part' && <SeeMark row={r} />}
                  {partly && unc.length > 0 && (
                    <span
                      className="calmark"
                      role="img"
                      aria-label={`Less certain: ${joinNames(unc)} not calibrated`}
                      data-tip={uncText}
                      data-tip-pos="end"
                    >
                      <Icon name="circle-alert" size={16} />
                    </span>
                  )}
                </span>
                <span className="meterslot">
                  <Meter de={r.de} extra={uncText} />
                </span>
                <div className="rowbtns" onClick={(e) => e.stopPropagation()}>
                  <IconButton
                    size="sm"
                    className={`hidebtn ${isHidden ? 'on' : ''}`}
                    icon={isHidden ? 'eye-off' : 'eye'}
                    label={isHidden ? 'Show colour' : 'Hide colour'}
                    tip={isHidden ? 'Show in the viewer' : 'Hide in the viewer'}
                    pressed={isHidden}
                    onClick={() => onToggleHidden?.(r.id)}
                  />
                  <IconButton
                    size="sm"
                    className={`lockbtn ${r.locked ? 'on' : ''}`}
                    icon={r.locked ? 'lock' : 'lock-open'}
                    label="Keep this mix"
                    tip={r.locked ? 'Mix kept' : 'Keep this mix'}
                    pressed={r.locked}
                    onClick={() => onLock(r.id)}
                  />
                </div>
              </ListRow>
            </div>
          );
        })}
      </div>
      {partly &&
        listed.some((r) => uncalibratedIn(r.recipe, calStates).length) && (
          <p className="marklegend">
            <span className="calmark">
              <Icon name="circle-alert" size={16} />
              Partly estimated
            </span>
          </p>
        )}
      {onMerge && (
        <div className="mergebar">
          <Button
            size="sm"
            variant="quiet"
            icon="layers"
            disabled={selected.length < 2}
            onClick={onMerge}
            title="Tick two or more colours"
          >
            Merge selected
          </Button>
          {selected.length > 0 && onClearSelection && (
            <LinkButton onClick={onClearSelection}>Untick all</LinkButton>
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
  const far = rows.filter(rowFar).length;
  const label = `${far} ${far === 1 ? 'colour' : 'colours'} poorly matched`;
  return (
    <span className="paltools">
      {far > 0 && (
        <Button
          size="sm"
          variant="quiet"
          className="farbtn"
          icon="triangle-alert"
          selected={farOnly}
          aria-label={label}
          aria-pressed={farOnly}
          tip={farOnly ? 'Show all colours' : 'List only these'}
          onClick={() => onFarOnly(!farOnly)}
        >
          {far}
        </Button>
      )}
      {onShowAll && (
        // always takes its place, so hiding a colour moves nothing
        <IconButton
          className={hiddenCount > 0 ? '' : 'noshow'}
          size="sm"
          icon="eye"
          label="Show all hidden colours"
          tip={`Show all hidden colours (${hiddenCount})`}
          onClick={onShowAll}
        />
      )}
      {rows.length > 1 && (
        <Menu
          label="Sort colours"
          className={`sortmenu${order === 'model' ? '' : ' on'}`}
          tip={`Sort colours: ${ORDERS.find((o) => o.id === order)?.label.toLowerCase()}`}
          items={ORDERS.map((o) => ({
            id: o.id,
            label: o.label,
            radio: true,
            checked: order === o.id,
            onSelect: () => onOrder(o.id),
          }))}
        >
          <Icon name="arrow-up-down" size={16} />
        </Menu>
      )}
      {children}
    </span>
  );
}
