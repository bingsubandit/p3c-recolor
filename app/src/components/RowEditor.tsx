import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Button,
  ColorPicker,
  Disclosure,
  LinkButton,
  Meter,
  MixBar,
  mixLabel,
  Slider,
  Swatch,
  TextField,
  type IconName,
} from '../ui';
import { hexToLin } from '../lib/color';
import * as C from '../lib/corrections';
import { moveRecipe, minMixShare } from '../lib/customMix';
import { MAX_COMPONENTS } from '../lib/filaments';
import { materialOf } from '../lib/materials';
import {
  optimizeColor,
  predictedLin,
  fromDisplayLin,
  toDisplayHex,
  toDisplayLin,
  recipeKey,
  type OptimizerParams,
} from '../lib/optimizer';
import type { Recipe } from '../lib/types';
import type { MixFilament, Row } from './PalettePanel';

/** A section of the inspector, with one line saying what it changes. */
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
  return (
    <Disclosure
      title={title}
      icon={icon}
      aside={hint}
      defaultOpen={defaultOpen}
      className={`rsec ${className}`}
    >
      <p className="rhint">{changes}</p>
      {children}
    </Disclosure>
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
        changes="Changes the target; the mix is solved again."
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
        changes="Changes the mix and keeps it; the target stays."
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
        changes="Say what your print looks like. This corrects the prediction; it does not change the target colour."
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
      <TargetPicker
        target={row.target}
        onPick={(hex) => onTarget(row.id, hex)}
        onOpen={onEditing}
      />
      <TextField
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
        <LinkButton
          disabled={!differs}
          title="Use the colour this layer has in the model again"
          onClick={() => onResetTarget(row.id)}
        >
          Back to model colour
        </LinkButton>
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
    <ColorPicker
      ref={ref}
      size="lg"
      color={target}
      title="Pick the wanted colour"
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
              <Button
                row
                variant="quiet"
                className="altbtn"
                selected={k === cur}
                aria-label={`Use ${mixLabel(a.recipe, filaments)}`}
                onClick={() => onPick(a.recipe)}
              >
                <Swatch color={a.previewHex} />
                <MixBar recipe={a.recipe} filaments={filaments} />
                <Meter de={a.de} extra={uncertain?.(a.recipe)} />
              </Button>
            </li>
          );
        })}
      </ul>
      {alts.length > 5 && (
        <LinkButton className="showmore" onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : 'Show more'}
        </LinkButton>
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
  const list = filaments.filter(
    (f) => materialOf(f) === mat && !f.calibrationOnly,
  );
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
            <Swatch color={f.hex} size="sm" round />
            <span className="mixname">{f.name}</span>
            <Slider
              fill={f.hex}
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
      <p className="rhint">
        Steps of 5%, at least {Math.round(minMixShare() * 100)}% each, up to{' '}
        {MAX_COMPONENTS} filaments.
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
  // picked and nudged as shown on screen, stored on the predictions' scale
  const nudged = (kind: C.Nudge) =>
    fromDisplayLin(C.nudgeLin(toDisplayLin(lin), kind));
  const set = (kind: C.Nudge) => C.setObserved(key, nudged(kind));
  return (
    <div className="afterprint">
      <ObservedPicker recipeKey={key} lin={lin} />
      <div className="nudges" role="group" aria-label="Nudge the print colour">
        {NUDGES.map(([k, label]) => (
          <Button key={k} size="sm" onClick={() => set(k)}>
            <Swatch color={toDisplayHex(nudged(k))} size="sm" />
            {label}
          </Button>
        ))}
      </div>
      {corrected && (
        <div className="rbtns">
          <LinkButton onClick={() => C.reset(key)}>Reset</LinkButton>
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
    if (hex) C.setObserved(key, fromDisplayLin(hexToLin(hex)));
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
      <ColorPicker
        ref={pickerRef}
        size="lg"
        color={toDisplayHex(lin)}
        title="Pick the colour you actually see on the printed swatch"
        aria-label="Colour on my print"
        value={draft ?? toDisplayHex(lin).toLowerCase()}
        onInput={(e) => setDraft(e.currentTarget.value)}
        onChange={() => {}}
        onBlur={() => commit(draft)}
      />
      <span className="rhint">Colour on my print</span>
    </div>
  );
}
