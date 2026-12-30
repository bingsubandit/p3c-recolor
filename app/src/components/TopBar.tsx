import type { ReactNode } from 'react';
import { usePhoneLayout } from '../hooks/usePhoneLayout';
import { Button, IconButton } from '../ui/Button';
import { Menu, MenuBar, type MenuDef, type MenuEntry } from '../ui/Menu';
import { Icon } from './Icon';

/** The menus as one list under their names, for the phone's single menu button. */
const joined = (menus: MenuDef[]): MenuEntry[] =>
  menus.flatMap((m, i) => [
    ...(i ? [{ kind: 'sep' as const, id: `${m.id}-sep` }] : []),
    { kind: 'heading' as const, id: `${m.id}-head`, label: m.label },
    ...m.items,
  ]);

export interface History {
  canUndo: boolean;
  canRedo: boolean;
  undoLabel: string | null;
  redoLabel: string | null;
  onUndo: () => void;
  onRedo: () => void;
}

export function HistoryButtons({ history }: { history: History }) {
  return (
    <>
      <IconButton
        icon="undo-2"
        label="Undo"
        tip="Undo (Ctrl+Z)"
        data-step={history.undoLabel ?? undefined}
        disabled={!history.canUndo}
        onClick={history.onUndo}
      />
      <IconButton
        icon="redo-2"
        label="Redo"
        tip="Redo (Shift+Ctrl+Z)"
        data-step={history.redoLabel ?? undefined}
        disabled={!history.canRedo}
        onClick={history.onRedo}
      />
    </>
  );
}

/**
 * The one bar: the menus, the model's name, undo and redo, the setup chip and Export. On a phone the menus are one
 * button and, with a model open, undo and redo move onto the stage.
 */
export function TopBar({
  modelName,
  modelMore,
  menus,
  warnings,
  chip,
  history,
  exportButton,
}: {
  /** name of the open model; null on the landing page */
  modelName: string | null;
  /** how many more models are in the print */
  modelMore?: number;
  menus: MenuDef[];
  /** the warning chip, beside the setup chip */
  warnings?: ReactNode;
  chip: ReactNode;
  /** undo and redo; null while there is nothing to step through */
  history: History | null;
  /** null without a model */
  exportButton: { disabled: boolean; tip: string; onExport: () => void } | null;
}) {
  const phone = usePhoneLayout() !== null;
  return (
    <header className={`topbar${modelName === null ? '' : ' has-model'}`}>
      <h1 className="brand">
        <i aria-hidden="true" />
        <span>P3C Recolor</span>
      </h1>
      {phone ? (
        <Menu label="Menu" items={joined(menus)} className="allmenus">
          <Icon name="menu" size={20} />
        </Menu>
      ) : (
        <MenuBar menus={menus} />
      )}
      {modelName !== null && (
        <span className="modeltitle" data-testid="model-name" title={modelName}>
          <Icon name="box" />
          <span>{modelName}</span>
          {/* outside the truncating name: it is never cut off */}
          {modelMore ? <b> + {modelMore}</b> : null}
        </span>
      )}
      <div className="dock">
        {history && !(phone && modelName !== null) && (
          <div className="steps">
            <HistoryButtons history={history} />
          </div>
        )}
      </div>
      <span className="grow" />
      {warnings}
      {chip}
      {exportButton && (
        <Button
          variant="main"
          icon="download"
          className="export"
          aria-label="Export 3MF"
          tip={exportButton.tip}
          tipPos="end"
          disabled={exportButton.disabled}
          onClick={exportButton.onExport}
        >
          <span className="exportword">Export</span>
        </Button>
      )}
    </header>
  );
}
