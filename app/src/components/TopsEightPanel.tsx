// The instructions of the 8-corner tops marking (`?dev`): which corner to click next, undo, and after the eighth click
// the outlines' question. No number that would invite moving clicks around is shown (no fit error).
import { useMemo, useState } from 'react';
import {
  eightDrawing,
  type Drawing,
  type EightResult,
} from '../lib/devTopsEight';
import { parseSlotKey, TOPS_GEOMETRY, topsElements } from '../lib/devTops';
import { RESECTION_N } from '../lib/calibration/tops/topsResection';
import type { DevTask } from '../lib/devTasks';
import type { MarkerControl, MarkerState } from './V3PhotoMarker';

const FILL: Record<string, string> = {
  K: '#222',
  W: '#f2f2f2',
  wall: '#8a6d62',
  slope20: '#7e8a72',
  top: '#8a9ab0',
  slope45: '#5d6480',
};

function Picture({
  d,
  cur,
  box,
  label,
}: {
  d: Drawing;
  cur: number;
  box: { x: number; y: number; w: number; h: number };
  label: string;
}) {
  const r = box.w / 55;
  return (
    <svg
      viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`}
      role="img"
      aria-label={label}
      style={{ background: '#4a4a4a' }}
    >
      {d.faces.map((f, i) => (
        <polygon
          key={i}
          points={f.quad.map((p) => `${p.x},${p.y}`).join(' ')}
          fill={f.kind === 'unit' ? FILL[f.face] : FILL[f.kind]}
          stroke="#111"
          strokeWidth={r / 8}
        />
      ))}
      {d.corners.map((p, i) =>
        i <= cur ? (
          <circle
            key={i}
            cx={p.x}
            cy={p.y}
            r={i === cur ? r : r / 2}
            fill={i === cur ? '#e0102a' : '#2fbf4a'}
            stroke="#fff"
            strokeWidth={r / 4}
          />
        ) : null,
      )}
    </svg>
  );
}

/** The piece in the drawing with a small margin. */
function wholeBox(d: Drawing) {
  const all = d.faces.flatMap((f) => f.quad);
  const x = Math.min(...all.map((p) => p.x)),
    y = Math.min(...all.map((p) => p.y));
  const w = Math.max(...all.map((p) => p.x)) - x,
    h = Math.max(...all.map((p) => p.y)) - y;
  const m = w / 30;
  return { x: x - m, y: y - m, w: w + 2 * m, h: h + 2 * m };
}

export function TopsEightPanel({
  task,
  st,
  ctl,
  result,
  onByHand,
}: {
  task: DevTask;
  st: MarkerState | null;
  ctl: React.RefObject<MarkerControl | null>;
  result: EightResult | null;
  onByHand: () => void;
}) {
  const d = useMemo(() => eightDrawing(task.slot), [task.slot]);
  const view = parseSlotKey(task.slot)!.view;
  const strips = topsElements(TOPS_GEOMETRY, parseSlotKey(task.slot)!.piece)
    .length;
  const placed = st?.placed.filter(Boolean).length ?? 0;
  const cur = st && st.cur >= 0 ? st.cur : RESECTION_N - 1;
  const done = !!st && st.cur < 0;
  // the clicks the saved file was made from: a change after saving asks again
  const [saved, setSaved] = useState<MarkerState['points'] | null>(null);
  const isSaved = !!saved && saved === st?.points;
  const file = `${task.exportKey}.clicks.json`;
  const save = () => {
    ctl.current?.exportClicks({ overlayConfirmed: true });
    setSaved(st!.points);
  };
  const byHand = () => {
    // the 8 clicks are kept as a file too, marked as not accepted
    if (done) ctl.current?.exportClicks({ overlayConfirmed: false });
    onByHand();
  };
  const c = d.corners[cur];
  return (
    <section className="steppanel" data-testid="eight">
      <p className="goal">{task.goal}</p>
      {!st?.hasPhoto && <p className="note">Opening the photo...</p>}
      {!done && (
        <div data-testid="step" aria-live="polite">
          <h3>
            Corner {cur + 1} of {RESECTION_N}
          </h3>
          <p className="stepText">
            On your photo, click the corner that has the red dot in the drawing.{' '}
            {d.texts[cur]}
          </p>
          <div className="eightpics">
            <Picture
              d={d}
              cur={cur}
              box={wholeBox(d)}
              label={`Drawing of the whole piece with ${strips} blocks and strips: the red dot is corner ${cur + 1}`}
            />
            <Picture
              d={d}
              cur={cur}
              box={{ x: c.x - 120, y: c.y - 75, w: 240, h: 150 }}
              label={`Close-up: the red dot is corner ${cur + 1}`}
            />
          </div>
          <p className="note">
            The drawing is not your photo, so its colours differ.
            {view === 'overhead'
              ? ' In your photo the upright walls should be at the bottom, as in the drawing.'
              : view === 'perp45'
                ? ' It is drawn from behind, like your photo.'
                : ''}
          </p>
        </div>
      )}
      {done && result?.pass && (
        <div data-testid="eight-check" aria-live="polite">
          <h3>Do the yellow lines sit on the edges in your photo?</h3>
          <p>
            Look at every yellow box. Its sides should run along the edges of
            the block or strip under it. Press + to look closer.
          </p>
        </div>
      )}
      {done && !result?.pass && (
        <div data-testid="eight-check" aria-live="polite">
          <h3>Please mark this photo by hand</h3>
          <p>
            The 8 points do not fit the shape of the print well enough for this
            photo.
          </p>
        </div>
      )}
      <p className="note" data-testid="eight-progress">
        {placed} of {RESECTION_N} corners clicked
      </p>
      <div className="actions wrap">
        <button
          className="ghost small"
          disabled={!st?.canUndo}
          onClick={() => ctl.current?.undo()}
        >
          Undo the last click
        </button>
        {done && result?.pass && (
          <button className="small" onClick={save}>
            Looks right
          </button>
        )}
        {done && (
          <button
            className={result?.pass ? 'ghost small' : 'small'}
            onClick={byHand}
          >
            Mark this photo by hand
          </button>
        )}
      </div>
      {isSaved && (
        <p className="note" role="status">
          Saved {file} to your downloads. Send that file to Claude in the chat.
        </p>
      )}
      <p className="note">
        The photo stays on this device: nothing is uploaded.
      </p>
    </section>
  );
}
