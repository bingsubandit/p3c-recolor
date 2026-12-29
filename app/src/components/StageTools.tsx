import { useEffect, useRef, useState } from 'react';
import {
  LIGHT_PRESETS,
  presetOf,
  type LightDir,
  type LightId,
} from '../lib/viewerLighting';
import { useExclusive } from '../hooks/useExclusive';
import { AXES, SNAP_DEG, type Axis } from '../lib/rotateGizmo';
import {
  Button,
  Icon,
  IconButton,
  LightDial,
  Menu,
  Segmented,
  Toggle,
  Toolbar,
  type IconName,
} from '../ui';

export type ViewKind = 'painted' | 'predicted';

/** The model's own colours or the predicted print, at the top of the stage. */
export function ViewSwitch({
  mode,
  onMode,
  modelTip = 'Model colours',
}: {
  mode: ViewKind;
  onMode: (m: ViewKind) => void;
  modelTip?: string;
}) {
  return (
    <Toggle
      name="View"
      className="viewswitch"
      value={mode}
      onChange={onMode}
      options={[
        { value: 'painted', label: 'Model', tip: modelTip },
        {
          value: 'predicted',
          label: 'Print',
          tip: 'Predicted print',
        },
      ]}
    />
  );
}

export interface OrientProps {
  /** the rotate tool is on: rings and standing faces on the model */
  on: boolean;
  rotated: boolean;
  onToggle: (on: boolean) => void;
  onTurn: (axis: Axis, deg: number) => void;
  onReset: () => void;
}

const KEY_STEPS: Record<string, number> = {
  ArrowLeft: -SNAP_DEG,
  ArrowDown: -SNAP_DEG,
  ArrowRight: SNAP_DEG,
  ArrowUp: SNAP_DEG,
};

/**
 * Beside the rings only what they cannot do: Reset once the model is turned, and for the keyboard one button per
 * axis (out of sight until it has the focus) that the arrow keys turn.
 */
function RotateTools({ rotated, onTurn, onReset }: OrientProps) {
  const [said, setSaid] = useState('');
  const turn = (axis: Axis, deg: number) => {
    setSaid(`Turned ${deg}° about ${axis.toUpperCase()}`);
    onTurn(axis, deg);
  };
  return (
    <>
      {rotated && (
        <Toolbar name="Orientation" className="toolpanel rotatetools">
          <Button
            icon="rotate-ccw"
            aria-label="Reset orientation"
            onClick={onReset}
          >
            Reset
          </Button>
        </Toolbar>
      )}
      <Toolbar name="Turn with the arrow keys" className="toolpanel axiskeys">
        {AXES.map((a) => (
          <Button
            key={a}
            aria-label={`${a.toUpperCase()} axis`}
            aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown"
            onClick={() => turn(a, SNAP_DEG)}
            onKeyDown={(e) => {
              const by = KEY_STEPS[e.key];
              if (!by) return;
              e.preventDefault();
              turn(a, by);
            }}
          >
            {a.toUpperCase()} axis
          </Button>
        ))}
      </Toolbar>
      <span className="vh" aria-live="polite">
        {said}
      </span>
    </>
  );
}

export function LightPanel({
  value,
  onPick,
  dir,
  onDir,
  onDirReset,
}: {
  value: LightId;
  onPick: (id: LightId) => void;
  dir: LightDir;
  onDir: (d: LightDir) => void;
  onDirReset: () => void;
}) {
  return (
    <Toolbar name="Lighting" className="toolpanel light">
      <Segmented
        name="Light preset"
        className="lights"
        value={value}
        onChange={onPick}
        options={LIGHT_PRESETS.map((p) => ({
          value: p.id,
          label: p.label,
          tip: p.rationale,
          picture: <i className={`ball ${p.id}`} aria-hidden="true" />,
        }))}
      />
      {!presetOf(value).headlight && (
        <LightDial dir={dir} onChange={onDir} onReset={onDirReset} />
      )}
    </Toolbar>
  );
}

