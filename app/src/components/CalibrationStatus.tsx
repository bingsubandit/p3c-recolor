import type { FilamentStatus } from '../lib/sets';

const when = (s: FilamentStatus): string =>
  !s.fittedAt
    ? ''
    : s.fittedAt === 'built-in'
      ? 'shipped fit'
      : `fitted ${s.fittedAt.slice(0, 10)}`;

/** Which filaments of the active set have fitted optics and which still use the hex + TD defaults. */
export function CalibrationStatus({
  filaments,
}: {
  filaments: FilamentStatus[];
}) {
  const n = filaments.filter((f) => f.calibrated).length;
  return (
    <div className="calstatus" data-testid="calibration-status">
      <p className="note">
        {n === filaments.length
          ? `All ${n} filaments are calibrated.`
          : n === 0
            ? 'No filament is calibrated yet (optics are guessed from hex colour and TD).'
            : `${n} of ${filaments.length} filaments are calibrated; the others use hex + TD defaults.`}
      </p>
      <ul>
        {filaments.map((f) => (
          <li
            key={f.slot}
            data-calibrated={f.calibrated}
            aria-label={`${f.name}: ${f.calibrated ? 'calibrated' : 'not calibrated'}`}
          >
            <span className="slotno">{f.slot}</span> {f.name}:{' '}
            <span className={f.calibrated ? 'good' : 'bad'}>
              {f.calibrated ? 'calibrated' : 'not calibrated'}
            </span>
            {f.calibrated && when(f) ? ` (${when(f)})` : ''}
          </li>
        ))}
      </ul>
    </div>
  );
}
