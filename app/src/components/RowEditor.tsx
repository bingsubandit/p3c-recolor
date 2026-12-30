import { linToHex, linToLab } from '../lib/color';
import { checkerDark } from '../lib/checker';
import { seeOptions } from '../lib/onestep/seeMatch';
import type { Transparency } from '../lib/palette';
import { FALLBACK_THICKNESS_MM } from '../lib/seeThrough';
import { currentSheet, reachedPercent } from '../lib/sheetOf';
import { TransparencyControl } from './Transparency';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { darkHex, getDarkVersion, subscribeDark } from '../lib/calibratedDark';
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
} from '../ui';
import { hexToLin } from '../lib/color';
import * as C from '../lib/corrections';
import { moveRecipe } from '../lib/customMix';
import { MAX_COMPONENTS } from '../lib/filaments';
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
import {
  type MixFilament,
  type Row,
  wantedDark,
  wantedPercent,
} from './PalettePanel';

interface Props {
  row: Row;
  params: OptimizerParams;
  mixFilaments?: MixFilament[];
  onPick: (id: number, recipe: Recipe) => void;
  onTarget: (id: number, hex: string) => void;
  onEditing: (open: boolean) => void;
  /** a colour being dragged, not yet solved (null: the mix is up to date) */
  onPreview?: (id: number, hex: string | null) => void;
  /** a dragged colour waits for its mix: the mix shown is the previous one */
  updating?: boolean;
  onResetTarget?: (id: number) => void;
  onCustomMix?: (id: number, recipe: Recipe) => void;
  onTransparency?: (id: number, t: Transparency | undefined) => void;
  onAddFilament?: () => void;
  /** more tooltip text for the meters (the prediction is less certain) */
  uncertain?: (recipe: Recipe) => string;
}

/** The sections of the inspector for one colour: what it should be, how it is printed, and how a print came out. */
export function RowEditor({
  row,
  params,
  mixFilaments,
  onPick,
  onTarget,
  onEditing,
  onPreview,
  updating,
  onResetTarget,
  onCustomMix,
  onTransparency,
  onAddFilament,
  uncertain,
}: Props) {
  const key = recipeKey(row.recipe);
  const corrected = C.isCorrected(key);
  const pickMix = (recipe: Recipe) => (onCustomMix ?? onPick)(row.id, recipe);
  return (
    <div className="roweditor">
      <Disclosure
        title="Colour to match"
        icon="target"
        defaultOpen
        className="rsec wanted"
      >
        <WantedColour
          row={row}
          onTarget={onTarget}
          onEditing={onEditing}
          onPreview={onPreview}
          onResetTarget={onResetTarget}
        />
        {row.kind === 'part' && onTransparency && (
          <TransparencyControl
            row={row}
            onChange={onTransparency}
            onAddFilament={onAddFilament}
          />
        )}
      </Disclosure>
      <Disclosure
        title="How it's printed"
        icon="layers"
        aside={updating ? 'updating…' : undefined}
        defaultOpen
        className="rsec how"
      >
        <MixBar recipe={row.recipe} filaments={mixFilaments} large />
        {onCustomMix && mixFilaments && (
          <MixEditor
            row={row}
            filaments={mixFilaments}
            onChange={onCustomMix}
          />
        )}
        {row.seeThrough?.slot === undefined ? (
          <MixOptions
            row={row}
            params={params}
            filaments={mixFilaments}
            onPick={pickMix}
            uncertain={uncertain}
          />
        ) : (
          <SeeMixOptions row={row} filaments={mixFilaments} onPick={pickMix} />
        )}
      </Disclosure>
      <Disclosure
        title="After printing"
        icon="camera"
        aside={corrected ? 'matched to your print' : undefined}
        className="rsec after"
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
  onPreview,
  onResetTarget,
}: Pick<
  Props,
  'row' | 'onTarget' | 'onEditing' | 'onPreview' | 'onResetTarget'
>) {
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
        key={row.id}
        target={row.target}
        percent={wantedPercent(row)}
        onPreview={(hex) => onPreview?.(row.id, hex)}
        onPick={(hex) => onTarget(row.id, hex)}
        onOpen={onEditing}
      />
      <TextField
        className={`hexfield ${bad ? 'bad' : ''}`}
        aria-label="Colour to match, hex"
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
      {onResetTarget && differs && (
        <LinkButton onClick={() => onResetTarget(row.id)}>Reset</LinkButton>
      )}
    </div>
  );
}