/** The tools at the right edge of the stage: fit view, light, rotate, transparency. */
export function StageRail({
  onFit,
  light,
  onLight,
  dir,
  onDir,
  onDirReset,
  seeThrough,
  onSeeThrough,
  plate,
  onPlate,
  orient,
  compact = false,
  onLightPage,
}: {
  /** phone: the light panel is a page of the sheet */
  onLightPage?: () => void;
  /** phone: a short row, the rarer tools in a menu */
  compact?: boolean;
  onFit: () => void;
  light: LightId;
  onLight: (id: LightId) => void;
  dir: LightDir;
  onDir: (d: LightDir) => void;
  onDirReset: () => void;
  seeThrough: boolean;
  onSeeThrough: (on: boolean) => void;
  plate: boolean;
  onPlate: (on: boolean) => void;
  orient: OrientProps;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const { on, onToggle } = orient;
  useExclusive(open, () => setOpen(false));
  useExclusive(on, () => onToggle(false));
  useEffect(() => {
    if (!open && !on) return;
    const key = (e: KeyboardEvent) => {
      // Escape inside a modal dialog belongs to that dialog
      const at = e.target instanceof Element ? e.target : null;
      if (e.key !== 'Escape' || at?.closest('.overlay, [aria-modal="true"]'))
        return;
      e.preventDefault();
      // what was focused goes away with the tool: the focus returns to the button that opened it
      const back = open
        ? '[aria-label^="Lighting"], [aria-label="More view tools"]'
        : '[aria-label="Rotate"]';
      if (at?.closest('.toolpanel'))
        root.current?.querySelector<HTMLElement>(back)?.focus();
      setOpen(false);
      onToggle(false);
    };
    // the light panel closes on a click outside; the rotate tool works on the model and stays
    const away = (e: PointerEvent) => {
      if (open && !root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', key, true);
    document.addEventListener('pointerdown', away);
    return () => {
      document.removeEventListener('keydown', key, true);
      document.removeEventListener('pointerdown', away);
    };
  }, [open, on, onToggle]);
  const tool = (
    icon: IconName,
    name: string,
    tip: string,
    run: () => void,
    state: { pressed?: boolean; 'aria-expanded'?: boolean } = {},
  ) => (
    <IconButton
      icon={icon}
      label={name}
      tip={tip}
      data-tip={state['aria-expanded'] ? undefined : tip}
      tipPos="end"
      {...state}
      onClick={run}
    />
  );
  const fit = tool('maximize', 'Fit view', 'Fit view', onFit);
  const rotate = tool('rotate-3d', 'Rotate', 'Rotate', () => onToggle(!on), {
    'aria-expanded': on,
  });
  return (
    <div ref={root}>
      {compact ? (
        <Toolbar name="View tools" className="stagetools">
          {fit}
          {rotate}
          <Menu
            label="More view tools"
            align="end"
            items={[
              {
                id: 'light',
                label: `Lighting: ${presetOf(light).label}`,
                icon: 'sun',
                onSelect: onLightPage ?? (() => setOpen(true)),
              },
              {
                id: 'plate',
                label: 'Build plate',
                checked: plate,
                onSelect: () => onPlate(!plate),
              },
              {
                id: 'see',
                label: 'Show transparency',
                checked: seeThrough,
                onSelect: () => onSeeThrough(!seeThrough),
              },
            ]}
          >
            <Icon name="ellipsis" size={20} />
          </Menu>
        </Toolbar>
      ) : (
        <Toolbar name="View tools" column className="rail">
          {fit}
          {tool(
            'sun',
            `Lighting: ${presetOf(light).label}`,
            'Lighting',
            () => setOpen((o) => !o),
            { 'aria-expanded': open },
          )}
          {rotate}
          {tool(
            'grid-3x3',
            'Build plate',
            'Build plate',
            () => onPlate(!plate),
            {
              pressed: plate,
            },
          )}
          {tool(
            'droplets',
            'Show transparency',
            'Show transparency',
            () => onSeeThrough(!seeThrough),
            { pressed: seeThrough },
          )}
        </Toolbar>
      )}
      {open && (
        <LightPanel
          value={light}
          onPick={onLight}
          dir={dir}
          onDir={onDir}
          onDirReset={onDirReset}
        />
      )}
      {on && <RotateTools {...orient} />}
    </div>
  );
}
