// The finder's rendered test set (tools/cardrender/detect): made-up photos read through the app's own decoder and card
// finder, each with the layout of the card its truth names. Writes OUT/pilot.json (found or refused with its reasons,
// the reader's guards, corner error against the truth, and the refused search's best outline) and OUT/NAME.{rgba,json},
// the decoded picture. No colour reading is kept. A refused search's best placement is judged too, with the turn of the
// card it fits best. A scene without a readable card (truth.white) counts every acceptance as wrong.
// With FRAMES set, each photo is searched in that many frames (whole, then cut by up to 59 px a side), one row each:
// the finder's outcome near a tie moves with the frame.
// With EXTRA set, each photo is also searched with the other cards' layouts (any acceptance is wrong), turned by 90 and
// 180 degrees as with a wrong orientation tag, and cropped to the middle as a phone's digital zoom does.
// Run: PHOTOS=<dir of *.detect-only.dng and *.truth.json, of shots.py> OUT=<dir> npx vitest run -c sims/vitest.sims.config.ts
//      sims/render_pilot.sim.ts
import { it } from 'vitest';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { decodeDng } from '../src/lib/calibration/raw/dng';
import { applyOrientation } from '../src/lib/calibration/raw/orient';
import {
  layoutOf,
  type DetectPhoto,
  type PhotoDetection,
} from '../src/lib/calibration/cardDetectJob';
import { findSteps, runFind } from '../src/lib/calibration/cardFinder';
import { measureCard, type Corners } from '../src/lib/calibration/cardMeasure';
import { planCard } from '../src/lib/calibration/card';
import { DETECT_TOLERANCE_MM } from '../src/lib/calibration/cardDetectV2';
import type { CardLayout } from '../src/lib/calibration/cardDetect';
import { MAX_PX } from '../src/lib/calibration/photoLoad';
import { builtinModel } from '../tests/fixtures/historical/ownerFit';

type Point = { x: number; y: number };

// every card the app can lay out that is not the one photographed
function otherLayouts(own: CardLayout): CardLayout[] {
  const seen = new Map([[JSON.stringify(own), own]]);
  for (let pick = 1; pick < 32; pick++) {
    try {
      const plan = planCard([1, 2, 3, 4, 5].filter((_, i) => pick & (1 << i)));
      const layout = layoutOf(plan);
      seen.set(JSON.stringify(layout), layout);
    } catch {
      // a set without a usable filament has no card
    }
  }
  return [...seen.values()].slice(1);
}

// a search that throws (no usable reference) is a refusal
function find(photo: DetectPhoto, layout: CardLayout): PhotoDetection {
  let found: PhotoDetection | undefined;
  try {
    runFind(findSteps(photo, layout), {
      progress: () => {},
      done: (d) => {
        found = d;
      },
    }).resume();
  } catch (e) {
    return { confidence: 0, reasons: [`error: ${(e as Error).message}`] };
  }
  return found!;
}

// how far corners are from the truth, in mm, and by how many quarter turns of the card they fit best
function judgeCorners(
  corners: Point[],
  truth: [number, number][],
  pxPerMm: number,
) {
  const off = (turn: number) =>
    corners.map(
      (c, i) =>
        Math.hypot(
          c.x - truth[(i + turn) % 4][0],
          c.y - truth[(i + turn) % 4][1],
        ) / pxPerMm,
    );
  const turn = [0, 1, 2, 3].reduce((a, b) =>
    Math.max(...off(b)) < Math.max(...off(a)) ? b : a,
  );
  return { turn, mm: Math.max(...off(0)), mmTurned: Math.max(...off(turn)) };
}

// which of the cards the corners lie nearest to
function nearer(
  corners: Point[],
  cards: [number, number][][],
  pxPerMm: number,
) {
  const off = cards.map((c) => judgeCorners(corners, c, pxPerMm).mmTurned);
  return off.indexOf(Math.min(...off));
}

// the picture turned clockwise by a quarter turn, with where a point of it goes
function quarterTurn(photo: DetectPhoto) {
  const { width: w, height: h, data } = photo;
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      for (let c = 0; c < 4; c++)
        out[4 * (x * h + h - 1 - y) + c] = data[4 * (y * w + x) + c];
  return {
    photo: { width: h, height: w, data: out },
    move: ([x, y]: [number, number]): [number, number] => [h - 1 - y, x],
  };
}

function zoomed(photo: DetectPhoto, zoom: number) {
  const x0 = Math.round((photo.width * (1 - 1 / zoom)) / 2);
  const y0 = Math.round((photo.height * (1 - 1 / zoom)) / 2);
  const width = photo.width - 2 * x0;
  const height = photo.height - 2 * y0;
  const out = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width * 4; x++)
      out[4 * y * width + x] =
        photo.data[4 * ((y + y0) * photo.width + x0) + x];
  return {
    photo: { width, height, data: out },
    move: ([x, y]: [number, number]): [number, number] => [x - x0, y - y0],
  };
}

// frame k of a photo: 0 the whole of it, else a side each cut by 0 to 59 px, the same for every photo
function frames(photo: DetectPhoto, count: number) {
  let s = 12345;
  const random = () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
  return Array.from({ length: count }, (_, k) => {
    const [l, t, r, b] = [0, 1, 2, 3].map(() =>
      k ? Math.floor(random() * 60) : 0,
    );
    const width = photo.width - l - r;
    const height = photo.height - t - b;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width * 4; x++)
        data[4 * y * width + x] =
          photo.data[4 * ((y + t) * photo.width + l) + x];
    return { photo: { width, height, data }, left: l, top: t };
  });
}

