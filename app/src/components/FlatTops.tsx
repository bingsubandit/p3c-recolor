// `?dev`: mark a photo of the flat top print. The corners are clicked in two rounds, the outlines are confirmed and one
// click file is downloaded. No value of the photo is shown.
import { useCallback, useMemo, useRef, useState } from 'react';
import {
  FLAT_PLATE,
  FLAT_SLOT_DESC,
  flatCheck,
  flatClicksName,
  flatDrawing,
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
  const [saved, setSaved] = useState<MarkerState['points'] | null>(null);
  const c = d.corners[corner];
  return (
    <div className="devtask">
      <section className="steppanel" data-testid="flat">
        {!st?.hasPhoto && <p className="note">Opening the photo...</p>}
        <div data-testid="step" aria-live="polite">
          {!done && (
            <>
              <h3>
                Corner {corner + 1} of 4, round {cur < 4 ? 1 : 2} of 2
              </h3>
              <p className="stepText">
                Click the corner of the print with the red dot: an outer corner
                of an outer white strip.
                {cur >= 4 && ' Your first clicks are hidden.'}
              </p>
            </>
          )}
          {done && check?.orientationOk && (
            <>
              <h3>Do the yellow lines sit on the edges?</h3>
              <p>The three crosses must lie on the three black squares.</p>
            </>
          )}
          {done && !check?.orientationOk && (
            <>
              <h3>Wrong start corner</h3>
              <p>
                The crossed squares are not black in the photo. Turn the drawing
                until it matches, then start again.
              </p>
            </>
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
        <button className="ghost small" onClick={() => setTurn(turn + 1)}>
          Turn the drawing
        </button>
        <p className="note">
          Turn it until the three black squares lie as in your photo. The
          numbers belong to the print, not to the photo.
        </p>
        <p className="note" data-testid="flat-progress">
          {n} of 8 clicks
        </p>
        <div className="actions wrap">
          <button
            className="ghost small"
            disabled={!st?.canUndo}
            onClick={() => ctl.current?.undo()}
          >
            Undo the last click
          </button>
          <button
            className="ghost small"
            disabled={!n}
            onClick={() => ctl.current?.clear()}
          >
            Start again
          </button>
          {done && check?.orientationOk && (
            <button
              className="small"
              onClick={() => {
                ctl.current?.exportClicks({ overlayConfirmed: true });
                setSaved(st!.points);
              }}
            >
              Looks right
            </button>
          )}
        </div>
        {saved && saved === st?.points && (
          <p className="note" role="status">
            Saved {name}.clicks.json. Send it to Claude with the photo.
          </p>
        )}
        {!/\.dng$/i.test(file.name) && (
          <p className="note">Only a DNG photo can be scored.</p>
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
          Photo (DNG or JPEG){' '}
          <input
            type="file"
            accept="image/*,.dng,image/x-adobe-dng"
            aria-label="Photo from this device"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
          />
        </label>
      </div>
      <p className="note">
        The photo stays on this device: nothing is uploaded.
      </p>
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
