// Drawings of how to photograph the card. They show a scene, so their colours are those of the things drawn.
import type { ReactNode } from 'react';

const Scene = ({ children }: { children: ReactNode }) => (
  <svg viewBox="0 0 120 76" aria-hidden="true" focusable="false">
    <rect width={120} height={76} rx={8} fill="#e8e8e8" />
    {children}
  </svg>
);

const CELLS = ['#0086d6', '#ec008c', '#f4ee2a', '#161616', '#f5f5f5'];

/** The card standing on its black foot, seen from the front. */
const Card = ({ x = 30, y = 30, w = 60, h = 26 }) => (
  <g>
    {CELLS.map((c, i) => (
      <rect
        key={c}
        x={x + (i * w) / CELLS.length}
        y={y}
        width={w / CELLS.length}
        height={h}
        fill={c}
      />
    ))}
    <rect x={x - 3} y={y + h} width={w + 6} height={5} fill="#222" />
  </g>
);

export const FrontFacing = () => (
  <Scene>
    <Card x={24} y={18} w={72} h={32} />
    <text x={60} y={70} textAnchor="middle" fontSize={11} fill="#222">
      FRONT
    </text>
  </Scene>
);

export const DarkBehind = () => (
  <Scene>
    <rect x={14} y={8} width={92} height={46} rx={4} fill="#2b2b33" />
    <Card x={30} y={32} />
  </Scene>
);

export const LightInFront = () => (
  <Scene>
    <rect x={8} y={8} width={26} height={30} fill="#fff" stroke="#222" />
    <path d="M21 8v30M8 23h26" stroke="#222" />
    <path d="M34 12 108 40 108 64 34 36z" fill="#ffe9a6" opacity={0.7} />
    <Card x={54} y={34} w={52} h={22} />
  </Scene>
);

export const NoGlare = () => (
  <Scene>
    <rect x={36} y={4} width={48} height={68} rx={8} fill="#161616" />
    <rect x={40} y={10} width={40} height={56} rx={3} fill="#bdbdbd" />
    <Card x={44} y={28} w={32} h={16} />
    <circle
      cx={68}
      cy={34}
      r={7}
      fill="none"
      stroke="#ffcc00"
      strokeWidth={2}
    />
    <path
      d="M92 24v30M86 48l6 7 6-7"
      fill="none"
      stroke="#222"
      strokeWidth={2.5}
    />
    <circle cx={92} cy={14} r={5} fill="#ffb300" />
  </Scene>
);

export const PaperBeside = () => (
  <Scene>
    <rect x={8} y={14} width={42} height={52} fill="#fff" stroke="#999" />
    <Card x={52} y={30} w={56} h={26} />
  </Scene>
);

export const FiltersOff = () => (
  <Scene>
    <circle cx={60} cy={38} r={22} fill="none" stroke="#222" strokeWidth={3} />
    <circle cx={60} cy={38} r={10} fill="none" stroke="#222" strokeWidth={3} />
    <path d="M38 62 82 14" stroke="#c1271b" strokeWidth={4} />
  </Scene>
);
