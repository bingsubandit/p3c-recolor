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
  DEV_DECODE_MAX_PX,
  devPlate,
  devUrl,
  fetchManifest,
  preloadPoints,
  type DevManifest,
  type DevTask,
  type ReviewClicks,
  SCHEMATICS,
} from '../lib/devTasks';
import {
  TOPS_CAPTURES,
  localTopsTask,
  parseTopsPhotoName,
  topsSlotChoices,
} from '../lib/devTopsLocal';
import { devSteps, stepsMatch, type DevSteps } from '../lib/devSteps';
import { T1_SHADOW_STEP } from '../lib/devT1';
import { RealCrop, StepExample } from './StepExample';
import { TopsEightPanel } from './TopsEightPanel';
import { eightResult } from '../lib/devTopsEight';
import { RESECTION_SCHEME } from '../lib/calibration/tops/topsResection';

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
  photos,
  task,
  localFile,
  onShown,
  onByHand,
}: {
  photos: DevManifest['photos'];
  task: DevTask;
  /** a photo chosen on this device: decoded in the browser, never fetched */
  localFile?: File;
  /** the photo is in: the page scrolls so that the photo fits the window */
  onShown: () => void;
  /** 8-corner tops tasks: switch to marking every corner of the same photo */
  onByHand: () => void;
}) {
  const plate = useMemo(
    () => devPlate({ plate: task.plate, clickScheme: task.clickScheme }),
    [task.plate, task.clickScheme],
  );
  const slot = plate.slots.find((s) => s.key === task.slot);
  const [preset, setPreset] = useState<PresetPhoto | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const ph = photos[task.photo];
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
            url: localFile ? '' : devUrl(ph.file),
            file: localFile,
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
  }, [plate, slot, ph, task, localFile]);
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
  const eight = task.clickScheme === RESECTION_SCHEME && task.plate === 'TOPS';
  const result = useMemo(
    () =>
      eight && st ? eightResult(task.slot, st.points, st.image, st.lens) : null,
    [eight, task.slot, st],
  );
  if (!slot || !ph)
    return <p className="note bad">Task {task.id} is not set up correctly.</p>;
  return (
    <div className="devtask">
      {eight ? (
        <TopsEightPanel
          task={task}
          st={st}
          ctl={ctl}
          result={result}
          onByHand={onByHand}
        />
      ) : (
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
      )}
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
            simple={eight}
            outlines={result?.outlines}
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
      {photo.width ? (
        <p className="note">
          The photo is {photo.width} x {photo.height} px (the decoded{' '}
          {photo.source}); clicks are positions on that grid. When you are done,
          send the exported file to Claude in the chat.
        </p>
      ) : (
        <p className="note" data-testid="local-note">
          The photo ({photo.source}) stays on this device: nothing is uploaded.
          A DNG is decoded by the app (upright, longest side at most{' '}
          {DEV_DECODE_MAX_PX} px) and clicks are positions on that decoded grid,
          the one the scorer reads. A JPEG or PNG is a preview only: its clicks
          are refused by the scorer. When you are done, keep the exported file
          next to the DNG.
        </p>
      )}
    </details>
  );
}

/** The photo entry of a local file: size unknown until decoded (0), the name is the file's. */
const localPhotos = (name: string): DevManifest['photos'] => ({
  local: {
    file: '',
    width: 0,
    height: 0,
    bytes: 0,
    source: name,
    sourceSha256: '',
    sourceSize: { width: 0, height: 0 },
  },
});

/** The photo number of a local tops task, from its export name (`tops_<slot>_<n>...`). */
const byCapture = (task: DevTask) =>
  Number(/_(\d+)(_8corners)?$/.exec(task.exportKey)?.[1] ?? 1);

