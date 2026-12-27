// The picture of the card with every patch and strip section a photo did not give a reading for: one picture per
// photo with a miss, and with several photos one for all of them together. The list beside each picture says in
// words what the marks show.
import { useEffect, useState } from 'react';
import '../styles/misses.css';
import type { CardPlan } from '../lib/calibration/card';
import {
  allMisses,
  anyMiss,
  notUsed,
  photoMisses,
  sectionName,
  type MissWhy,
  type PhotoMisses,
  type SectionMiss,
} from '../lib/calibration/misses';
import {
  readingsOfText,
  readingsText,
  type ReadingsBlock,
} from '../lib/calibration/readings';
import { StatusSymbol } from '../ui';
import { CardExample } from './CardMarker';

interface Marks {
  cells: number[];
  sections: SectionMiss[];
}

/** An outline (dashed: another photo read it) with a cross where the calibration does without. */
function Mark({
  x,
  y,
  w,
  h,
  out,
  badge,
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  out: boolean;
  /** the cross in the top right corner, beside a patch number; else across the middle */
  badge: boolean;
}) {
  const r = 4;
  const cx = badge ? x + w - r : x + w / 2;
  const cy = badge ? y + r : y + h / 2;
  const arm = badge ? r * 0.7 : Math.min(w, 10) / 2;
  const cross = `M${cx - arm} ${cy - arm}l${2 * arm} ${2 * arm}m0 ${-2 * arm}l${-2 * arm} ${2 * arm}`;
  return (
    <g className={out ? 'miss-mark' : 'miss-mark elsewhere'}>
      <rect className="halo" x={x} y={y} width={w} height={h} />
      <rect className="line" x={x} y={y} width={w} height={h} />
      {out && (
        <>
          {badge && <circle className="badge" cx={cx} cy={cy} r={r + 1.5} />}
          <path className="halo" d={cross} />
          <path className="line" d={cross} />
        </>
      )}
    </g>
  );
}

function Picture({
  plan,
  label,
  out,
  elsewhere,
}: {
  plan: CardPlan;
  label: string;
  out: Marks;
  elsewhere: Marks;
}) {
  const rows = plan.rows;
  const rowH = plan.height / rows;
  return (
    <CardExample
      plan={plan}
      cur={-1}
      corners={false}
      label={label}
      testId="miss-picture"
    >
      {(s) =>
        [
          { marks: elsewhere, isOut: false },
          { marks: out, isOut: true },
        ].map(({ marks, isOut }) => (
          <g key={String(isOut)}>
            {marks.cells.map((i) => {
              const n = plan.nubs[i];
              return (
                <Mark
                  key={i}
                  x={n.u0 * s}
                  y={n.v0 * s}
                  w={(n.u1 - n.u0) * s}
                  h={(n.v1 - n.v0) * s}
                  out={isOut}
                  badge
                />
              );
            })}
            {marks.sections.map((m) => {
              const st = plan.strips[m.strip];
              // a black strip is too narrow for its mark: at least 14 drawing units
              const w = Math.max(14, (st.u1 - st.u0) * s);
              return (
                <Mark
                  key={`${m.strip}:${m.row}`}
                  x={((st.u0 + st.u1) * s - w) / 2}
                  y={m.row * rowH * s + 2}
                  w={w}
                  h={rowH * s - 4}
                  out={isOut}
                  badge={false}
                />
              );
            })}
          </g>
        ))
      }
    </CardExample>
  );
}

const patches = (cells: number[]) =>
  `patch${cells.length > 1 ? 'es' : ''} ${cells.map((c) => c + 1).join(', ')}`;

/** One line per reason: "Glare: patches 3, 5; white strip left of 6". */
function reasons(plan: CardPlan, p: PhotoMisses): [MissWhy, string][] {
  const whys = new Set([...p.cells.values(), ...p.sections.map((s) => s.why)]);
  return [...whys].map((why) => {
    const cells = [...p.cells].filter(([, w]) => w === why).map(([c]) => c);
    return [
      why,
      [
        ...(cells.length ? [patches(cells)] : []),
        ...p.sections
          .filter((s) => s.why === why)
          .map((s) => sectionName(plan, s)),
      ].join('; '),
    ];
  });
}

const upper = (s: string) => s[0].toUpperCase() + s.slice(1);

