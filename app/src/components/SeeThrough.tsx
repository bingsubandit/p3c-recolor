import type { Transparency } from '../lib/palette';
import type { Row } from './PalettePanel';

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
  return (
    <div className="seethrough">
      <div className="adjhead">
        <span className="lab">See-through</span>
        <select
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
        </select>
        {t?.kind === 'tinted' && (
          <input
            type="color"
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
            <input
              type="number"
              min={0.1}
              step={0.5}
              aria-label="See-through distance in mm"
              value={t.attenuationMm ?? 5}
              onChange={(e) => {
                const v = +e.target.value;
                if (v > 0) onChange(row.id, { ...t, attenuationMm: v });
              }}
            />
            mm
          </label>
        )}
      </div>
      {t && (
        <div className="adjhead">
          <label className="attn">
            Thickness
            <input
              type="number"
              min={0.1}
              step={0.5}
              className="wide"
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
            mm
          </label>
          <label className="attn">
            Seen over
            <select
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
            </select>
          </label>
          {info && info.candidates.length > 1 && (
            <label className="attn">
              Print in
              <select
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
              </select>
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
          <span
            className="sw"
            style={{ background: info.hex }}
            aria-hidden="true"
          />{' '}
          Estimate, not calibrated: about {(info.thicknessMm ?? 0).toFixed(1)}{' '}
          mm {info.auto ? '(measured on the model) ' : ''}of this filament over{' '}
          {t.background === 'backlit' ? 'a lamp' : (t.background ?? 'white')}.
        </p>
      )}
      <p className="note">
        {t
          ? 'The part is printed through its volume with 100% infill in the clear or tinted filament. The colour shown for it is an estimate, not calibrated.'
          : 'Pick Clear or Tinted to print this part see-through.'}
      </p>
    </div>
  );
}
