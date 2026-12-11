// `?dev`: a list of prepared marking tasks. Opening one puts its photo straight into the plate marker, with the right
// plate and scheme; review tasks start with the committed clicks. No readings are shown (honest evaluation): the
// marker only draws windows, and "Export clicks" downloads the JSON that Maia sends to Claude in chat.
import { useEffect, useMemo, useState } from 'react';
import {
  blackVDescriptor,
  blackVRescueDescriptor,
} from '../lib/calibration/v3/clicks';
import {
  devUrl,
  fetchManifest,
  preloadPoints,
  type DevManifest,
  type DevTask,
  type ReviewClicks,
} from '../lib/devTasks';
import { V3PhotoMarker, type PresetPhoto } from './V3PhotoMarker';

function Task({ m, task }: { m: DevManifest; task: DevTask }) {
  const plate = useMemo(
    () => (task.plate === 'VF' ? blackVRescueDescriptor() : blackVDescriptor()),
    [task.plate],
  );
  const slot = plate.slots.find((s) => s.key === task.slot);
  const [preset, setPreset] = useState<PresetPhoto | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const ph = m.photos[task.photo];
  useEffect(() => {
    if (!slot || !ph) return;
    let live = true;
    (async () => {
      try {
        let points;
        if (task.clicks) {
          const r = await fetch(devUrl(task.clicks));
          if (!r.ok) throw new Error(`HTTP ${r.status} for ${task.clicks}`);
          points = preloadPoints(plate, slot, (await r.json()) as ReviewClicks);
        }
        if (live)
          setPreset({
            url: devUrl(ph.file),
            name: ph.source,
            sha256: ph.sourceSha256,
            points,
            exportKey: task.exportKey,
          });
      } catch (e) {
        if (live) setErr((e as Error).message);
      }
    })();
    return () => {
      live = false;
    };
  }, [plate, slot, ph, task]);
  if (!slot || !ph)
    return <p className="note bad">Task {task.id} is not set up correctly.</p>;
  return (
    <div>
      <p className="note">
        {task.scheme} The photo is {ph.width} x {ph.height} px (the decoded{' '}
        {ph.source}); clicks are positions on that grid.
        {task.mode === 'review'
          ? ' The committed clicks are loaded: look at the overlay, drag a marker if one is off.'
          : ' Place the corners as the hints say, then tick the overlay confirmation.'}
      </p>
      {err && <p className="note bad">{err}</p>}
      {preset && <V3PhotoMarker plate={plate} slot={slot} preset={preset} />}
    </div>
  );
}

export function DevPage() {
  const [m, setM] = useState<DevManifest | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    fetchManifest().then(setM, (e: Error) => setErr(e.message));
  }, []);
  const tasks = m?.tasks.filter((t) => !t.staged) ?? [];
  const task = tasks.find((t) => t.id === open);
  return (
    <main style={{ maxWidth: 1100, margin: '0 auto', padding: 16 }}>
      <h1>Marking tasks (dev)</h1>
      <p className="note">
        Pick a task. The photo opens in the marker with the right plate. When
        you are done, press Export clicks: that downloads a JSON file. Send that
        file to Claude in the chat; nothing is uploaded from here. Colour
        readings are not shown.
      </p>
      {err && <p className="note bad">Could not load the task list: {err}</p>}
      {!m && !err && <p className="note">Loading the task list...</p>}
      {m && (
        <ul data-testid="dev-tasks">
          {tasks.map((t) => (
            <li key={t.id}>
              <button
                className="ghost small"
                aria-pressed={open === t.id}
                onClick={() => setOpen(open === t.id ? null : t.id)}
              >
                {open === t.id ? 'Close' : 'Open'}
              </button>{' '}
              <strong>{t.title}</strong>{' '}
              <span className="note">
                ({t.mode === 'review' ? 'review' : 'place'}, view {t.view},
                piece {t.piece})
              </span>
            </li>
          ))}
        </ul>
      )}
      {m && task && <Task key={task.id} m={m} task={task} />}
    </main>
  );
}
