import type { Transparency } from '../lib/palette';
import type { Row } from './PalettePanel';
import { Icon } from './Icon';
import {
  Checkbox,
  Field,
  SelectField,
  StatusSymbol,
  Swatch,
  TextField,
} from '../ui';

/** See-through setting of a solid part: filament, thickness and what it is seen over. */
export function SeeThrough({
  row,
  onChange,
}: {
  row: Row;
  onChange: (id: number, t: Transparency | undefined) => void;
}) {
  const t = row.transparency;
  const info = row.seeThrough;
  const added = info?.mixes?.find((m) => m.slot === info.mix?.slot);
  const pct = (s: number) => Math.round(s * 100);
  return (
    <div className="seethrough">
      <div className="adjhead">
        <Checkbox
          checked={!!t}
          onChange={(e) =>
            onChange(row.id, e.target.checked ? { kind: 'clear' } : undefined)
          }
        >
          <Icon name="droplets" /> Transparent
        </Checkbox>
      </div>
      {t && (
        <div className="seefields">
          <Field inline label="Thickness">
            <TextField
              type="number"
              unit={
                typeof t.thicknessMm !== 'number' &&
                info?.thicknessMm !== undefined
                  ? 'mm, auto'
                  : 'mm'
              }
              min={0.1}
              step={0.5}
              aria-label="Transparency thickness in mm"
              placeholder={info?.thicknessMm?.toFixed(1) ?? 'auto'}
              value={typeof t.thicknessMm === 'number' ? t.thicknessMm : ''}
              onChange={(e) => {
                const v = e.target.value === '' ? 'auto' : +e.target.value;
                if (v === 'auto' || v > 0)
                  onChange(row.id, { ...t, thicknessMm: v });
              }}
            />
          </Field>
          <Field inline label="Behind">
            <SelectField
              aria-label="Transparency background"
              value={t.background ?? 'white'}
              onChange={(e) =>
                onChange(row.id, {
                  ...t,
                  background: e.target.value as 'white' | 'black' | 'backlit',
                })
              }
            >
              <option value="white">White</option>
              <option value="black">Black</option>
              <option value="backlit">Backlit</option>
            </SelectField>
          </Field>
          {info && info.candidates.length > 1 && (
            <Field inline label="Filament">
              <SelectField
                aria-label="Transparency filament"
                value={info.slot ?? ''}
                onChange={(e) =>
                  onChange(row.id, { ...t, slot: +e.target.value })
                }
              >
                {info.candidates.map((c) => (
                  <option key={c.slot} value={c.slot}>
                    {c.slot}: {c.name}
                  </option>
                ))}
              </SelectField>
            </Field>
          )}
          {info?.mixes && info.mixes.length > 0 && (
            <Field inline label="Add colour">
              <SelectField
                aria-label="Transparency added colour"
                value={added?.slot ?? ''}
                onChange={(e) => {
                  const m = info.mixes!.find((x) => x.slot === +e.target.value);
                  onChange(row.id, {
                    ...t,
                    mix: m && {
                      slot: m.slot,
                      share:
                        m.shares.find((s) => s === info.mix?.share) ??
                        m.shares[0],
                    },
                  });
                }}
              >
                <option value="">None</option>
                {info.mixes.map((m) => (
                  <option key={m.slot} value={m.slot}>
                    {m.slot}: {m.name}
                  </option>
                ))}
              </SelectField>
            </Field>
          )}
          {added && (
            <Field inline label="Amount">
              <SelectField
                aria-label="Transparency colour amount"
                value={info!.mix!.share}
                onChange={(e) =>
                  onChange(row.id, {
                    ...t,
                    mix: { slot: added.slot, share: +e.target.value },
                  })
                }
              >
                {added.shares.map((s) => (
                  <option key={s} value={s}>
                    {pct(s)}%
                  </option>
                ))}
              </SelectField>
            </Field>
          )}
        </div>
      )}
      {t && info?.slot === undefined && (
        <p className="note warn" role="status">
          <StatusSymbol kind="warn" /> Needs a transparent spool
        </p>
      )}
      {t && info?.slot !== undefined && !info.hex && (
        <p className="note" role="status">
          <StatusSymbol kind="working" /> Working…
        </p>
      )}
      {t && info?.slot !== undefined && info.hex && (
        <p className="note" data-testid="see-estimate">
          <Swatch color={info.hex} dark={info.dark} size="sm" />
          <StatusSymbol kind="estimate" /> Estimate
        </p>
      )}
    </div>
  );
}
