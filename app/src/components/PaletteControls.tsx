/**
 * How the palette is mixed: its size, and simpler mixes or closer colour. The palette header shows them on a
 * desktop, the sheet's settings page on a phone.
 */
import type { PaletteState } from '../lib/palette';
import type { MatchMode } from '../lib/optimizer';
import { LAMBDA_MAX } from '../lib/onestep/solve';
import { Button } from '../ui/Button';
import { Segmented } from '../ui/Choice';
import { Example } from '../ui/Example';
import { Slider } from '../ui/Slider';
import { ErrorCurve } from './ErrorCurve';
import type { ComponentProps } from 'react';

export function SizeControls({
  pal,
  sizeMax,
  cost,
  curve,
  edit,
  onRemix,
}: {
  pal: PaletteState;
  sizeMax: number;
  cost: ComponentProps<typeof ErrorCurve>['now'];
  curve: ComponentProps<typeof ErrorCurve>['compute'];
  edit: (
    label: string,
    next: PaletteState,
    o: { solve: 'all'; key: string },
  ) => void;
  onRemix: () => void;
}) {
  return (
    <div className="setpop">
      <label>
        Palette size:{' '}
        <b>
          {pal.size == null
            ? 'no limit'
            : `${pal.size} mixed colour${pal.size === 1 ? '' : 's'}`}
        </b>
        <Slider
          min={0}
          max={sizeMax}
          step={1}
          value={pal.size ?? sizeMax}
          aria-label="Palette size"
          onChange={(e) => {
            const v = +e.target.value;
            edit(
              'Palette size',
              { ...pal, size: v >= sizeMax ? null : v },
              { solve: 'all', key: 'size' },
            );
          }}
        />
      </label>
      <ErrorCurve
        now={cost}
        compute={curve}
        size={pal.size ?? null}
        max={sizeMax}
      />
      <Button
        icon="rotate-ccw"
        title="Kept mixes stay as they are"
        onClick={onRemix}
      >
        Re-mix all
      </Button>
    </div>
  );
}

export function MixControls({
  pal,
  matchMode,
  onSimpler,
  onMatchMode,
  keptEdits,
  noMixChanged,
  textured,
  paletteColors,
  maxColors,
  holdTex,
  onPaletteColors,
}: {
  pal: PaletteState;
  matchMode: MatchMode | undefined;
  onSimpler: (lambda: number) => void;
  onMatchMode: (mode: MatchMode, text: string) => void;
  keptEdits: MatchMode | null;
  noMixChanged: boolean;
  textured: boolean;
  paletteColors: number;
  maxColors: number;
  holdTex: { onPointerDown: () => void; onKeyDown: () => void };
  onPaletteColors: (n: number) => void;
}) {
  return (
    <div className="palctl">
      <label className="sliderrow">
        <span className="two">
          <span>Simpler mixes</span>
          <span>Closer colour</span>
        </span>
        <Slider
          aria-label="Simpler mixes or closer colour"
          min={0}
          max={LAMBDA_MAX}
          step={0.05}
          value={LAMBDA_MAX - (pal.lambda ?? 0)}
          onChange={(e) => onSimpler(Math.max(0, LAMBDA_MAX - +e.target.value))}
        />
      </label>
      <div className="matchmode">
        <span aria-hidden="true">Match colours</span>
        <Segmented
          name="Match colours"
          value={matchMode ?? 'baseline'}
          onChange={(v) =>
            onMatchMode(v, v === 'baseline' ? 'Keep hue' : 'Closest colour')
          }
          options={[
            {
              value: 'baseline',
              label: 'Keep hue',
              picture: <Example kind="hue" />,
            },
            {
              value: 'none',
              label: 'Closest colour',
              picture: <Example kind="near" />,
            },
          ]}
        />
        {keptEdits === (matchMode ?? 'baseline') && (
          <p className="hint" role="status">
            Colour edits kept; texture colours not redone.
          </p>
        )}
        {noMixChanged && (
          <p className="hint" role="status">
            No mix changed.
          </p>
        )}
      </div>
      {textured && (
        <label className="sliderrow">
          <span className="two">
            <span>
              Palette colours: <b>{paletteColors}</b>
            </span>
          </span>
          <Slider
            aria-label="Palette colours"
            min={2}
            max={maxColors}
            step={1}
            value={paletteColors}
            {...holdTex}
            onChange={(e) => onPaletteColors(+e.target.value)}
          />
        </label>
      )}
    </div>
  );
}
