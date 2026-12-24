import type { Transparency } from '../lib/palette';
import type { Row } from './PalettePanel';
import { ColorPicker, SelectField, Swatch, TextField } from '../ui';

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
  const kind = t?.kind ?? 'opaque';
  const added = info?.mixes?.find((m) => m.slot === info.mix?.slot);
  const pct = (s: number) => Math.round(s * 100);
  return (
    <div className="seethrough">
      <div className="adjhead">
        <span className="lab">See-through</span>
        <SelectField
          aria-label="See-through"
          value={kind}
          onChange={(e) => {
            const v = e.target.value;
            if (v === 'opaque') onChange(row.id, undefined);
            else
              onChange(row.id, {
                ...t,
                kind: v as 'clear' | 'tinted',
                attenuationMm: t?.attenuationMm ?? 5,
              });
          }}
        >
          <option value="opaque">Opaque</option>
          <option value="clear">Clear</option>
          <option value="tinted">Tinted</option>
        </SelectField>
        {t?.kind === 'tinted' && (
          <ColorPicker
            color={t.tintHex ?? '#88aacc'}
            aria-label="See-through tint"
            value={(t.tintHex ?? '#88aacc').toLowerCase()}
            onChange={(e) =>
              onChange(row.id, { ...t, tintHex: e.target.value.toUpperCase() })
            }
          />
        )}
        {t && (
          <label className="attn">
            Light passes about
            <TextField
              type="number"
              unit="mm"
              min={0.1}
              step={0.5}
              aria-label="See-through distance in mm"
              value={t.attenuationMm ?? 5}
              onChange={(e) => {
                const v = +e.target.value;
                if (v > 0) onChange(row.id, { ...t, attenuationMm: v });
              }}
            />
          </label>
        )}
      </div>
      {t && (
        <div className="adjhead">
          <label className="attn">
            Thickness
            <TextField
              type="number"
              unit="mm"
              min={0.1}
              step={0.5}
              aria-label="See-through thickness in mm"
              placeholder={
                info?.thicknessMm !== undefined
                  ? `auto (${info.thicknessMm.toFixed(1)})`
                  : 'auto'
              }
              value={typeof t.thicknessMm === 'number' ? t.thicknessMm : ''}
              onChange={(e) => {
                const v = e.target.value === '' ? 'auto' : +e.target.value;
                if (v === 'auto' || v > 0)
                  onChange(row.id, { ...t, thicknessMm: v });
              }}
            />
          </label>
          <label className="attn">
            Seen over
            <SelectField
              aria-label="See-through background"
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
          </label>
          {info && info.candidates.length > 1 && (
            <label className="attn">
              Print in
              <SelectField
                aria-label="See-through filament"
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
            </label>
          )}
          {info?.mixes && info.mixes.length > 0 && (
            <label className="attn">
              Add colour
              <SelectField
                aria-label="See-through added colour"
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
            </label>
          )}
          {added && (
            <label className="attn">
              Amount
              <SelectField
                aria-label="See-through colour amount"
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
            </label>
          )}
        </div>
      )}
      {t && info?.slot === undefined && (
        <p className="note warn" role="status">
          Add a clear or tinted filament to print this see-through.
        </p>
      )}
      {t && info?.slot !== undefined && !info.hex && (
        <p className="note" role="status">
          Calculating the estimate…
        </p>
      )}
      {t && info?.slot !== undefined && info.hex && (
        <p className="note">
          <Swatch color={info.hex} size="sm" /> Estimate, not calibrated: about{' '}
          {(info.thicknessMm ?? 0).toFixed(1)} mm{' '}
          {info.auto ? '(measured on the model) ' : ''}of{' '}
          {added ? 'this mix' : 'this filament'} over{' '}
          {t.background === 'backlit' ? 'a lamp' : (t.background ?? 'white')}.
        </p>
      )}
      <p className="note">
        {t
          ? `Printed through its volume with 100% infill.${added ? ' The two filaments share every layer; a layer lying on the print bed prints only in the one with the larger share.' : ''}`
          : 'Pick Clear or Tinted to print this part see-through.'}
      </p>
    </div>
  );
}
