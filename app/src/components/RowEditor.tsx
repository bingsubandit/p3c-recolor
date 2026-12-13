import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Icon, type IconName } from './Icon';
import { Meter, MixBar, mixLabel } from './Meter';
import { hexToLin, linToHex } from '../lib/color';
import * as C from '../lib/corrections';
import { moveRecipe, minMixShare } from '../lib/customMix';
import { MAX_COMPONENTS } from '../lib/filaments';
import { materialOf } from '../lib/materials';
import {
  optimizeColor,
  predictedLin,
  recipeKey,
  type OptimizerParams,
} from '../lib/optimizer';
import type { Recipe } from '../lib/types';
import type { MixFilament, Row } from './PalettePanel';

/** A collapsible inspector section with its icon and a one-line "what this changes". */
function Sec({
  title,
  icon,
  changes,
  children,
  className = '',
  defaultOpen = true,
  hint,
}: {
  title: string;
  icon: IconName;
  changes: string;
  children: ReactNode;
  className?: string;
  defaultOpen?: boolean;
  hint?: string;
}) {
  const [on, setOn] = useState(defaultOpen);
  const id = useId();
  return (
    <section className={`rsec ${on ? 'on' : ''} ${className}`}>
      <h4>
        <button
          type="button"
          className="sechead"
          aria-expanded={on}
          aria-controls={id}
          onClick={() => setOn(!on)}
        >
          <Icon
            name="chevron-down"
            size={14}
            className={`chev ${on ? '' : 'shut'}`}
          />
          <Icon name={icon} size={16} />
          {title}
          {hint && <span className="disc-hint">{hint}</span>}
        </button>
      </h4>
      {on && (
        <div id={id} className="secbody">
          <p className="rhint">{changes}</p>
          {children}
        </div>
      )}
    </section>
  );
}

interface Props {
  row: Row;
  params: OptimizerParams;
  mixFilaments?: MixFilament[];
  onPick: (id: number, recipe: Recipe) => void;
  onTarget: (id: number, hex: string) => void;
  onEditing: (open: boolean) => void;
  onResetTarget?: (id: number) => void;
  onCustomMix?: (id: number, recipe: Recipe) => void;
  /** more tooltip text for the meters (the prediction is less certain) */
  uncertain?: (recipe: Recipe) => string;
}

/**
 * The three sections of the inspector for one colour, each saying what it changes.
 *  - Target colour: the target only.
 *  - How it's printed: the mix only (the sliders or another option; either keeps the mix, i.e. locks the row).
 *  - After printing: the correction of the predicted print of this mix; neither target nor mix.
 */
export function RowEditor({
  row,
  params,
  mixFilaments,
  onPick,
  onTarget,
  onEditing,
  onResetTarget,
  onCustomMix,
  uncertain,
}: Props) {
  const key = recipeKey(row.recipe);
  const corrected = C.isCorrected(key);
  const pickMix = (recipe: Recipe) => (onCustomMix ?? onPick)(row.id, recipe);
  return (
    <div className="roweditor">
      <Sec
        title="Target colour"
        icon="target"
        changes="The colour you want on the model, as the model has it or as you set it. The mix is solved again for it."
        className="wanted"
      >
        <WantedColour
          row={row}
          onTarget={onTarget}
          onEditing={onEditing}
          onResetTarget={onResetTarget}
        />
      </Sec>
      <Sec
        title="How it's printed"
        icon="layers"
        changes="Which filaments are mixed. Setting it by hand keeps the mix; the target stays as it is."
        className="how"
      >
        <MixBar recipe={row.recipe} filaments={mixFilaments} large />
        {onCustomMix && mixFilaments && (
          <MixEditor
            row={row}
            filaments={mixFilaments}
            onChange={onCustomMix}
          />
        )}
        <MixOptions
          row={row}
          params={params}
          filaments={mixFilaments}
          onPick={pickMix}
          uncertain={uncertain}
        />
      </Sec>
      <Sec
        title="After printing"
        icon="camera"
        changes="Tell the app what your print of this mix looks like. This corrects the prediction for this mix; it does not change the target colour."
        hint={corrected ? 'print correction applied' : undefined}
        className="after"
        defaultOpen={false}
      >
        <AfterPrinting recipe={row.recipe} />
      </Sec>
    </div>
  );
}

const HEX = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i;
/** '#abc', 'ABC' or '#aabbcc' to '#AABBCC'; undefined when it is not a colour. */
export function parseHex(text: string): string | undefined {
  const m = HEX.exec(text.trim());
  if (!m) return undefined;
  let h = m[1];
  if (h.length === 3) h = [...h].map((c) => c + c).join('');
  return '#' + h.toUpperCase();
}

function WantedColour({
  row,
  onTarget,
  onEditing,
  onResetTarget,
}: Pick<Props, 'row' | 'onTarget' | 'onEditing' | 'onResetTarget'>) {
  const [text, setText] = useState<string | null>(null);
  const bad = text !== null && !parseHex(text);
  // Enter with text that is not a colour keeps the field (marked invalid) so it can be fixed; blur drops it
  const commit = (leaving: boolean) => {
    const hex = text === null ? undefined : parseHex(text);
    if (hex && hex !== row.target.toUpperCase()) onTarget(row.id, hex);
    if (hex || leaving) setText(null);
  };
  const differs =
    row.modelTarget !== undefined &&
    row.modelTarget.toLowerCase() !== row.target.toLowerCase();
  return (
    <div className="wantrow">
      <label
        className="sw big bordered pick"
        style={{ background: row.target }}
        title="Pick the wanted colour"
      >
        <TargetPicker
          target={row.target}
          onPick={(hex) => onTarget(row.id, hex)}
          onOpen={onEditing}
        />
      </label>
      <input
        type="text"
        className={`hexfield ${bad ? 'bad' : ''}`}
        aria-label="Target colour hex"
        aria-invalid={bad}
        spellCheck={false}
        maxLength={7}
        value={text ?? row.target.toUpperCase()}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => commit(true)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit(false);
          else if (e.key === 'Escape') setText(null);
        }}
      />
      {onResetTarget && row.modelTarget !== undefined && (
        <button
          type="button"
          className="ghost small"
          disabled={!differs}
          title="Use the colour this layer has in the model again"
          onClick={() => onResetTarget(row.id)}
        >
          Back to model colour
        </button>
      )}
    </div>
  );
}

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
      aria-label="Target colour picker"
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

