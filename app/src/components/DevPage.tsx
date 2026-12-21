// `?dev`: a list of prepared marking tasks. Opening one puts its photo straight into the plate marker, with the right
// plate and scheme; review tasks start with the committed clicks. No readings are shown (honest evaluation): the
// marker only draws windows, and "Export clicks" downloads the JSON that Maia sends to Claude in chat.
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  devPlate,
  devUrl,
  fetchManifest,
  preloadPoints,
  type DevManifest,
  type DevTask,
  type ReviewClicks,
  SCHEMATICS,
} from '../lib/devTasks';
import { devSteps, stepsMatch, type DevSteps } from '../lib/devSteps';
import { T1_SHADOW_STEP } from '../lib/devT1';
import { RealCrop, StepExample } from './StepExample';

// the tops example pulls in the synthetic renderer and the frozen geometry: its own chunk, only for the tops tasks
const TopsStepExample = lazy(() => import('./TopsStepExample'));
import type { MarkedPoint } from '../lib/calibration/v3/clicks';
import {
  V3PhotoMarker,
  type MarkerControl,
  type MarkerState,
  type PresetPhoto,
} from './V3PhotoMarker';

function Task({
  m,
  task,
  onShown,
}: {
  m: DevManifest;
  task: DevTask;
  /** the photo is in: the page scrolls so that the photo fits the window */
  onShown: () => void;
}) {
  const plate = useMemo(
    () => devPlate({ plate: task.plate, clickScheme: task.clickScheme }),
    [task.plate, task.clickScheme],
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
  const ex = useMemo(
    () =>
      slot && task.plate !== 'TOPS'
        ? devSteps(task.plate, plate, slot, SCHEMATICS[task.schematic].orient)
        : null,
    [task.plate, task.schematic, plate, slot],
  );
  const ctl = useRef<MarkerControl>(null);
  // T1 tasks: null = the last step (shadows) is not answered yet; the export waits for it
  const [shadowed, setShadowed] = useState<string[] | null>(null);
  const [st, setSt] = useState<MarkerState | null>(null);
  const started = useRef(false);
  const shown = useRef(false);
  useEffect(() => {
    if (st?.hasPhoto && !shown.current) {
      shown.current = true;
      onShown();
    }
  }, [st?.hasPhoto, onShown]);
  // a review task starts on its first corner ("looks right?"), not on the finished state
  useEffect(() => {
    if (
      task.mode === 'review' &&
      st &&
      !started.current &&
      st.placed.every(Boolean)
    ) {
      started.current = true;
      ctl.current?.goTo(0);
    }
  }, [st, task.mode]);
  if (!slot || !ph)
    return <p className="note bad">Task {task.id} is not set up correctly.</p>;
  return (
    <div className="devtask">
      <StepPanel
        task={task}
        photo={ph}
        ex={ex}
        real={task.clicks ? preset?.points : undefined}
        st={st}
        ctl={ctl}
        shadowed={shadowed}
        setShadowed={setShadowed}
      />
      <div className="devphoto">
        {err && <p className="note bad">{err}</p>}
        {preset && (
          <V3PhotoMarker
            plate={plate}
            slot={slot}
            preset={preset}
            onState={setSt}
            controlRef={ctl}
            hideDiagram
            shadowed={task.shadowUnits ? shadowed : undefined}
          />
        )}
      </div>
    </div>
  );
}

const sentence = (t: string) =>
  t
    ? t.charAt(0).toUpperCase() + t.slice(1) + (/[.!?]$/.test(t) ? '' : '.')
    : t;

/** The instructions: the goal, then one step at a time (the corner to click now, its callouts, the diagram). */
function StepPanel({
  task,
  photo,
  ex: exAll,
  real,
  st,
  ctl,
  shadowed,
  setShadowed,
}: {
  task: DevTask;
  photo: DevManifest['photos'][string];
  /** the example drawing and the step annotations (null: the plate's own labels only) */
  ex: DevSteps | null;
  /** the committed (accepted) clicks of a review task, for the real-photo crop */
  real?: (MarkedPoint | undefined)[];
  st: MarkerState | null;
  ctl: React.RefObject<MarkerControl | null>;
  shadowed: string[] | null;
  setShadowed: (s: string[] | null) => void;
}) {
  const review = task.mode === 'review';
  const n = st?.nAll ?? 0;
  const cur = st?.cur ?? 0;
  // the example is used only when its points are the marker's own corners (the ones the scorer expects)
  const ex = st && exAll && stepsMatch(exAll, st.worlds) ? exAll : null;
  const texts = st
    ? [
        ...Array.from(
          { length: st.nFit },
          (_, i) =>
            task.corners?.[i] ??
            ex?.steps[i]?.text ??
            sentence(st.labels[i] ?? `Point ${i + 1}`),
        ),
        ...Array.from(
          { length: n - st.nFit },
          (_, i) =>
            task.checks?.[i] ??
            ex?.steps[st.nFit + i]?.text ??
            sentence(st.checkLabels[i] ?? `Check point ${i + 1}`),
        ),
      ]
    : [];
  const realPt = cur >= 0 ? real?.[cur] : undefined;
  const done = !!st && cur < 0;
  const isCheck = !!st && cur >= st.nFit;
  const placed = !!st && cur >= 0 && st.placed[cur];
  const allPlaced = !!st && st.placed.every(Boolean);
  const notes = (task.notes ?? []).filter((x) =>
    (x.at ?? [0]).includes(done ? -1 : cur),
  );
  const back = () => ctl.current?.goTo(done ? n - 1 : cur - 1);
  const next = () => ctl.current?.goTo(cur + 1 < n ? cur + 1 : null);
  return (
    <details className="steppanel" open data-testid="steps">
      <summary>
        Instructions
        {st ? (done ? ': check and export' : `: step ${cur + 1} of ${n}`) : ''}
      </summary>
      <p className="goal">{task.goal}</p>
      {task.photoNote && <p className="note">{task.photoNote}</p>}
      {st && (
        <>
          <ol className="stepdots" aria-label="Steps">
            {Array.from({ length: n }, (_, i) => (
              <li key={i}>
                <button
                  className={`dot${i === cur ? ' cur' : ''}${st.placed[i] ? ' done' : ''}${i >= st.nFit ? ' chk' : ''}`}
                  aria-label={`Step ${i + 1}${i === cur ? ' (now)' : st.placed[i] ? ' (placed)' : ''}`}
                  aria-current={i === cur ? 'step' : undefined}
                  disabled={!st.placed[i] && i !== cur}
                  onClick={() => ctl.current?.goTo(i)}
                >
                  {i < st.nFit ? i + 1 : `c${i - st.nFit + 1}`}
                </button>
              </li>
            ))}
          </ol>
          <div className="step" data-testid="step" aria-live="polite">
            {done ? (
              <>
                <h3>Check</h3>
                <p>
                  All {n} points are placed. Look at the boxes on the photo:
                  every box must lie wholly inside its own part. Zoom in to
                  check; drag a marker to fix a corner.
                </p>
              </>
            ) : (
              <>
                <h3>
                  Step {cur + 1} of {n}
                  {isCheck &&
                    ` (check corner ${cur - st.nFit + 1} of ${n - st.nFit})`}
                </h3>
                <p className="stepText">{texts[cur]}</p>
                {task.plate === 'TOPS' && (
                  <Suspense fallback={null}>
                    <TopsStepExample slot={task.slot} step={cur} />
                  </Suspense>
                )}
                {isCheck && (
                  <p className="note">
                    Check corners are held out of the fit; they test it.
                  </p>
                )}
              </>
            )}
            {done && task.shadowUnits && (
              <div className="shadowstep" data-testid="shadow-step">
                <h3>Last step: shadows</h3>
                <p>{T1_SHADOW_STEP.question}</p>
                <p className="note">{T1_SHADOW_STEP.instruction}</p>
                <div className="actions wrap">
                  {task.shadowUnits.map((u) => (
                    <button
                      key={u}
                      className={`small${shadowed?.includes(u) ? '' : ' ghost'}`}
                      aria-pressed={!!shadowed?.includes(u)}
                      onClick={() =>
                        setShadowed(
                          shadowed?.includes(u)
                            ? shadowed.filter((x) => x !== u)
                            : [...(shadowed ?? []), u],
                        )
                      }
                    >
                      {u}
                    </button>
                  ))}
                  <button
                    className={`small${shadowed && shadowed.length === 0 ? '' : ' ghost'}`}
                    aria-pressed={!!shadowed && shadowed.length === 0}
                    onClick={() => setShadowed([])}
                  >
                    No shadow
                  </button>
                </div>
                <p className="note">
                  {shadowed === null
                    ? 'Not answered yet: the export stays off until you do.'
                    : shadowed.length === 0
                      ? 'Answer: no unit is in a shadow.'
                      : `Answer: shadowed: ${shadowed.join(', ')}.`}
                </p>
              </div>
            )}
            {notes.map((x, i) => (
              <p
                key={i}
                className={`callout ${x.level}`}
                role={x.level === 'warn' ? 'note' : undefined}
              >
                {x.level === 'warn' ? 'Watch out: ' : ''}
                {x.text}
              </p>
            ))}
            {!done && !placed && (
              <p className="note">
                Press the photo where this corner is. The magnifier shows the
                exact point; release to place it.
              </p>
            )}
            {!done && placed && (
              <p className="note">
                {review
                  ? 'Does the marker sit on this corner? If not, drag it.'
                  : 'Placed. Drag the marker to adjust it, or place it again.'}
              </p>
            )}
          </div>
          <div className="actions wrap">
            <button
              className="ghost small"
              disabled={cur === 0}
              onClick={back}
            >
              Back
            </button>
            {!done && placed && review && (
              <button className="small" onClick={next}>
                {cur + 1 < n ? 'Looks right, next' : 'Looks right, finish'}
              </button>
            )}
            {!done && placed && !review && (
              <>
                <button
                  className="ghost small"
                  onClick={() => ctl.current?.replace(cur)}
                >
                  Place this corner again
                </button>
                <button
                  className="small"
                  onClick={() => (allPlaced ? next() : ctl.current?.goTo(null))}
                >
                  Continue
                </button>
              </>
            )}
            {done && (
              <button
                className="small"
                disabled={!st.canExport}
                onClick={() => ctl.current?.exportClicks()}
              >
                Done: export clicks
              </button>
            )}
          </div>
          {ex && (
            <StepExample
              ex={{
                ...ex,
                caption: [ex.caption, SCHEMATICS[task.schematic].caption]
                  .filter(Boolean)
                  .join('. '),
              }}
              worlds={st.worlds}
              placed={st.placed}
              cur={cur}
            />
          )}
          {realPt && (
            <details className="realphoto" data-testid="real-photo">
              <summary>See this point on a real photo</summary>
              <RealCrop
                url={devUrl(photo.file)}
                imgW={photo.width}
                x={realPt.pt.x}
                y={realPt.pt.y}
              />
              <p className="note">
                The point as accepted in the earlier measurement, on this photo
                ({photo.source}), enlarged 2 times.
              </p>
            </details>
          )}
        </>
      )}
      <p className="note">
        The photo is {photo.width} x {photo.height} px (the decoded{' '}
        {photo.source}); clicks are positions on that grid. When you are done,
        send the exported file to Claude in the chat.
      </p>
    </details>
  );
}

export function DevPage() {
  const [m, setM] = useState<DevManifest | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    fetchManifest().then(setM, (e: Error) => setErr(e.message));
  }, []);
  const head = useRef<HTMLHeadingElement>(null);
  // an opened task is scrolled to the top of the window: the photo then fits below its toolbar
  const showTask = useCallback(
    () => head.current?.scrollIntoView?.({ block: 'start' }),
    [],
  );
  const tasks = (m?.tasks.filter((t) => !t.staged) ?? [])
    .map((t, i) => ({ t, i }))
    .sort((a, b) => (a.t.rank ?? 0) - (b.t.rank ?? 0) || a.i - b.i)
    .map((x) => x.t);
  const task = tasks.find((t) => t.id === open);
  const groups = [...new Set(tasks.map((t) => t.group ?? ''))];
  return (
    <main className="devpage">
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
        <details
          className="tasklist"
          open={!task}
          key={task ? 'open' : 'closed'}
        >
          <summary>
            {task
              ? `All ${tasks.length} tasks (pick another)`
              : `${tasks.length} tasks`}
          </summary>
          <div data-testid="dev-tasks">
            {groups.map((g) => (
              <section key={g}>
                {g && <h2>{g}</h2>}
                <ul>
                  {tasks
                    .filter((t) => (t.group ?? '') === g)
                    .map((t) => (
                      <li key={t.id}>
                        <button
                          className="ghost small"
                          aria-pressed={open === t.id}
                          onClick={() => setOpen(open === t.id ? null : t.id)}
                        >
                          {open === t.id ? 'Close' : 'Open'}
                        </button>{' '}
                        <strong>{t.title}</strong>{' '}
                        {t.label && (
                          <span className="note" data-testid="task-label">
                            [{t.label}]
                          </span>
                        )}{' '}
                        <span className="note">
                          ({t.mode === 'review' ? 'review' : 'place'}, view{' '}
                          {t.view}, piece {t.piece})
                        </span>
                      </li>
                    ))}
                </ul>
              </section>
            ))}
          </div>
        </details>
      )}
      {m && task && (
        <h2 className="taskhead" ref={head}>
          {task.title}{' '}
          <button className="ghost small" onClick={() => setOpen(null)}>
            Close task
          </button>
        </h2>
      )}
      {m && task && <Task key={task.id} m={m} task={task} onShown={showTask} />}
    </main>
  );
}
