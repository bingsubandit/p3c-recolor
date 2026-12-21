// The example drawing of one tops marking step: the synthetic render of the piece from the view, the current face
// outlined, its four corners numbered in the face's corner order and the corner to click now marked. See devTopsExample.ts.
import { useMemo } from 'react';
import type { Pt } from '../lib/calibration/measure';
import { parseSlotKey, topsViewNote, TOPS_GEOMETRY } from '../lib/devTops';
import {
  EXAMPLE_H,
  EXAMPLE_W,
  exampleImage,
  exampleStep,
} from '../lib/devTopsExample';

function dataUrl(slot: string): string | null {
  try {
    const { img } = exampleImage(TOPS_GEOMETRY, slot);
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext('2d');
    if (!g) return null;
    g.putImageData(
      new ImageData(new Uint8ClampedArray(img.data), img.width, img.height),
      0,
      0,
    );
    return c.toDataURL('image/png');
  } catch {
    return null;
  }
}

function Overlay({
  quad,
  cur,
  r,
}: {
  quad: Pt[];
  cur: number;
  r: number;
}) {
  return (
    <g>
      <polygon
        points={quad.map((p) => `${p.x},${p.y}`).join(' ')}
        fill="rgba(255,220,0,0.18)"
        stroke="#ffd400"
        strokeWidth={r / 3}
      />
      {quad.map((p, i) => (
        <g key={i} data-corner={i + 1}>
          <circle
            cx={p.x}
            cy={p.y}
            r={i === cur ? r * 1.5 : r}
            fill={i === cur ? '#e0102a' : '#222'}
            stroke="#fff"
            strokeWidth={r / 4}
          />
          <text
            x={p.x}
            y={p.y + r * 0.45}
            fontSize={r * 1.3}
            textAnchor="middle"
            fill="#fff"
            fontWeight="bold"
          >
            {i + 1}
          </text>
        </g>
      ))}
    </g>
  );
}

export default function TopsStepExample({
  slot,
  step,
}: {
  slot: string;
  step: number;
}) {
  const url = useMemo(() => dataUrl(slot), [slot]);
  const ex = exampleStep(TOPS_GEOMETRY, slot, step);
  const k = parseSlotKey(slot);
  if (!ex || !k) return null;
  const { crop } = ex;
  return (
    <figure className="topsexample" data-testid="tops-example">
      <svg
        viewBox={`0 0 ${EXAMPLE_W} ${EXAMPLE_H}`}
        role="img"
        aria-label={`Example drawing of the whole piece: the face to click is outlined in yellow, corner ${ex.step.corner + 1} is the red dot`}
        style={{ width: '100%', maxWidth: 480 }}
      >
        {url ? (
          <image href={url} width={EXAMPLE_W} height={EXAMPLE_H} />
        ) : (
          <rect width={EXAMPLE_W} height={EXAMPLE_H} fill="#888" />
        )}
        <Overlay quad={ex.quad} cur={ex.step.corner} r={9} />
      </svg>
      <svg
        viewBox={`${crop.x} ${crop.y} ${crop.w} ${crop.h}`}
        role="img"
        aria-label={`Close-up of the face: corners 1 to 4, the red dot is corner ${ex.step.corner + 1}`}
        style={{ width: '100%', maxWidth: 480 }}
      >
        {url ? (
          <image href={url} width={EXAMPLE_W} height={EXAMPLE_H} />
        ) : (
          <rect
            x={crop.x}
            y={crop.y}
            width={crop.w}
            height={crop.h}
            fill="#888"
          />
        )}
        <Overlay quad={ex.quad} cur={ex.step.corner} r={crop.w / 60} />
      </svg>
      <figcaption className="note">
        Drawn by the program from the print's own geometry, not a photo: your
        photo has other colours and may be turned. {topsViewNote(k.view)}
      </figcaption>
    </figure>
  );
}
