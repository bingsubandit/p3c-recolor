// One set of shared terms (project/research/per-filament-calibration.md, "The rule"). A fit's optics are estimates
// given the reflections, layer and depth it was made with (its terms), so they are never used under other terms as
// they are: `mut` is kept and the albedo is solved again until the solid wall matches the solid the fit predicts under
// its own terms. The result is computed when needed and cached; no stored fit is changed.
import type { RGB } from '../color';
import { defaultWorkerCount } from '../workers';
import { cacheGet, cachePut } from './cache';
import {
  convertFit,
  sameTerms,
  type Conversion,
  type Optics,
  type Terms,
} from './sharedTermsConvert';
import ConvertWorker from './sharedTerms.worker?worker&inline';

const cache = new Map<string, RGB | null>();
const keyOf = ({ optics, from, to }: Conversion): string =>
  JSON.stringify([
    optics.mut,
    optics.alb,
    [from.rback, from.ri, from.layer, from.depth],
    [to.rback, to.ri, to.layer, to.depth],
  ]);

/** Keep a computed conversion, also for the next page load (null: it fails, which is as slow to find out). */
function remember(k: string, v: RGB | null): void {
  cache.set(k, v);
  void cachePut(`conversion|${k}`, { alb: v });
}

/** `convertFit`, computed here (on this thread) when it is not cached yet. */
export function converted(c: Conversion): RGB | null {
  const k = keyOf(c);
  let v = cache.get(k);
  if (v === undefined) remember(k, (v = convertFit(c)));
  return v;
}
export const clearConversions = (): void => cache.clear();

/** One fit of a set's filament with the terms it was made under. */
export interface TermsFit {
  optics: Optics;
  terms: Terms;
  /** the fit is the active set's own */
  own: boolean;
  /** fit time, ms */
  at: number;
}
export interface Choice {
  terms: Terms;
  /** per fit: the albedo to use under `terms`, or null when it cannot be converted */
  alb: (RGB | null)[];
}

/**
 * The terms for a set: of those its fits carry, the usable ones (every other fit converts to them), and of these the
 * one most fits already have, then the own set's, then the newest. When none is usable, the same order over all.
 */
export function chooseTerms(
  fits: readonly TermsFit[],
  convert: (c: Conversion) => RGB | null = converted,
): Choice {
  const groups: {
    terms: Terms;
    n: number;
    own: boolean;
    at: number;
  }[] = [];
  for (const f of fits) {
    let g = groups.find((x) => sameTerms(x.terms, f.terms));
    if (!g)
      groups.push(
        (g = {
          terms: f.terms,
          n: 0,
          own: false,
          at: Number.NEGATIVE_INFINITY,
        }),
      );
    g.n++;
    g.own ||= f.own;
    if (f.at > g.at) g.at = f.at;
  }
  groups.sort(
    (a, b) => b.n - a.n || Number(b.own) - Number(a.own) || b.at - a.at,
  );
  const under = (terms: Terms, f: TermsFit) =>
    sameTerms(f.terms, terms)
      ? f.optics.alb
      : convert({ optics: f.optics, from: f.terms, to: terms });
  for (const { terms } of groups) {
    const alb: RGB[] = [];
    for (const f of fits) {
      const a = under(terms, f);
      if (!a) break;
      alb.push(a);
    }
    if (alb.length === fits.length) return { terms, alb };
  }
  const { terms } = groups[0];
  return { terms, alb: fits.map((f) => under(terms, f)) };
}

/** The conversions `chooseTerms` still has to compute for these fits (an unknown one is taken to succeed). */
export function missingConversions(fits: readonly TermsFit[]): Conversion[] {
  const missing = new Map<string, Conversion>();
  chooseTerms(fits, (c) => {
    const k = keyOf(c);
    const v = cache.get(k);
    if (v !== undefined) return v;
    missing.set(k, c);
    return c.optics.alb;
  });
  return [...missing.values()];
}

const running = new Map<string, Promise<void>>();
function inWorker(c: Conversion): Promise<void> {
  const k = keyOf(c);
  let p = running.get(k);
  if (!p) {
    p = new Promise<void>((resolve) => {
      const w = new ConvertWorker();
      const end = () => {
        w.terminate();
        running.delete(k);
        resolve();
      };
      w.onmessage = (e: MessageEvent<RGB | null>) => {
        remember(k, e.data);
        end();
      };
      // the conversion is then computed where it is first needed
      w.onerror = () => {
        converted(c);
        end();
      };
      w.postMessage(c);
    });
    running.set(k, p);
  }
  return p;
}

/** Whether conversions are computed off the main thread (not in Node). */
export const convertsInWorker = (): boolean => typeof Worker !== 'undefined';

/** Take the conversions these fits need from the stored cache, as far as it has them. */
async function recall(fits: readonly TermsFit[]): Promise<void> {
  for (;;) {
    let found = false;
    for (const c of missingConversions(fits)) {
      const k = keyOf(c);
      const v = await cacheGet<{ alb: RGB | null }>(`conversion|${k}`);
      if (v) {
        cache.set(k, v.alb);
        found = true;
      }
    }
    // a conversion found to fail asks for others
    if (!found) return;
  }
}

/** Compute what `chooseTerms` needs for these fits, off the main thread. Resolves at once when nothing is missing. */
export async function prepareConversions(
  fits: readonly TermsFit[],
): Promise<void> {
  if (!missingConversions(fits).length) return;
  await recall(fits);
  if (!convertsInWorker()) return;
  for (;;) {
    const missing = missingConversions(fits);
    if (!missing.length) return;
    const n = defaultWorkerCount();
    for (let i = 0; i < missing.length; i += n)
      await Promise.all(missing.slice(i, i + n).map(inWorker));
  }
}