/** "Use a photo from this device": pick a file, the slot and the capture; the task is made in memory. */
function LocalTops({
  onOpen,
}: {
  onOpen: (task: DevTask, file: File) => void;
}) {
  const choices = useMemo(() => topsSlotChoices(), []);
  const [file, setFile] = useState<File | null>(null);
  const [slot, setSlot] = useState(choices[0].key);
  const [capture, setCapture] = useState(1);
  const pick = (f: File | undefined) => {
    if (!f) return;
    setFile(f);
    const n = parseTopsPhotoName(f.name);
    if (n) {
      setSlot(n.slot);
      setCapture(n.capture);
    }
  };
  const named = file ? parseTopsPhotoName(file.name) : null;
  return (
    <details className="tasklist" open data-testid="local-tops">
      <summary>Use a photo from this device (tops print, stage 3B)</summary>
      <p className="note">
        The photo is read in this browser only: it is not uploaded, not saved
        and not added to the repository. Only the clicks file you export is
        kept. Use the DNG (expected name P1_overhead_1.dng); a JPEG or PNG shows
        a preview but its clicks cannot be scored.
      </p>
      <div className="photobar">
        <label>
          Photo{' '}
          <input
            type="file"
            accept="image/*,.dng,image/x-adobe-dng"
            aria-label="Photo from this device"
            onChange={(e) => pick(e.target.files?.[0])}
          />
        </label>
        <label>
          Slot{' '}
          <select
            aria-label="Slot"
            value={slot}
            onChange={(e) => setSlot(e.target.value)}
          >
            {choices.map((c) => (
              <option key={c.key} value={c.key}>
                {c.key}: {c.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Photo number{' '}
          <select
            aria-label="Capture"
            value={capture}
            onChange={(e) => setCapture(Number(e.target.value))}
          >
            {TOPS_CAPTURES.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <button
          className="small"
          disabled={!file}
          onClick={() =>
            file && onOpen(localTopsTask(slot, capture, true), file)
          }
        >
          Open this photo (8 clicks)
        </button>
        <button
          className="ghost small"
          disabled={!file}
          onClick={() => file && onOpen(localTopsTask(slot, capture), file)}
        >
          Mark every corner by hand
        </button>
      </div>
      {file && !named && (
        <p className="note">
          The name {file.name} does not match P1_overhead_1.dng: check the slot
          and the number above.
        </p>
      )}
    </details>
  );
}

export function DevPage() {
  const [local, setLocal] = useState<{ task: DevTask; file: File } | null>(
    null,
  );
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
  const localSet = useMemo(
    () => (local ? localPhotos(local.file.name) : null),
    [local],
  );
  const task = local?.task ?? tasks.find((t) => t.id === open);
  const groups = [...new Set(tasks.map((t) => t.group ?? ''))];
  return (
    <main className="devpage">
      <h1>Marking tasks (dev)</h1>
      <p className="note">
        Pick a task. The photo opens in the marker with the right plate. When
        you are done, press Export clicks (or Looks right): that downloads a
        JSON file. Send that file to Claude in the chat; nothing is uploaded
        from here. Colour readings are not shown.
      </p>
      <LocalTops
        onOpen={(task, file) => {
          setOpen(null);
          setLocal({ task, file });
        }}
      />
      {/* the published site has no prepared tasks (their photos are served by the dev server only) */}
      {err && !local && (
        <p className="note">
          There are no prepared tasks here. You can still use a photo from this
          device above.
        </p>
      )}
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
                          onClick={() => {
                            setLocal(null);
                            setOpen(open === t.id ? null : t.id);
                          }}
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
      {task && (
        <h2 className="taskhead" ref={head}>
          {task.title}{' '}
          <button
            className="ghost small"
            onClick={() => {
              setOpen(null);
              setLocal(null);
            }}
          >
            Close task
          </button>
        </h2>
      )}
      {task && (
        <Task
          key={`${task.id}${local ? `:${local.file.name}:${local.file.size}` : ''}`}
          photos={localSet ?? m?.photos ?? {}}
          task={task}
          localFile={local?.file}
          onShown={showTask}
          onByHand={() => {
            setLocal({
              task: localTopsTask(task.slot, byCapture(task)),
              file: local!.file,
            });
          }}
        />
      )}
    </main>
  );
}
