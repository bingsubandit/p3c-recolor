import { useEffect, useRef, useState } from 'react';
import { deltaE00, hexToLin, linToLab, type RGB } from '../lib/color';
import { PRINT_TOLERANCE_DE } from '../lib/matchLevel';
import type { Transparency } from '../lib/palette';
import { LinkButton, Slider, StatusSymbol, TextField } from '../ui';
import { Icon } from './Icon';
import type { Row } from './PalettePanel';

/** A drag or typing is sent on once it rests this long (and on release), as in the colour picker. */
const REST_MS = 150;

/** Whether the two percentages of a part of the colour `hex` look different over black (design section 3). */
function visiblyOff(hex: string, wish: number, reached: number): boolean {
  const lin = hexToLin(hex);
  const over = (p: number) =>
    linToLab(lin.map((v) => v * (1 - p / 100)) as RGB);
  return deltaE00(over(wish), over(reached)) > PRINT_TOLERANCE_DE;
}

/**
 * The transparency of a solid part, one percentage beside its colour (design section 7). The slider stays on the
 * wish; a mark on its track shows what the print reaches.
 */
export function TransparencyControl({
  row,
  onChange,
  onAddFilament,
}: {
  row: Row;
  onChange: (id: number, t: Transparency | undefined) => void;
  onAddFilament?: () => void;
}) {
  const t = row.transparency;
  const info = row.seeThrough;
  const wish = t ? (t.percent ?? info?.wish ?? 0) : 0;
  const [draft, setDraft] = useState<number | null>(null);
  const send = useRef<() => void>(() => {});
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const flush = () => {
    clearTimeout(timer.current);
    send.current();
    send.current = () => {};
  };
  // another row, or a value from elsewhere (undo), replaces the draft
  useEffect(() => setDraft(null), [row.id, wish]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const move = (value: number) => {
    const percent = Math.round(Math.min(100, Math.max(0, value)));
    setDraft(percent);
    send.current = () => {
      if (percent === wish) return;
      onChange(
        row.id,
        percent === 0
          ? undefined
          : {
              kind: t?.kind ?? 'clear',
              percent,
              thicknessMm: t?.thicknessMm,
            },
      );
    };
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, REST_MS);
  };
  const shown = draft ?? wish;
  const spool = !info || info.candidates.length > 0;
  // what the chosen mix reaches, an opaque one too; nothing to say without a spool or before an estimate
  const reached = t && spool ? info?.reached : undefined;
  const name = `Transparency ${shown} percent${reached === undefined ? '' : `, print reaches ${reached} percent`}`;
  return (
    <div className="transparency" data-testid="transparency">
      <div className="seerow">
        <Icon name="droplets" />
        <span className="seelabel">Transparency</span>
        <TextField
          type="number"
          unit="%"
          min={0}
          max={100}
          step={1}
          aria-label="Transparency in percent"
          value={shown}
          onChange={(e) => move(+e.target.value)}
          onBlur={flush}
        />
      </div>
      <Slider
        aria-label="Transparency"
        aria-valuetext={name}
        step={5}
        value={shown}
        mark={reached}
        onChange={(e) => move(+e.target.value)}
        onPointerUp={flush}
        onKeyUp={flush}
      />
      {t && !spool && (
        <p className="note warn" role="status">
          <StatusSymbol kind="warn" /> Prints opaque: no transparent filament{' '}
          {onAddFilament && (
            <LinkButton onClick={onAddFilament}>Add filament</LinkButton>
          )}
        </p>
      )}
      {t && spool && reached !== undefined && (
        <>
          {visiblyOff(row.target, wish, reached) && (
            <p className="note" role="status">
              Closest: {reached} %
            </p>
          )}
          {info?.tintHelps && (
            <p className="note" role="status">
              A transparent filament in this colour gets closer.
            </p>
          )}
          <p className="note" data-testid="see-estimate">
            <StatusSymbol kind="estimate" /> Estimate
          </p>
        </>
      )}
      {t && typeof t.thicknessMm === 'number' && (
        <p className="note">
          Thickness {t.thicknessMm} mm{' '}
          <LinkButton
            onClick={() => onChange(row.id, { ...t, thicknessMm: undefined })}
          >
            Reset
          </LinkButton>
        </p>
      )}
    </div>
  );
}
