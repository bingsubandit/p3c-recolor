import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { hexToLin, linToHex } from '../lib/color';
import * as C from '../lib/corrections';
import { moveRecipe, minMixShare } from '../lib/customMix';
import { MAX_COMPONENTS } from '../lib/filaments';
import { matchLevel } from '../lib/matchLevel';
import { materialOf } from '../lib/materials';
import {
  optimizeColor,
  predictedLin,
  recipeKey,
  recipeText,
  type OptimizerParams,
} from '../lib/optimizer';
import type { Recipe } from '../lib/types';
import type { MixFilament, Row } from './PalettePanel';

/** Match level as a badge; the dE00 number is in the tooltip. */
export function LevelBadge({ de }: { de: number }) {
  const m = matchLevel(de);
  return (
    <span
      className={`badge ${m.cls}`}
      title={`ΔE00 ${de.toFixed(1)}: how far the predicted print is from the wanted colour (0 is identical).${m.far ? ' The set cannot reach this colour; the closest mix is shown.' : ''}`}
    >
      {m.label}
      {m.far && (
        <b className="unreach" aria-label="out of reach">
          {' '}
          !
        </b>
      )}
    </span>
  );
}

/** A section heading with its one-line "what this changes". */
function Section({
  title,
  changes,
  children,
  className = '',
}: {
  title: string;
  changes: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`rsec ${className}`}>
      <h4>{title}</h4>
      <p className="rhint">{changes}</p>
      {children}
    </section>
  );
}

/** A collapsed-by-default block: its content is not rendered until it is opened. */
function Disclosure({
  label,
  children,
  hint,
  className = '',
}: {
  label: string;
  hint?: string;
  children: ReactNode;
  className?: string;
}) {
  const [on, setOn] = useState(false);
  const id = useId();
  return (
    <div className={`disc ${on ? 'on' : ''} ${className}`}>
      <button
        type="button"
        className="disc-btn"
        aria-expanded={on}
        aria-controls={id}
        onClick={() => setOn(!on)}
      >
        <span className="caret" aria-hidden="true">
          {on ? '▾' : '▸'}
        </span>
        {label}
        {hint && <span className="disc-hint">{hint}</span>}
      </button>
      {on && <div id={id}>{children}</div>}
    </div>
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
  onResetMix?: (id: number) => void;
}

/**
 * The expanded row of a colour layer: three sections, each saying what it changes.
 *  - Target colour: the target only.
 *  - How it's printed: the recipe only (a mix option, the sliders, back to automatic).
 *  - After printing: the correction of the predicted print of this mix; neither target nor recipe.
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
  onResetMix,
}: Props) {
  const key = recipeKey(row.recipe);
  const corrected = C.isCorrected(key);
  const pickMix = (recipe: Recipe) => (onCustomMix ?? onPick)(row.id, recipe);
  return (
    <div className="roweditor">
      <Section
        title="Target colour"
        changes="The colour you want on the model, as the model has it or as you set it. The mix is solved again for it."
        className="wanted"
      >
        <WantedColour
          row={row}
          onTarget={onTarget}
          onEditing={onEditing}
          onResetTarget={onResetTarget}
        />
      </Section>
      <Section
        title="How it's printed"
        changes="Which filaments are mixed. The wanted colour stays as it is."
        className="how"
      >
        <h5>Mix options</h5>
        <MixOptions row={row} params={params} onPick={pickMix} />
        {onCustomMix && mixFilaments && (
          <Disclosure label="Fine-tune mix" className="finetune">
            <MixEditor
              row={row}
              filaments={mixFilaments}
              onChange={onCustomMix}
            />
          </Disclosure>
        )}
        {onResetMix && (
          <div className="rbtns">
            <button
              type="button"
              className="ghost small"
              disabled={!row.custom && !row.locked}
              title="Let the optimiser choose this mix again and unlock the layer"
              onClick={() => onResetMix(row.id)}
            >
              Back to automatic
            </button>
          </div>
        )}
      </Section>
      <Disclosure
        label="After printing: my print looks different"
        hint={corrected ? 'print correction applied' : undefined}
        className="after"
      >
        <AfterPrinting recipe={row.recipe} />
      </Disclosure>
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

/** The best mixes for the wanted colour, five first. Clicking one uses it and locks the row. */
function MixOptions({
  row,
  params,
  onPick,
}: {
  row: Row;
  params: OptimizerParams;
  onPick: (recipe: Recipe) => void;
}) {
  const [all, setAll] = useState(false);
  const alts = useMemo(
    () => optimizeColor(row.target, params).alternatives,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [row.target, params, row.previewHex],
  );
  const cur = recipeKey(row.recipe);
  const shown = all ? alts : alts.slice(0, 5);
  return (
    <>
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
                onClick={() => onPick(a.recipe)}
              >
                <span
                  className="sw bordered"
                  style={{ background: a.previewHex }}
                  aria-hidden="true"
                />
                <span className="recipe">{recipeText(a.recipe)}</span>
                <LevelBadge de={a.de} />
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
  const lvl = matchLevel(row.de);
  return (
    <div className="custommix">
      <div className="adjhead">
        <span
          className="sw bordered"
          style={{ background: row.previewHex }}
          title="Predicted print of this mix"
          aria-label="Predicted print of this mix"
        />
        <span
          className="note"
          aria-label="Match of this mix"
          title={`ΔE00 ${row.de.toFixed(1)}`}
        >
          {lvl.label}
        </span>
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
      <p className="rhint">
        Tell the app what your print of this mix looks like. This corrects the
        prediction for this mix; it does not change the wanted colour.
      </p>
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
