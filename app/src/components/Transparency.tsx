import { useEffect, useRef, useState } from 'react';
import { deltaE00, hexToLin, linToLab, type RGB } from '../lib/color';
import { PRINT_TOLERANCE_DE } from '../lib/matchLevel';
import type { Transparency } from '../lib/palette';
import { LinkButton, Slider, StatusSymbol, TextField } from '../ui';
import { Icon } from './Icon';
import type { Row } from './PalettePanel';

/** Typing is sent on once it rests this long, as in the colour picker's field. */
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
  /** the value waiting to be sent, and the one last sent */
  const next = useRef<number | null>(null);
  const sent = useRef(wish);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const frame = useRef(0);
  // what 0 takes away, for the way back up in the same drag
  const held = useRef(t);
  if (t) held.current = t;
  const flush = () => {
    clearTimeout(timer.current);
    cancelAnimationFrame(frame.current);
    frame.current = 0;
    const percent = next.current;
    next.current = null;
    if (percent === null || percent === sent.current) return;
    sent.current = percent;
    onChange(
      row.id,
      percent === 0
        ? undefined
        : {
            kind: held.current?.kind ?? 'clear',
            percent,
            thicknessMm: held.current?.thicknessMm,
          },
    );
  };
  // a frame or a timer runs after later renders: it must see their `row` and `onChange`
  const latest = useRef(flush);
  latest.current = flush;
  // another row, or a value from elsewhere (undo), replaces the draft; our own coming back does not
  useEffect(() => {
    if (wish === sent.current) return;
    sent.current = wish;
    next.current = null;
    setDraft(null);
  }, [wish]);
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      cancelAnimationFrame(frame.current);
    },
    [],
  );
  const take = (value: number) => {
    const percent = Math.round(Math.min(100, Math.max(0, value)));
    setDraft(percent);
    next.current = percent;
    clearTimeout(timer.current);
  };
  /** the slider: the picture follows while it is dragged, at most once per frame */
  const drag = (value: number) => {
    take(value);
    frame.current ||= requestAnimationFrame(() => latest.current());
  };
  /** the field: half-typed numbers are not sent */
  const type = (value: number) => {
    take(value);
    timer.current = setTimeout(() => latest.current(), REST_MS);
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
          onChange={(e) => type(+e.target.value)}
          onBlur={flush}
        />
      </div>
      <Slider
        aria-label="Transparency"
        aria-valuetext={name}
        step={5}
        value={shown}
        mark={reached}
        onChange={(e) => drag(+e.target.value)}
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
