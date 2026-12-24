import { useEffect, useRef, useState } from 'react';
import {
  LIGHT_PRESETS,
  presetOf,
  type LightDir,
  type LightId,
} from '../lib/viewerLighting';
import { useExclusive } from '../hooks/useExclusive';
import {
  Button,
  Field,
  IconButton,
  LightDial,
  LinkButton,
  Segmented,
  TextField,
  Toggle,
  Toolbar,
  type IconName,
} from '../ui';

export type ViewKind = 'painted' | 'predicted';

/** The model's own colours or the predicted print, at the top of the stage. */
export function ViewSwitch({
  mode,
  onMode,
  modelTip = 'The colours of the model',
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
          tip: 'How the print will look with your filaments',
        },
      ]}
    />
  );
}

export interface OrientProps {
  laying: boolean;
  rotated: boolean;
  onLay: () => void;
  onTip: (axis: 'x' | 'y', deg: number) => void;
  onTurn: (deg: number) => void;
  onReset: () => void;
}

const TIPS: [IconName, string, 'x' | 'y', number][] = [
  ['arrow-up', 'Tip back', 'x', -90],
  ['arrow-right', 'Tip right', 'y', 90],
  ['arrow-down', 'Tip forward', 'x', 90],
  ['arrow-left', 'Tip left', 'y', -90],
];

/** Print orientation: what the preview shows is what the export carries. */
function OrientPanel({
  laying,
  rotated,
  onLay,
  onTip,
  onTurn,
  onReset,
  step,
  onStep,
}: OrientProps & { step: string; onStep: (s: string) => void }) {
  const deg = Math.min(180, Math.max(0, Number(step) || 0));
  const button = (
    icon: IconName,
    name: string,
    tip: string,
    run: () => void,
  ) => (
    <IconButton
      key={name}
      icon={icon}
      label={name}
      tip={tip}
      tipPos="up"
      onClick={run}
    />
  );
  return (
    <Toolbar name="Print orientation" className="toolpanel orient">
      <Button
        icon="box"
        block
        selected={laying}
        aria-pressed={laying}
        tip="Then click a face of the model to lay it flat on the bed"
        onClick={onLay}
      >
        {laying ? 'Click a face' : 'Lay a face down'}
      </Button>
      <div className="orientrow">
        {button('rotate-ccw', 'Turn left', 'Turn left on the bed', () =>
          onTurn(deg),
        )}
        {TIPS.map(([icon, name, axis, by]) =>
          button(icon, name, `${name} 90°`, () => onTip(axis, by)),
        )}
        {button('rotate-cw', 'Turn right', 'Turn right on the bed', () =>
          onTurn(-deg),
        )}
      </div>
      <div className="orientfoot">
        <Field label="Turn by" inline>
          <TextField
            type="number"
            unit="°"
            min={0}
            max={180}
            step={5}
            aria-label="Turn by degrees"
            value={step}
            onChange={(e) => onStep(e.target.value)}
          />
        </Field>
        <LinkButton
          aria-label="Reset orientation"
          disabled={!rotated}
          onClick={onReset}
        >
          Reset
        </LinkButton>
      </div>
    </Toolbar>
  );
}

function LightPanel({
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

/** The tools at the right edge of the stage: fit view, light, orientation, see-through. */
export function StageRail({
  onFit,
  light,
  onLight,
  dir,
  onDir,
  onDirReset,
  seeThrough,
  onSeeThrough,
  orient,
}: {
  onFit: () => void;
  light: LightId;
  onLight: (id: LightId) => void;
  dir: LightDir;
  onDir: (d: LightDir) => void;
  onDirReset: () => void;
  seeThrough: boolean;
  onSeeThrough: (on: boolean) => void;
  orient: OrientProps;
}) {
  const [open, setOpen] = useState<'light' | 'orient' | null>(null);
  const [step, setStep] = useState('15');
  const root = useRef<HTMLDivElement>(null);
  useExclusive(open !== null, () => setOpen(null));
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => {
      // Escape inside a modal dialog belongs to that dialog
      const at = e.target instanceof Element ? e.target : null;
      if (e.key !== 'Escape' || at?.closest('.overlay, [aria-modal="true"]'))
        return;
      e.preventDefault();
      setOpen(null);
    };
    // the orientation panel stays while the model is clicked: laying a face down needs that click
    const away = (e: PointerEvent) => {
      if (open === 'light' && !root.current?.contains(e.target as Node))
        setOpen(null);
    };
    document.addEventListener('keydown', key, true);
    document.addEventListener('pointerdown', away);
    return () => {
      document.removeEventListener('keydown', key, true);
      document.removeEventListener('pointerdown', away);
    };
  }, [open]);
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
  const toggle = (p: 'light' | 'orient') =>
    setOpen((now) => (now === p ? null : p));
  return (
    <div ref={root}>
      <Toolbar name="View tools" column className="rail">
        {tool('maximize', 'Fit view', 'Fit view', onFit)}
        {tool(
          'sun',
          `Lighting: ${presetOf(light).label}`,
          'Lighting',
          () => toggle('light'),
          { 'aria-expanded': open === 'light' },
        )}
        {tool(
          'rotate-3d',
          'Orientation',
          'Print orientation',
          () => toggle('orient'),
          { 'aria-expanded': open === 'orient' },
        )}
        {tool(
          'droplets',
          'Show transparency',
          'Show see-through parts',
          () => onSeeThrough(!seeThrough),
          { pressed: seeThrough },
        )}
      </Toolbar>
      {open === 'light' && (
        <LightPanel
          value={light}
          onPick={onLight}
          dir={dir}
          onDir={onDir}
          onDirReset={onDirReset}
        />
      )}
      {open === 'orient' && (
        <OrientPanel {...orient} step={step} onStep={setStep} />
      )}
    </div>
  );
}
