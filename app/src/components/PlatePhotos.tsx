// "Plate photos" step: one photo slot per piece and view of plate v3 A' (A_T, A_F, B_T, B_F, C_T), or of any plate
// whose windows.json is loaded (print V). Each slot has its own file input, marker canvas and export.
import { useMemo, useState } from 'react';
import {
  blackVDescriptor,
  blackVRescueDescriptor,
  DEFAULT_SCHEME,
  platePrimeDescriptor,
  type ClickScheme,
  windowsDescriptor,
  type PlateDescriptor,
} from '../lib/calibration/v3/clicks';
import { cmykwPlan } from '../lib/calibration/v3/synth';
import { V3PhotoMarker } from './V3PhotoMarker';

export function PlatePhotos() {
  const [scheme, setScheme] = useState<ClickScheme>(DEFAULT_SCHEME);
  const aPrime = useMemo(
    () => platePrimeDescriptor(cmykwPlan(), scheme),
    [scheme],
  );
  const printV = useMemo(() => blackVDescriptor(), []);
  const printVF = useMemo(() => blackVRescueDescriptor(), []);
  const [other, setOther] = useState<PlateDescriptor | null>(null);
  const [which, setWhich] = useState<'A' | 'V' | 'VF' | 'W'>('A');
  const [msg, setMsg] = useState<string | null>(null);
  // the body is only built once opened: the dialog stays as light as before for the legacy flow
  const [open, setOpen] = useState(false);
  const plate =
    which === 'A'
      ? aPrime
      : which === 'V'
        ? printV
        : which === 'VF'
          ? printVF
          : (other ?? aPrime);
  const loadWindows = async (f: File | undefined) => {
    if (!f) return;
    try {
      const json = JSON.parse(await f.text());
      if (!Array.isArray(json) || !json[0]?.corners3dMm)
        throw new Error('not a windows.json');
      setOther(windowsDescriptor(f.name.replace(/\.json$/, ''), json));
      setWhich('W');
      setMsg(null);
    } catch (e) {
      setMsg(`Could not read the windows file: ${(e as Error).message}`);
    }
  };
  return (
    <details
      className="plate-photos"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>
        Plate photos (v3): mark corners, check the windows, export clicks
      </summary>
      {open && (
        <>
          <p className="note">
            One slot per piece and view. Click the registered corners one at a
            time (each snaps to the real corner), then the two check corners,
            which are held out of the fit and test it. The window boxes follow
            the corners; they cannot be moved one by one. A window that is
            spoiled (glare, dust) can be excluded with a reason.
          </p>
          <p className="note">
            <a href="?dev">Dev marking tasks</a>: prepared photos to place or
            review, no files to find.
          </p>
          <div className="actions wrap">
            <label>
              Plate{' '}
              <select
                aria-label="Plate"
                value={which}
                onChange={(e) =>
                  setWhich(e.target.value as 'A' | 'V' | 'VF' | 'W')
                }
              >
                <option value="A">Plate v3 A'</option>
                <option value="V">Print V</option>
                <option value="VF">
                  Print V, F re-click (camera above the pin tops)
                </option>
                {other && (
                  <option value="W">{other.name} (windows file)</option>
                )}
              </select>
            </label>
            {which === 'A' && aPrime.schemes && (
              <label>
                Click scheme{' '}
                <select
                  aria-label="Click scheme"
                  value={scheme}
                  onChange={(e) => setScheme(e.target.value as ClickScheme)}
                >
                  {aPrime.schemes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              Load another windows.json{' '}
              <input
                type="file"
                accept=".json,application/json"
                aria-label="Load windows.json"
                onChange={(e) => {
                  void loadWindows(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </label>
          </div>
          {msg && <p className="note bad">{msg}</p>}
          {plate.slots.map((s) => (
            <V3PhotoMarker
              key={`${plate.id}-${plate.scheme}-${s.key}`}
              plate={plate}
              slot={s}
            />
          ))}
        </>
      )}
    </details>
  );
}