// what was found in a frame, in the whole photo's pixels
function inPhoto(d: PhotoDetection, left: number, top: number): PhotoDetection {
  const move = (c: Point) => ({ x: c.x + left, y: c.y + top });
  return {
    ...d,
    corners: d.corners?.map(move) as Corners | undefined,
    candidate: d.candidate?.map(move) as Corners | undefined,
  };
}

function extraCases(
  photo: DetectPhoto,
  layout: CardLayout,
  others: CardLayout[],
  cards: [number, number][][],
  pxPerMm: number,
  zoom: number,
  none: boolean,
) {
  const out = others.map((other, i) => ({
    case: `layout ${other.width} x ${other.height} mm (${i})`,
    found: !!find(photo, other).corners,
    wrong: false,
  }));
  for (const row of out) row.wrong = row.found;
  const quarter = quarterTurn(photo);
  const half = quarterTurn(quarter.photo);
  const cropped = zoomed(photo, zoom);
  const moved = [
    {
      case: 'turned 90',
      photo: quarter.photo,
      cards: cards.map((c) => c.map(quarter.move)),
    },
    {
      case: 'turned 180',
      photo: half.photo,
      cards: cards.map((c) => c.map(quarter.move).map(half.move)),
    },
    {
      case: `zoom ${zoom.toFixed(2)}`,
      photo: cropped.photo,
      cards: cards.map((c) => c.map(cropped.move)),
    },
  ];
  for (const m of moved) {
    const d = find(m.photo, layout);
    // a card the crop cuts is no readable card
    const truth = m.cards[d.corners ? nearer(d.corners, m.cards, pxPerMm) : 0];
    const whole = truth.every(
      ([x, y]) => x >= 0 && y >= 0 && x < m.photo.width && y < m.photo.height,
    );
    out.push({
      case: m.case,
      found: !!d.corners,
      wrong:
        !!d.corners &&
        (none ||
          !whole ||
          judgeCorners(d.corners, truth, pxPerMm).mm > DETECT_TOLERANCE_MM),
    });
  }
  return out;
}

it('render pilot', () => {
  const from = process.env.PHOTOS!;
  const out = process.env.OUT!;
  mkdirSync(out, { recursive: true });
  const m = builtinModel();
  const bases = {
    whiteBase: m.measuredBase?.[4],
    blackBase: m.measuredBase?.[3],
  };
  const rows: unknown[] = [];
  // also of a scene whose every photo was left out
  writeFileSync(join(out, 'pilot.json'), '[]');
  for (const file of readdirSync(from).sort()) {
    if (!file.endsWith('.detect-only.dng')) continue;
    const name = file.replace('.detect-only.dng', '');
    const truth = JSON.parse(
      readFileSync(join(from, `${name}.truth.json`), 'utf8'),
    ) as {
      corners: [number, number][];
      card: string;
      unreadable?: string;
      second?: [number, number][];
    };
    // of two cards, a reading of either is not wrong
    const none = !!truth.unreadable && !truth.second;
    const plan = planCard([...truth.card].map(Number));
    const buf = readFileSync(join(from, file));
    const r = decodeDng(
      buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
      { maxDim: MAX_PX },
    );
    const image = applyOrientation(r.image, r.orientation);
    writeFileSync(join(out, `${name}.rgba`), Uint8Array.from(image.data));
    writeFileSync(
      join(out, `${name}.json`),
      JSON.stringify({ w: image.width, h: image.height }),
    );
    const pxPerMm =
      Math.hypot(
        truth.corners[1][0] - truth.corners[0][0],
        truth.corners[1][1] - truth.corners[0][1],
      ) / plan.width;
    const cards = truth.second
      ? [truth.corners, truth.second]
      : [truth.corners];
    const judge = (det: PhotoDetection, ms: number) => {
      const row: Record<string, unknown> = {
        found: !!det.corners,
        reasons: det.reasons,
        corners: det.corners,
        candidate: det.corners ? undefined : det.candidate,
        ms,
      };
      const seen = det.corners ?? det.candidate;
      const at = seen ? nearer(seen, cards, pxPerMm) : 0;
      if (seen) {
        row.card = at;
        row.fit = judgeCorners(seen, cards[at], pxPerMm);
      }
      if (det.corners) {
        row.error = det.corners.map((c, i) =>
          Math.hypot(c.x - cards[at][i][0], c.y - cards[at][i][1]),
        );
        const meas = measureCard(
          { image, corners: det.corners as Corners, cornerCov: det.cov },
          plan,
          bases,
        );
        row.refusal = meas.refusal ?? null;
        row.measureReasons = meas.reasons;
        row.readable = meas.nubs.length;
      }
      return row;
    };
    const count = Number(process.env.FRAMES ?? 1);
    for (const [k, frame] of frames(image, count).entries()) {
      const start = Date.now();
      const found = find(frame.photo, layoutOf(plan));
      const ms = Date.now() - start;
      const row = judge(inPhoto(found, frame.left, frame.top), ms);
      if (process.env.EXTRA)
        // 1.2 to 2 times, in the order of the photos
        row.extra = extraCases(
          image,
          layoutOf(plan),
          otherLayouts(layoutOf(plan)),
          cards,
          pxPerMm,
          1.2 + 0.8 * ((rows.length * 0.618) % 1),
          none,
        );
      const label = count > 1 ? `${name}-f${k}` : name;
      rows.push({ name: label, source: 'rendered', ...row });
      console.log(label, row.found);
    }
    writeFileSync(join(out, 'pilot.json'), JSON.stringify(rows, null, 1));
  }
}, 14_400_000);
