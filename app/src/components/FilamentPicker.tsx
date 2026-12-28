import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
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
import { ownFilaments, type OwnFilament } from '../lib/filaments/own';
import { filamentKey, identityOfLegacy } from '../lib/userState/identity';
import {
  Button,
  Checkbox,
  Chip,
  ColorPicker,
  Dialog,
  Field,
  SelectField,
  Spool,
  Swatch,
  TextField,
} from '../ui';
import '../styles/picker.css';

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
  menu,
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
  /** the calibration menu of the filament in the slot */
  menu?: ReactNode;
}) {
  const [view, setView] = useState<'list' | 'edit'>('list');
  const [editing, setEditing] = useState<'current' | 'new'>('new');
  const [form, setForm] = useState<FilamentForm>(blankForm);
  const [query, setQuery] = useState('');
  const [material, setMaterial] = useState('');
  const [brand, setBrand] = useState('');
  const [hasTd, setHasTd] = useState(false);
  const [showTd, setShowTd] = useState(false);
  const formId = useId();
  const search = useRef<HTMLInputElement>(null);

  // after the dialog has taken the focus
  useEffect(() => {
    search.current?.focus();
  }, []);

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
  const own = useMemo(() => {
    const now = filamentKey(identityOfLegacy(current));
    return new Map<OpenPrintTagEntry, OwnFilament>(
      ownFilaments()
        .filter((o) => filamentKey(identityOfLegacy(o.filament)) !== now)
        .map((o) => [
          {
            brand: o.filament.brand ?? '',
            name: o.filament.name,
            hex: o.filament.hex,
            material: o.filament.material,
            multiColor: false,
            td: o.filament.td,
            tdSource: o.filament.tdSource,
            tdAtLeast: o.filament.tdAtLeast,
          },
          o,
        ]),
    );
  }, [current]);
  const matching = new Set(
    searchFilaments(query, {
      material: material || undefined,
      entries: [...own.keys()],
    }),
  );
  const yours = [...own].filter(
    ([e]) =>
      matching.has(e) &&
      (!brand || e.brand === brand) &&
      (!hasTd || e.td !== undefined),
  );
  const edit = (which: 'current' | 'new') => {
    setEditing(which);
    setForm(which === 'current' ? formOf(current) : blankForm());
    setView('edit');
  };
  const problems = formProblems(form);
  const set = (patch: Partial<FilamentForm>) => setForm({ ...form, ...patch });

  const tdLine = (e: OpenPrintTagEntry) =>
    e.td === undefined
      ? 'TD unknown'
      : [tdText(e.td, e.tdAtLeast), tdSourceLabel(e.tdSource)]
          .filter(Boolean)
          .join(' · ');
  const row = (
    e: OpenPrintTagEntry,
    key: string,
    apply: () => void,
    mine?: OwnFilament,
  ) => (
    <li key={key}>
      <Button
        variant="quiet"
        row
        className="filament"
        aria-label={`${e.brand} ${e.name}${mine?.calibrated ? (mine.reference ? ', used as reference' : ', calibrated') : ''}`.trim()}
        aria-describedby={showTd ? `${formId}-${key}` : undefined}
        title={tdLine(e)}
        onClick={apply}
      >
        {mine ? (
          <Spool
            hex={mine.filament.hex}
            ring={mine.calibrated ? 'solid' : 'dashed'}
            size={32}
          />
        ) : (
          <Swatch color={e.hex ?? 'transparent'} />
        )}
        <span className="who">
          <b>{e.name}</b>
          <small className="ui-field-hint">
            {[e.brand, e.material].filter(Boolean).join(' · ')}
            {e.multiColor ? ' · first colour shown' : ''}
          </small>
          {showTd && (
            <small id={`${formId}-${key}`} className="ui-field-hint">
              {tdLine(e)}
            </small>
          )}
        </span>
        {mine?.calibrated && (
          <Chip tone="ok">
            {mine.reference ? 'Used as reference' : 'Calibrated'}
          </Chip>
        )}
      </Button>
    </li>
  );

  return (
    <Dialog
      title={`Filament for slot ${slot}`}
      className="picker"
      onClose={onClose}
      footer={
        view === 'list' ? (
          <>
            {canRemove && (
              <Button className="footstart" icon="trash" onClick={onRemove}>
                Remove this slot
              </Button>
            )}
            <Button onClick={() => edit('new')}>Custom filament…</Button>
          </>
        ) : (
          <>
            <Button className="footstart" onClick={() => setView('list')}>
              Back to search
            </Button>
            <Button
              variant="main"
              type="submit"
              form={formId}
              disabled={problems.length > 0}
            >
              Use this filament
            </Button>
          </>
        )
      }
    >
      {view === 'list' ? (
        <>
          <div className="curfil">
            <Swatch color={current.hex} />
            <span className="who">
              <b>{current.name}</b>
              <small className="ui-field-hint">
                {[current.brand, current.material].filter(Boolean).join(' · ')}
              </small>
            </span>
            <Button variant="quiet" size="sm" onClick={() => edit('current')}>
              Edit details
            </Button>
            {menu}
          </div>
          <TextField
            ref={search}
            type="search"
            aria-label="Search filaments"
            placeholder="Colour, brand or name"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <div className="filters">
            <SelectField
              aria-label="Brand"
              value={brand}
              onChange={(e) => setBrand(e.target.value)}
            >
              <option value="">All brands</option>
              {brands.map((b) => (
                <option key={b}>{b}</option>
              ))}
            </SelectField>
            <SelectField
              aria-label="Material"
              value={material}
              onChange={(e) => setMaterial(e.target.value)}
            >
              <option value="">All materials</option>
              {materials.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </SelectField>
            <Checkbox
              checked={hasTd}
              onChange={(e) => setHasTd(e.target.checked)}
            >
              Has TD
            </Checkbox>
            <Checkbox
              checked={showTd}
              onChange={(e) => setShowTd(e.target.checked)}
              title="Light distance (TD) and its source"
            >
              Show TD
            </Checkbox>
          </div>
          {failed && (
            <p className="note warn" role="status">
              Short list only: full list failed to load.{' '}
              <Button variant="quiet" size="sm" onClick={fetchFull}>
                Try again
              </Button>
            </p>
          )}
          {yours.length > 0 && (
            <>
              <h3>Yours</h3>
              <ul className="filaments" aria-label="Your filaments">
                {yours.map(([e, o], i) =>
                  row(
                    e,
                    `own${i}`,
                    () => {
                      // as for a filament of the list: the flag belongs to the spool being replaced
                      const { calibrationOnly: _, ...f } = o.filament;
                      onApply({ ...f, slot });
                    },
                    o,
                  ),
                )}
              </ul>
              <h3>All filaments</h3>
            </>
          )}
          <p className="ui-field-hint" role="status">
            {found.length} filament{found.length === 1 ? '' : 's'}
            {found.length > SHOWN ? `, first ${SHOWN} shown` : ''}
          </p>
          <ul className="filaments" aria-label="Matching filaments">
            {found
              .slice(0, SHOWN)
              .map((e, i) => row(e, `all${i}`, () => pick(e)))}
          </ul>
        </>
      ) : (
        <form
          id={formId}
          className="editor"
          onSubmit={(e) => {
            e.preventDefault();
            if (problems.length) return;
            const prev = editing === 'current' ? current : undefined;
            // the mark stays with the spool whose details are edited
            onApply({
              ...fromForm(slot, form, prev),
              ...(prev?.calibrationOnly ? { calibrationOnly: true } : {}),
            });
          }}
        >
          <Field label="Name">
            <TextField
              aria-label="Filament name"
              value={form.name}
              onChange={(e) => set({ name: e.target.value })}
              autoFocus
            />
          </Field>
          <div className="pair">
            <Field label="Brand (optional)">
              <TextField
                aria-label="Filament brand"
                value={form.brand}
                onChange={(e) => set({ brand: e.target.value })}
              />
            </Field>
            <Field label="Material">
              <SelectField
                aria-label="Filament material"
                value={form.material}
                onChange={(e) => set({ material: e.target.value })}
              >
                {form.material &&
                  !(MATERIALS as readonly string[]).includes(form.material) && (
                    <option>{form.material}</option>
                  )}
                {MATERIALS.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </SelectField>
            </Field>
          </div>
          <div className="pair">
            <div className="colourpair">
              <ColorPicker
                aria-label="Filament colour picker"
                color={form.hex}
                value={
                  /^#[0-9a-f]{6}$/i.test(form.hex)
                    ? form.hex.toLowerCase()
                    : '#808080'
                }
                onChange={(e) => set({ hex: e.target.value })}
              />
              <Field label="Colour">
                <TextField
                  aria-label="Filament colour"
                  value={form.hex}
                  onChange={(e) => set({ hex: e.target.value })}
                />
              </Field>
            </div>
            <Field
              label="TD in mm (optional)"
              hint="On some spool labels. Empty: estimated."
            >
              <TextField
                type="number"
                step="0.05"
                min="0.05"
                aria-label="Filament TD"
                placeholder="unknown"
                value={form.td}
                onChange={(e) => set({ td: e.target.value })}
              />
            </Field>
          </div>
          <div className="pair">
            <Field
              label="See-through"
              hint={
                form.see === 'opaque' ? undefined : 'Not used in preview yet.'
              }
            >
              <SelectField
                aria-label="Filament see-through"
                value={form.see}
                onChange={(e) =>
                  set({ see: e.target.value as FilamentForm['see'] })
                }
              >
                <option value="opaque">Not see-through</option>
                <option value="clear">Clear</option>
                <option value="tinted">Tinted</option>
              </SelectField>
            </Field>
            {form.see !== 'opaque' && (
              <Field label="Fades over (mm)">
                <TextField
                  type="number"
                  step="0.1"
                  min="0.1"
                  aria-label="Filament attenuation"
                  placeholder="optional"
                  value={form.attenuation}
                  onChange={(e) => set({ attenuation: e.target.value })}
                />
              </Field>
            )}
          </div>
          {editing === 'current' && onCalibrationOnly && (
            <Checkbox
              checked={!!current.calibrationOnly}
              disabled={lastToMix}
              title={
                lastToMix
                  ? 'Mixes need at least one filament.'
                  : 'Still on the calibration card'
              }
              onChange={(e) => onCalibrationOnly(e.target.checked)}
            >
              Don&apos;t use in mixes
            </Checkbox>
          )}
          {problems
            .filter((p) => form.name !== '' || !/name/.test(p))
            .map((p) => (
              <div className="ui-field-error" key={p} role="alert">
                {p}
              </div>
            ))}
        </form>
      )}
    </Dialog>
  );
}
