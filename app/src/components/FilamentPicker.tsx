import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SetFilament } from '../lib/filaments';
import {
  loadFullOpenPrintTag,
  loadOpenPrintTag,
  searchFilaments,
  type OpenPrintTagEntry,
} from '../lib/filaments/openprinttag';
import {
  loadFilamentColors,
  mergeFilamentColors,
  tdSourceLabel,
  tdText,
} from '../lib/filaments/filamentcolors';
import {
  MATERIALS,
  blankForm,
  formOf,
  formProblems,
  fromEntry,
  fromForm,
  type FilamentForm,
} from '../lib/filaments/slotEdit';
import { Checkbox } from '../ui';

const SHOWN = 60;

/**
 * Search box over the OpenPrintTag data, or the custom filament editor, for one slot. The bundled short list
 * answers at once; the full list is fetched when the picker opens and replaces it when it arrives.
 */
export function FilamentPicker({
  slot,
  current,
  canRemove,
  onApply,
  onRemove,
  onClose,
  lastToMix = false,
  onCalibrationOnly,
}: {
  /** 1-based slot */
  slot: number;
  current: SetFilament;
  canRemove: boolean;
  onApply: (f: SetFilament) => void;
  onRemove: () => void;
  onClose: () => void;
  /** the only filament of the set still used in mixes: it cannot be kept for calibration only */
  lastToMix?: boolean;
  onCalibrationOnly?: (on: boolean) => void;
}) {
  const [view, setView] = useState<'list' | 'edit'>('list');
  const [editing, setEditing] = useState<'current' | 'new'>('new');
  const [form, setForm] = useState<FilamentForm>(blankForm);
  const [query, setQuery] = useState('');
  const [material, setMaterial] = useState('');
  const [brand, setBrand] = useState('');
  const [hasTd, setHasTd] = useState(false);
  const search = useRef<HTMLInputElement>(null);

  useEffect(() => {
    search.current?.focus();
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onClose]);

  const [full, setFull] = useState<readonly OpenPrintTagEntry[]>();
  const [failed, setFailed] = useState(false);
  const alive = useRef(true);
  const fetchFull = useCallback(() => {
    setFailed(false);
    loadFullOpenPrintTag().then(
      (entries) => {
        if (!alive.current) return;
        arrived(entries);
        // The extra TDs are optional and come second: if their file cannot load, the list stays as it is.
        loadFilamentColors().then(
          (fc) => alive.current && arrived(mergeFilamentColors(entries, fc)),
          () => undefined,
        );
      },
      () => alive.current && setFailed(true),
    );
  }, []);
  useEffect(() => {
    alive.current = true;
    fetchFull();
    return () => {
      alive.current = false;
    };
  }, [fetchFull]);

  const all = full ?? loadOpenPrintTag();
  const brands = useMemo(
    () =>
      [...new Set(all.map((e) => e.brand))].sort((a, b) => a.localeCompare(b)),
    [all],
  );
  const materials = useMemo(
    () =>
      [
        ...new Set(all.map((e) => e.material).filter((m): m is string => !!m)),
      ].sort(),
    [all],
  );
  const key = `${query}\u0000${material}\u0000${brand}\u0000${hasTd}`;
  // When the full list arrives, the rows already on screen keep their place (in order) and the new matches
  // follow them, so nothing moves under the pointer or the keyboard selection. Any change of the query or a
  // filter ranks afresh.
  const [pin, setPin] = useState<{
    key: string;
    first: readonly OpenPrintTagEntry[];
  }>();
  const shown = useRef<{ key: string; list: readonly OpenPrintTagEntry[] }>({
    key: '',
    list: [],
  });
  const found = useMemo(() => {
    const r = searchFilaments(query, {
      material: material || undefined,
      entries: all,
    }).filter(
      (e) => (!brand || e.brand === brand) && (!hasTd || e.td !== undefined),
    );
    if (!pin || pin.key !== key) return r;
    const have = new Set(r);
    const kept = [...new Set(pin.first)].filter((e) => have.has(e));
    const keptSet = new Set(kept);
    return [...kept, ...r.filter((e) => !keptSet.has(e))];
  }, [all, query, material, brand, hasTd, pin, key]);
  shown.current = { key, list: found.slice(0, SHOWN) };
  function arrived(entries: readonly OpenPrintTagEntry[]) {
    const { key: k, list } = shown.current;
    // The subset rows are the same objects only within one list; match them by value in the new list.
    const id = (e: OpenPrintTagEntry) => `${e.brand}|${e.name}|${e.hex}`;
    const byId = new Map(entries.map((e) => [id(e), e]));
    setPin({
      key: k,
      first: list.map((e) => byId.get(id(e))).filter((e) => !!e),
    });
    setFull(entries);
  }

  const pick = (e: OpenPrintTagEntry) => onApply(fromEntry(slot, e));
  const edit = (which: 'current' | 'new') => {
    setEditing(which);
    setForm(which === 'current' ? formOf(current) : blankForm());
    setView('edit');
  };
  const problems = formProblems(form);
  const set = (patch: Partial<FilamentForm>) => setForm({ ...form, ...patch });

  return (
    <div
      className="overlay"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        className="dialog picker"
        role="dialog"
        aria-modal="true"
        aria-label={`Filament for slot ${slot}`}
      >
        <div className="dhead">
          <h3>Slot {slot} filament</h3>
          <button className="ghost small" onClick={onClose}>
            Close
          </button>
        </div>
        {view === 'list' ? (
          <>
            <div className="curfil">
              <span className="chip" style={{ background: current.hex }} />
              <span>
                <b>{current.name}</b>
                <small>
                  {[current.brand, current.material]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </span>
              <button className="ghost small" onClick={() => edit('current')}>
                Edit details
              </button>
            </div>
            {onCalibrationOnly && (
              <Checkbox
                checked={!!current.calibrationOnly}
                disabled={lastToMix}
                onChange={(e) => onCalibrationOnly(e.target.checked)}
              >
                For calibration only: on the card, never mixed into a model
              </Checkbox>
            )}
            <input
              ref={search}
              type="search"
              aria-label="Search filaments"
              placeholder="Search brand, name or colour"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <div className="filters">
              <select
                aria-label="Brand"
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
              >
                <option value="">All brands</option>
                {brands.map((b) => (
                  <option key={b}>{b}</option>
                ))}
              </select>
              <select
                aria-label="Material"
                value={material}
                onChange={(e) => setMaterial(e.target.value)}
              >
                <option value="">All materials</option>
                {materials.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
              <label className="check">
                <input
                  type="checkbox"
                  checked={hasTd}
                  onChange={(e) => setHasTd(e.target.checked)}
                />
                Has TD
              </label>
            </div>
            {failed && (
              <p className="note warn" role="status">
                Showing the short list. The full list couldn't be loaded.{' '}
                <button
                  type="button"
                  className="ghost small"
                  onClick={fetchFull}
                >
                  Try again
                </button>
              </p>
            )}
            <p className="note" role="status">
              {found.length} filament{found.length === 1 ? '' : 's'}
              {found.length > SHOWN ? `, showing the first ${SHOWN}` : ''}. TD
              is how far light travels through the filament; without it the
              preview estimates it.
            </p>
            <ul className="results" aria-label="Matching filaments">
              {found.slice(0, SHOWN).map((e, i) => (
                <li key={`${e.brand}|${e.name}|${i}`}>
                  <button
                    className="result"
                    onClick={() => pick(e)}
                    aria-label={`${e.brand} ${e.name}`}
                  >
                    <span className="chip" style={{ background: e.hex }} />
                    <span className="rtext">
                      <b>{e.name}</b>
                      <small>
                        {[e.brand, e.material].filter(Boolean).join(' · ')}
                        {e.multiColor ? ' · first colour shown' : ''}
                      </small>
                    </span>
                    <span className={`td ${e.td === undefined ? 'unk' : ''}`}>
                      {e.td === undefined
                        ? 'TD unknown'
                        : tdText(e.td, e.tdAtLeast)}
                      {e.td !== undefined && tdSourceLabel(e.tdSource) && (
                        <small className="tdsrc">
                          {' · '}
                          {tdSourceLabel(e.tdSource)}
                        </small>
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <div className="actions wrap">
              <button className="ghost" onClick={() => edit('new')}>
                Custom filament…
              </button>
              {canRemove && (
                <button className="ghost small" onClick={onRemove}>
                  Remove this slot
                </button>
              )}
            </div>
          </>
        ) : (
          <form
            className="editor"
            onSubmit={(e) => {
              e.preventDefault();
              if (problems.length) return;
              onApply(
                fromForm(
                  slot,
                  form,
                  editing === 'current' ? current : undefined,
                ),
              );
            }}
          >
            <label className="field">
              Name
              <input
                aria-label="Filament name"
                value={form.name}
                onChange={(e) => set({ name: e.target.value })}
                autoFocus
              />
            </label>
            <div className="inline">
              <label className="field grow">
                Brand (optional)
                <input
                  aria-label="Filament brand"
                  value={form.brand}
                  onChange={(e) => set({ brand: e.target.value })}
                />
              </label>
              <label className="field grow">
                Material
                <select
                  aria-label="Filament material"
                  value={form.material}
                  onChange={(e) => set({ material: e.target.value })}
                >
                  {form.material &&
                    !(MATERIALS as readonly string[]).includes(
                      form.material,
                    ) && <option>{form.material}</option>}
                  {MATERIALS.map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="inline">
              <label className="field">
                Colour
                <span className="colourpair">
                  <input
                    type="color"
                    aria-label="Filament colour picker"
                    value={
                      /^#[0-9a-f]{6}$/i.test(form.hex)
                        ? form.hex.toLowerCase()
                        : '#808080'
                    }
                    onChange={(e) => set({ hex: e.target.value })}
                  />
                  <input
                    aria-label="Filament colour"
                    value={form.hex}
                    onChange={(e) => set({ hex: e.target.value })}
                  />
                </span>
              </label>
              <label className="field grow">
                TD in mm (optional)
                <input
                  type="number"
                  step="0.05"
                  min="0.05"
                  aria-label="Filament TD"
                  placeholder="unknown"
                  value={form.td}
                  onChange={(e) => set({ td: e.target.value })}
                />
              </label>
            </div>
            <p className="note">
              TD (transmission distance) is on some spool labels or measured
              with a TD-1 tester. Leave it empty to let the preview estimate it.
            </p>
            <div className="inline">
              <label className="field grow">
                See-through
                <select
                  aria-label="Filament see-through"
                  value={form.see}
                  onChange={(e) =>
                    set({ see: e.target.value as FilamentForm['see'] })
                  }
                >
                  <option value="opaque">Not see-through</option>
                  <option value="clear">Clear</option>
                  <option value="tinted">Tinted</option>
                </select>
              </label>
              {form.see !== 'opaque' && (
                <label className="field grow">
                  Fades over (mm)
                  <input
                    type="number"
                    step="0.1"
                    min="0.1"
                    aria-label="Filament attenuation"
                    placeholder="optional"
                    value={form.attenuation}
                    onChange={(e) => set({ attenuation: e.target.value })}
                  />
                </label>
              )}
            </div>
            {form.see !== 'opaque' && (
              <p className="note">
                Saved with the filament. The preview does not use it yet; it
                follows the colour and TD.
              </p>
            )}
            {problems
              .filter((p) => form.name !== '' || !/name/.test(p))
              .map((p) => (
                <div className="error" key={p} role="alert">
                  {p}
                </div>
              ))}
            <div className="actions wrap">
              <button type="submit" disabled={problems.length > 0}>
                Use this filament
              </button>
              <button
                type="button"
                className="ghost"
                onClick={() => setView('list')}
              >
                Back to search
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
