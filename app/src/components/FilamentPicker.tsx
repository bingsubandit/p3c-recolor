import { useEffect, useMemo, useRef, useState } from 'react';
import type { SetFilament } from '../lib/filaments';
import {
  loadOpenPrintTag,
  searchFilaments,
  type OpenPrintTagEntry,
} from '../lib/filaments/openprinttag';
import {
  MATERIALS,
  blankForm,
  formOf,
  formProblems,
  fromEntry,
  fromForm,
  type FilamentForm,
} from '../lib/filaments/slotEdit';

const SHOWN = 60;

/** Search box over the bundled OpenPrintTag data, or the custom filament editor, for one slot. */
export function FilamentPicker({
  slot,
  current,
  canRemove,
  onApply,
  onRemove,
  onClose,
  debugDark,
}: {
  /** 1-based slot */
  slot: number;
  current: SetFilament;
  canRemove: boolean;
  onApply: (f: SetFilament) => void;
  onRemove: () => void;
  onClose: () => void;
  /** ?debug only: the model-limit override of the dark / opaque role */
  debugDark?: { checked: boolean; onChange: (v: boolean) => void };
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

  const all = loadOpenPrintTag();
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
  const found = useMemo(() => {
    const r = searchFilaments(query, { material: material || undefined });
    return r.filter(
      (e) => (!brand || e.brand === brand) && (!hasTd || e.td !== undefined),
    );
  }, [query, material, brand, hasTd]);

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
            {debugDark && (
              <label className="check">
                <input
                  type="checkbox"
                  aria-label={`Dark or opaque filament ${slot}`}
                  checked={debugDark.checked}
                  onChange={(e) => debugDark.onChange(e.target.checked)}
                />
                debug: treat as dark / opaque
              </label>
            )}
            <input
              ref={search}
              type="search"
              aria-label="Search filaments"
              placeholder="Search brand, name or colour (for example “Prusament galaxy black”)"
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
                      {e.td === undefined ? 'TD unknown' : `TD ${e.td}`}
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