export function MissMap({
  plan,
  photos,
  used,
  title,
}: {
  plan: CardPlan;
  photos: readonly PhotoMisses[];
  /** cells the calibration uses */
  used: ReadonlySet<number>;
  title?: string;
}) {
  if (!anyMiss(photos)) return null;
  const all = allMisses(plan, photos, used);
  const clean = photos.filter(
    (p) => !notUsed(p) && p.cells.size === 0 && p.sections.length === 0,
  );
  const items = (marks: Marks) =>
    [
      ...(marks.cells.length ? [patches(marks.cells)] : []),
      ...marks.sections.map((s) => sectionName(plan, s)),
    ].join('; ');
  const out = { cells: all.leftOut, sections: all.sectionsOut };
  const elsewhere = {
    cells: all.elsewhere,
    sections: all.sectionsElsewhere,
  };
  return (
    <section
      className="misses"
      aria-label={title ?? 'Not read'}
      data-testid="misses"
    >
      <h3>
        <StatusSymbol kind="warn" tone="warn" /> {title ?? 'Not read'}
      </h3>
      {clean.length > 0 && (
        <p data-testid="misses-clean">
          {clean.length > 1 ? 'Photos' : 'Photo'}{' '}
          {clean.map((p) => p.photo).join(', ')}: everything read
        </p>
      )}
      <div className="misses-grid">
        {photos
          .filter((p) => !clean.includes(p))
          .map((p) => {
            const unused = notUsed(p);
            const name = `Photo ${p.photo}`;
            return (
              <figure key={p.photo} data-testid={`misses-photo-${p.photo}`}>
                <figcaption>
                  {name}
                  {unused && ': not used'}
                </figcaption>
                {!unused && (
                  <>
                    <Picture
                      plan={plan}
                      label={`${name}: what was not read`}
                      out={{ cells: [...p.cells.keys()], sections: p.sections }}
                      elsewhere={{ cells: [], sections: [] }}
                    />
                    <ul>
                      {reasons(plan, p).map(([why, what]) => (
                        <li key={why}>
                          <b>{upper(why)}:</b> {what}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </figure>
            );
          })}
        {photos.length > 1 &&
          out.cells.length +
            out.sections.length +
            elsewhere.cells.length +
            elsewhere.sections.length >
            0 && (
            <figure data-testid="misses-all">
              <figcaption>All photos</figcaption>
              <Picture
                plan={plan}
                label="All photos: what was not read"
                out={out}
                elsewhere={elsewhere}
              />
              <ul>
                {(out.cells.length > 0 || out.sections.length > 0) && (
                  <li>
                    <b>Left out (cross):</b> {items(out)}
                  </li>
                )}
                {(elsewhere.cells.length > 0 ||
                  elsewhere.sections.length > 0) && (
                  <li>
                    <b>Read in another photo (dashed):</b> {items(elsewhere)}
                  </li>
                )}
              </ul>
            </figure>
          )}
      </div>
    </section>
  );
}

/** The newest readings of a calibration now in use that kept what its photos read. */
function newestBlock(
  blocks: ReadingsBlock[],
  fittedAt: ReadonlySet<string>,
): ReadingsBlock | undefined {
  return blocks
    .filter((b) => fittedAt.has(b.fittedAt) && b.plan && b.shots?.length)
    .sort((a, b) => (a.fittedAt < b.fittedAt ? 1 : -1))[0];
}

/** What the photos of the saved calibration did not read. */
export function SavedMisses({ fittedAt }: { fittedAt: readonly string[] }) {
  const [block, setBlock] = useState<ReadingsBlock>();
  const times = fittedAt.join('|');
  useEffect(() => {
    let live = true;
    void readingsText().then((text) => {
      if (live)
        setBlock(
          newestBlock(
            readingsOfText(text ?? undefined),
            new Set(times.split('|')),
          ),
        );
    });
    return () => {
      live = false;
    };
  }, [times]);
  if (!block?.plan || !block.shots) return null;
  const setAside = block.readings.flatMap((r) =>
    r.photos
      .filter((p) => !p.used)
      .map((p) => ({ cell: r.cell, photo: p.photo, kind: p.why })),
  );
  const plan = block.plan;
  return (
    <MissMap
      title="Not read for your calibration"
      plan={plan}
      photos={block.shots.map((s) => photoMisses(plan, s, setAside))}
      used={new Set(block.readings.map((r) => r.cell))}
    />
  );
}
