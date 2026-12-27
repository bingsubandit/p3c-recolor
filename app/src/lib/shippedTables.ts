// The pre-baked tables and face colours of the two factory sets. The unbranded set's are part of the page; those of
// the old built-in spools are files beside it (public/legacy/), fetched only by a browser that keeps that set.
import column from '../assets/generic_top_lin.json';
import slopes from '../assets/generic_slope_lin.json';
import under from '../assets/generic_under_lin.json';
import { defaultTable, type Table } from './optimizer';

export interface TopColumnAsset {
  /** version string of the table the column belongs to */
  table: string;
  /** how the column was made */
  model: string;
  /** `top_lin` per recipe of that table, in table order */
  top_lin: number[][];
}
export interface UnderColumnAsset {
  table: string;
  under_lin: number[][];
}
export interface SlopeColumnAsset {
  /** version string of the table the values belong to */
  table: string;
  /** how they were made */
  model: string;
  /** per recipe of that table, in table order: linear sRGB at the two slope angles, faces up and faces down */
  top: [number[], number[]][];
  under: [number[], number[]][];
  /** likewise at 15 degrees */
  top_low: number[][];
  under_low: number[][];
}
export interface Shipped {
  table: Table;
  top: TopColumnAsset;
  under: UnderColumnAsset;
  slopes: SlopeColumnAsset;
}

/** The unbranded set's (`table` is the optimizer's default table). */
export const genericShipped = (): Shipped => ({
  table: defaultTable,
  top: column as TopColumnAsset,
  under: under as UnderColumnAsset,
  slopes: slopes as unknown as SlopeColumnAsset,
});

const fetchLegacy = async (): Promise<Shipped> => {
  const get = async <T>(name: string): Promise<T> => {
    const r = await fetch(new URL(`legacy/${name}.json`, document.baseURI));
    if (!r.ok) throw new Error(`${name}: ${r.status}`);
    return (await r.json()) as T;
  };
  const [table, top, under_, slopes_] = await Promise.all([
    get<Table>('table'),
    get<TopColumnAsset>('top_lin'),
    get<UnderColumnAsset>('under_lin'),
    get<SlopeColumnAsset>('slope_lin'),
  ]);
  return { table, top, under: under_, slopes: slopes_ };
};
let legacy: Shipped | undefined;
/** Give the old set's files where there is no page to fetch them beside (Node). */
export const setLegacyShipped = (s: Shipped | undefined): void => {
  legacy = s;
};
/** The old set's table and colours; undefined when the files cannot be read (the estimate is then computed). */
export async function loadLegacyShipped(): Promise<Shipped | undefined> {
  try {
    return (legacy ??= await fetchLegacy());
  } catch {
    return undefined;
  }
}

/** The shipped data whose table `t` is. */
export function shippedOf(t: Table): Shipped | undefined {
  if (t === legacy?.table) return legacy;
  return t === defaultTable ? genericShipped() : undefined;
}

/** The shipped data of the optimizer's default table: the unbranded set's, unless a tool or test replaced it. */
export const currentShipped = (): Shipped =>
  shippedOf(defaultTable) ?? genericShipped();
