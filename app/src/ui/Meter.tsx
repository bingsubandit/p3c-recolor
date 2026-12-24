import { matchLevel } from '../lib/matchLevel';
import type { Recipe } from '../lib/types';
import type { MixFilament } from '../components/PalettePanel';

/** Colour class of a meter: 3 to 5 bars teal, 2 amber, 1 red. */
const tone = (bars: number): 'good' | 'mid' | 'bad' =>
  bars >= 3 ? 'good' : bars === 2 ? 'mid' : 'bad';

/**
 * Match meter: five rising bars, the filled ones being the level of the match between the target and the colour
 * that will print (matchLevel `bars`). The words are in the tooltip and the accessible name only.
 */
export function Meter({
  de,
  extra,
  withLabel = false,
}: {
  de: number;
  /** more tooltip text, e.g. that the prediction is less certain */
  extra?: string;
  /** show the level word next to the bars (inspector) */
  withLabel?: boolean;
}) {
  const m = matchLevel(de);
  const tip = `${m.label} (ΔE00 ${de.toFixed(1)}): how close the predicted print is to the target colour.${m.far ? ' The set cannot reach this colour; the closest mix is shown.' : ''}${extra ? ' ' + extra : ''}`;
  return (
    <span
      className={`meter ${tone(m.bars)}`}
      data-bars={m.bars}
      data-tip={tip}
      data-tip-pos="end"
    >
      <span
        className="bars"
        role="img"
        aria-label={`${m.label}, level ${m.bars} of 5`}
      >
        {[1, 2, 3, 4, 5].map((i) => (
          <i
            key={i}
            className={i <= m.bars ? 'on' : ''}
            style={{ height: 4 + i * 2 }}
          />
        ))}
      </span>
      {withLabel && <span className="mlabel">{m.label}</span>}
    </span>
  );
}

const lum = (hex: string) => {
  const n = parseInt(hex.slice(1, 7), 16);
  if (Number.isNaN(n)) return 1;
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255);
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};

const nameOf = (filaments: MixFilament[] | undefined, slot: number) =>
  filaments?.find((f) => f.slot === slot)?.name ?? `Filament ${slot}`;

/** "Magenta 65 percent, Yellow 35 percent" */
export function mixLabel(recipe: Recipe, filaments?: MixFilament[]): string {
  return recipe.slots
    .map(
      (s, i) =>
        `${nameOf(filaments, s)} ${Math.round(recipe.ratios[i] * 100)} percent`,
    )
    .join(', ');
}

/** The mix as a bar of segments in the filament colours; a segment's tooltip has the full name and the share. */
export function MixBar({
  recipe,
  filaments,
  large = false,
}: {
  recipe: Recipe;
  filaments?: MixFilament[];
  /** the inspector's bar: the share is written inside each segment */
  large?: boolean;
}) {
  return (
    <span
      className={`mixbar ${large ? 'large' : ''}`}
      role="img"
      aria-label={mixLabel(recipe, filaments)}
    >
      {recipe.slots.map((s, i) => {
        const hex = filaments?.find((f) => f.slot === s)?.hex ?? '#888888';
        const pct = Math.round(recipe.ratios[i] * 100);
        return (
          <span
            key={s}
            className="seg"
            style={{
              flexGrow: recipe.ratios[i],
              background: hex,
              color: lum(hex) > 0.4 ? '#1d1d1c' : '#ffffff',
            }}
            title={`${nameOf(filaments, s)} ${pct}%`}
          >
            {large && recipe.ratios[i] >= 0.12 ? `${pct}%` : ''}
          </span>
        );
      })}
    </span>
  );
}