/** A drag in the picker sends the colour on once the pointer rests this long (and always on release). */
export const PICK_IDLE_MS = 150;

/**
 * The native colour picker of the target. While it is open it holds its own value, so the app never writes a
 * derived one (a merged row's mean, an upper-case copy) back into it. Every step of a drag only shows the
 * colour (`onPreview`, at most once per frame); the colour is sent on (`onPick`, which solves the mix) when the
 * drag rests and on release.
 */
function TargetPicker({
  target,
  percent,
  onPick,
  onOpen,
  onPreview,
}: {
  target: string;
  /** wanted transparency of the part */
  percent: number;
  onPick: (hex: string) => void;
  onOpen: (open: boolean) => void;
  onPreview: (hex: string | null) => void;
}) {
  useSyncExternalStore(subscribeDark, getDarkVersion);
  const [draft, setDraft] = useState<string | null>(null);
  const pending = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const frame = useRef(0);
  const cb = useRef({ onPick, onPreview, onOpen });
  cb.current = { onPick, onPreview, onOpen };
  const flush = () => {
    clearTimeout(timer.current);
    const hex = pending.current;
    pending.current = null;
    cancelAnimationFrame(frame.current);
    frame.current = 0;
    if (!hex) return;
    cb.current.onPick(hex);
    // the mix has landed: the model shows its predicted colour again
    cb.current.onPreview(null);
  };
  const end = () => {
    flush();
    setDraft(null);
    cb.current.onOpen(false);
  };
  const endRef = useRef(end);
  endRef.current = end;
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const el = ref.current;
    const onChange = () => endRef.current();
    el?.addEventListener('change', onChange);
    return () => {
      el?.removeEventListener('change', onChange);
      // closed mid-drag: the last colour still counts
      flush();
    };
  }, []);
  return (
    <ColorPicker
      ref={ref}
      size="lg"
      color={draft ?? target}
      dark={wantedDark(draft ?? target, percent)}
      aria-label="Colour to match"
      value={draft ?? target.toLowerCase()}
      onChange={(e) => {
        const hex = e.target.value.toLowerCase();
        if (e.nativeEvent.type === 'change') {
          pending.current = hex.toUpperCase();
          flush();
          return;
        }
        setDraft(hex);
        cb.current.onOpen(true);
        pending.current = hex.toUpperCase();
        clearTimeout(timer.current);
        timer.current = setTimeout(flush, PICK_IDLE_MS);
        if (!frame.current)
          frame.current = requestAnimationFrame(() => {
            frame.current = 0;
            if (pending.current) cb.current.onPreview(pending.current);
          });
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
                <Swatch color={a.previewHex} dark={darkHex(a.recipe)} />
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
  const list = filaments.filter((f) => !f.calibrationOnly);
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
                  ? 'Max 3 filaments: set one to 0% first'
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

/** The other mixes of a transparent part: the closest, the most transparent and the best coloured. */
function SeeMixOptions({
  row,
  filaments,
  onPick,
}: {
  row: Row;
  filaments?: MixFilament[];
  onPick: (recipe: Recipe) => void;
}) {
  const { wish, thicknessMm } = row.seeThrough!;
  const options = useMemo(() => {
    const lin = hexToLin(row.target);
    const chord = row.chordMm ?? 0;
    const sheet = currentSheet();
    const mm = thicknessMm ?? FALLBACK_THICKNESS_MM;
    return seeOptions(
      linToLab(lin),
      lin,
      { percent: wish ?? 0, mm, chord },
      sheet,
      5,
    ).map((o) => ({ ...o, pair: sheet(o.recipe, mm, chord) }));
  }, [row.target, row.chordMm, row.previewHex, wish, thicknessMm]);
  const cur = recipeKey(row.recipe);
  return (
    <>
      <h5 className="caps">Other options</h5>
      <ul className="alts" aria-label="Mix options">
        {options.map((o) => {
          const k = recipeKey(o.recipe);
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
                aria-label={`Use ${mixLabel(o.recipe, filaments)}, ${reachedPercent(o.pair)} percent transparent`}
                onClick={() => onPick(o.recipe)}
              >
                <Swatch
                  color={linToHex(o.pair.white)}
                  dark={
                    reachedPercent(o.pair) > 0
                      ? linToHex(checkerDark(o.pair))
                      : undefined
                  }
                />
                <MixBar recipe={o.recipe} filaments={filaments} />
                <span>{reachedPercent(o.pair)} %</span>
                <Meter de={o.colour} />
              </Button>
            </li>
          );
        })}
      </ul>
    </>
  );
}