/** The best mixes for the target colour, best match first, five to start with. Clicking one uses it and keeps it. */
function MixOptions({
  row,
  params,
  filaments,
  onPick,
  uncertain,
}: {
  row: Row;
  params: OptimizerParams;
  filaments?: MixFilament[];
  onPick: (recipe: Recipe) => void;
  uncertain?: (recipe: Recipe) => string;
}) {
  const [all, setAll] = useState(false);
  const alts = useMemo(
    () =>
      [...optimizeColor(row.target, params).alternatives].sort(
        (a, b) => a.de - b.de,
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [row.target, params, row.previewHex],
  );
  const cur = recipeKey(row.recipe);
  const shown = all ? alts : alts.slice(0, 5);
  return (
    <>
      <h5 className="caps">Other options</h5>
      <ul className="alts" aria-label="Mix options">
        {shown.map((a) => {
          const k = recipeKey(a.recipe);
          return (
            <li
              key={k}
              className={k === cur ? 'sel' : ''}
              aria-current={k === cur ? 'true' : undefined}
            >
              <button
                type="button"
                className="altbtn"
                aria-label={`Use ${mixLabel(a.recipe, filaments)}`}
                onClick={() => onPick(a.recipe)}
              >
                <span
                  className="sw bordered"
                  style={{ background: a.previewHex }}
                  aria-hidden="true"
                />
                <MixBar recipe={a.recipe} filaments={filaments} />
                <Meter de={a.de} extra={uncertain?.(a.recipe)} />
              </button>
            </li>
          );
        })}
      </ul>
      {alts.length > 5 && (
        <button
          type="button"
          className="ghost small showmore"
          onClick={() => setAll(!all)}
        >
          {all ? 'Show fewer' : 'Show more'}
        </button>
      )}
    </>
  );
}

/**
 * Fine-tune: one slider per filament of the row's material. The sliders always sum to 100%; moving one
 * rescales the non-zero others in proportion. A mix snaps to a printable one of the active table (customMix.ts),
 * so the swatch and the match shown are the table's prediction, with no wait while dragging.
 */
function MixEditor({
  row,
  filaments,
  onChange,
}: {
  row: Row;
  filaments: MixFilament[];
  onChange: (id: number, recipe: Recipe) => void;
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
        {Math.round(minMixShare() * 100)}%, up to {MAX_COMPONENTS} filaments.
      </p>
    </div>
  );
}

const NUDGES: [C.Nudge, string][] = [
  ['lighter', 'Lighter'],
  ['darker', 'Darker'],
  ['warmer', 'Warmer'],
  ['cooler', 'Cooler'],
  ['moreSaturated', 'More saturated'],
  ['lessSaturated', 'Less saturated'],
];

/**
 * After printing: tell the app what a print of this mix looks like. The correction belongs to the recipe
 * (corrections.ts); it changes the prediction for the mix and nothing else.
 */
function AfterPrinting({ recipe }: { recipe: Recipe }) {
  const key = recipeKey(recipe);
  const corrected = C.isCorrected(key);
  const lin = C.getObserved(key) ?? predictedLin(recipe, 90);
  const set = (kind: C.Nudge) => C.setObserved(key, C.nudgeLin(lin, kind));
  return (
    <div className="afterprint">
      <ObservedPicker recipeKey={key} lin={lin} />
      <div className="nudges" role="group" aria-label="Nudge the print colour">
        {NUDGES.map(([k, label]) => (
          <button
            key={k}
            type="button"
            className="ghost small"
            onClick={() => set(k)}
          >
            {label}
          </button>
        ))}
      </div>
      {corrected && (
        <div className="rbtns">
          <button
            type="button"
            className="ghost small"
            onClick={() => C.reset(key)}
          >
            Reset
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * "Colour on my print". A picker fires `input` while the user drags and `change` when it closes. A correction
 * re-solves the recipe (corrections are keyed by recipe), so committing on every `input` made the recipe, and
 * with it this controlled swatch, switch under the open picker. The pick is held here while the picker is open
 * and committed once, on `change` (or blur), to the mix shown at that moment.
 */
function ObservedPicker({
  recipeKey: key,
  lin,
}: {
  recipeKey: string;
  lin: [number, number, number];
}) {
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
    <div className="wantrow">
      <label
        className="sw big bordered pick"
        style={{ background: linToHex(lin) }}
        title="Pick the colour you actually see on the printed swatch"
      >
        <input
          ref={pickerRef}
          type="color"
          aria-label="Colour on my print"
          value={draft ?? linToHex(lin).toLowerCase()}
          onInput={(e) => setDraft(e.currentTarget.value)}
          onBlur={() => commit(draft)}
        />
      </label>
      <span className="note">Colour on my print</span>
    </div>
  );
}
