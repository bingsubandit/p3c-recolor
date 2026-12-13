import { useState, type ComponentProps } from 'react';
import { Inspector } from '../../src/components/Inspector';
import { PalettePanel } from '../../src/components/PalettePanel';
import type { OptimizerParams } from '../../src/lib/optimizer';
import type { Transparency } from '../../src/lib/palette';
import type { Recipe } from '../../src/lib/types';

type PanelProps = ComponentProps<typeof PalettePanel>;

/**
 * Test harness: the palette next to its inspector, as in the app. A click on a row selects it (the harness
 * keeps `active` itself unless the test passes one) and the inspector shows that row. Handlers are the
 * callbacks the app wires; the tests assert on those.
 */
export function Workspace({
  params,
  onPick,
  onTarget,
  onUnmerge,
  onTransparency,
  onCustomMix,
  onResetTarget,
  onEditing,
  active: activeProp,
  onActive,
  ...panel
}: Omit<PanelProps, 'freezeOrder'> & {
  params: OptimizerParams;
  onPick: (id: number, recipe: Recipe) => void;
  onTarget: (id: number, hex: string) => void;
  onUnmerge: (id: number) => void;
  onTransparency?: (id: number, t: Transparency | undefined) => void;
  onCustomMix?: (id: number, recipe: Recipe) => void;
  onResetTarget?: (id: number) => void;
  onEditing?: (open: boolean) => void;
}) {
  const [own, setOwn] = useState<number | null>(null);
  const [editing, setEditing] = useState(false);
  const active = activeProp === undefined ? own : activeProp;
  const row = panel.rows.find((r) => r.id === active) ?? null;
  return (
    <>
      <PalettePanel
        {...panel}
        active={active}
        freezeOrder={editing}
        onActive={(id) => {
          setOwn(id);
          onActive?.(id);
        }}
      />
      {row && (
        <Inspector
          row={row}
          rows={panel.rows}
          params={params}
          mixFilaments={panel.mixFilaments}
          calStates={panel.calStates}
          hidden={panel.hidden?.includes(row.id)}
          onClose={() => {
            setOwn(null);
            onActive?.(null);
          }}
          onLock={panel.onLock}
          onToggleHidden={panel.onToggleHidden}
          onPick={onPick}
          onTarget={onTarget}
          onEditing={(o) => {
            setEditing(o);
            onEditing?.(o);
          }}
          onResetTarget={onResetTarget}
          onCustomMix={onCustomMix}
          onTransparency={onTransparency}
          onUnmerge={onUnmerge}
        />
      )}
    </>
  );
}
