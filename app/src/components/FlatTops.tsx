// `?dev`: mark a photo of the flat top print. The corners are clicked in two rounds, the outlines are confirmed and one
// click file is downloaded. The first round says which corner is 1. No value of the photo is shown.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FLAT_PLATE,
  FLAT_SLOT_DESC,
  drawingTurn,
  flatCheck,
  flatClicksName,
  flatDrawing,
  flatNumbering,
  type FlatDrawing,
} from '../lib/devFlat';
import {
  V3PhotoMarker,
  type MarkerControl,
  type MarkerState,
  type PresetPhoto,
} from './V3PhotoMarker';

function Picture({
  d,
  cur,
  box,
  label,
}: {
  d: FlatDrawing;
  cur: number;
  box: { x: number; y: number; w: number; h: number };
  label: string;
}) {
  const r = box.w / 28;
  return (
    <svg
      viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`}
      role="img"
      aria-label={label}
      style={{ background: '#8a8a8a' }}
    >
      <rect width={d.w} height={d.h} rx={3} fill="#151515" />
      {d.shapes.map((s, i) => (
        <rect
          key={i}
          data-black={s.black || undefined}
          x={s.x0}
          y={s.y0}
          width={s.x1 - s.x0}
          height={s.y1 - s.y0}
          fill={s.fill}
        />
      ))}
      {d.corners.map((p, i) => (
        <g key={i}>
          <circle
            cx={p.x}
            cy={p.y}
            r={i === cur ? r : r * 0.7}
            fill={i === cur ? '#e0102a' : '#555'}
            stroke="#fff"
            strokeWidth={r / 6}
          />
          <text
            x={p.x}
            y={p.y}
            fill="#fff"
            fontSize={r}
            textAnchor="middle"
            dominantBaseline="central"
          >
            {i + 1}
          </text>
        </g>
      ))}
    </svg>
  );
}

function Marking({ file, onShown }: { file: File; onShown: () => void }) {
  const name = flatClicksName(file.name);
  const preset = useMemo<PresetPhoto>(
    () => ({ url: '', file, name: file.name, sha256: '', exportKey: name }),
    [file, name],
  );
  const ctl = useRef<MarkerControl>(null);
  const [st, setSt] = useState<MarkerState | null>(null);
  const [turn, setTurn] = useState(0);
  // the first round showed which corner is 1; `shift` is how far its clicks were renumbered
  const [auto, setAuto] = useState<boolean | null>(null);
  const shift = useRef(0);
  const shown = useRef(false);
  const onState = useCallback(
    (s: MarkerState) => {
      if (s.hasPhoto && !shown.current) {
        shown.current = true;
        onShown();
      }
      setSt(s);
    },
    [onShown],
  );
  const d = useMemo(() => flatDrawing(turn), [turn]);
  const n = st?.placed.filter(Boolean).length ?? 0;
  const done = !!st && st.cur < 0;
  const cur = st && st.cur >= 0 ? st.cur : 7;
  const corner = cur % 4;
  const points = st?.points;
  const image = st?.image;
  useEffect(() => {
    if (!image || !points) return;
    const four = points.slice(0, 4);
    if (n === 0) shift.current = 0;
    if (n < 4) setAuto(null);
    if (n !== 4 || four.filter(Boolean).length !== 4) return;
    const pts = four.map((p) => p!.pt);
    const k = flatNumbering(image, pts);
    setAuto(k !== null);
    if (k === null) return;
    setTurn(drawingTurn(pts[k], pts[(k + 1) % 4]));
    if (k) {
      shift.current = (shift.current + k) % 4;
      ctl.current?.renumber(k, 4);
    }
  }, [image, points, n]);
  const check = useMemo(
    () =>
      done && image && points
        ? flatCheck(
            image,
            points.map((p) => p!.pt),
          )
        : null,
    [done, image, points],
  );
  const ok = !!check?.orientationOk;
  const again = ok && !check!.geometryOk;
  const lost = done ? !ok : auto === false;
  const [saved, setSaved] = useState<MarkerState['points'] | null>(null);
  const c = d.corners[corner];
  const title = !st?.hasPhoto
    ? 'Opening the photo...'
    : done
      ? !ok
        ? 'Wrong start corner'
        : again
          ? 'Mark this photo again'
          : 'Good'
      : `Corner ${corner + 1} of 4, round ${cur < 4 ? 1 : 2} of 2`;
  return (
    <div className="devtask">
      <section className="steppanel" data-testid="flat" data-clicks={n}>
        <div data-testid="step" aria-live="polite">
          <h3>{title}</h3>
          {!done && (
            <p className="stepText">
              {cur < 4
                ? 'Any outer corner of the white strips, then clockwise.'
                : 'Again, at the red dot.'}
            </p>
          )}
          {ok && !again && (
            <p>Yellow lines on the edges, crosses on the black squares?</p>
          )}
          {lost && (
            <p>Turn the drawing to match the photo, then start again.</p>
          )}
        </div>
        <div className="eightpics">
          <Picture
            d={d}
            cur={done ? -1 : corner}
            box={{ x: -5, y: -5, w: d.w + 10, h: d.h + 10 }}
            label={`Drawing of the print: the red dot is corner ${corner + 1}`}
          />
          {!done && (
            <Picture
              d={d}
              cur={corner}
              box={{ x: c.x - 16, y: c.y - 11, w: 32, h: 22 }}
              label={`Close-up of corner ${corner + 1}`}
            />
          )}
        </div>
        <div className="actions wrap">
          {lost && (
            <button className="ghost small" onClick={() => setTurn(turn + 1)}>
              Turn the drawing
            </button>
          )}
          <button
            className="ghost small"
            disabled={!st?.canUndo}
            onClick={() => ctl.current?.undo()}
          >
            Undo
          </button>
          <button
            className={again || (done && !ok) ? 'small' : 'ghost small'}
            disabled={!n}
            onClick={() => ctl.current?.clear()}
          >
            Start again
          </button>
          {ok && (
            <button
              className={again ? 'ghost small' : 'small'}
              onClick={() => {
                ctl.current?.exportClicks({
                  overlayConfirmed: true,
                  renumbered: shift.current,
                });
                setSaved(st!.points);
              }}
            >
              Looks right
            </button>
          )}
        </div>
        {saved && saved === st?.points && (
          <p className="note" role="status">
            Saved {name}.clicks.json
          </p>
        )}
        {!/\.dng$/i.test(file.name) && (
          <p className="note">A JPEG cannot be scored: use the DNG.</p>
        )}
      </section>
      <div className="devphoto">
        <V3PhotoMarker
          plate={FLAT_PLATE}
          slot={FLAT_SLOT_DESC}
          preset={preset}
          onState={onState}
          controlRef={ctl}
          hideDiagram
          simple
          hideFirstRound={4}
          outlines={check?.outlines}
        />
      </div>
    </div>
  );
}

export function FlatTops() {
  const [file, setFile] = useState<File | null>(null);
  const head = useRef<HTMLDivElement>(null);
  const showTask = useCallback(
    () => head.current?.scrollIntoView?.({ block: 'start' }),
    [],
  );
  return (
    <section data-testid="flat-tops" ref={head}>
      <h2>Flat tops print</h2>
      <div className="photobar">
        <label>
          Photo (DNG){' '}
          <input
            type="file"
            accept="image/*,.dng,image/x-adobe-dng"
            aria-label="Photo from this device"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
        </label>
      </div>
      {file && (
        <Marking
          key={`${file.name}:${file.size}:${file.lastModified}`}
          file={file}
          onShown={showTask}
        />
      )}
    </section>
  );
}
