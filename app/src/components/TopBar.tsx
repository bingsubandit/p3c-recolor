import type { ReactNode } from 'react';
import { Icon } from './Icon';
import { Menu, type MenuEntry } from '../ui/Menu';

/**
 * The one bar: the model and its menu, undo and redo, the setup chip, More and Export. On a phone, open, undo,
 * redo and Export move to a dock at the bottom.
 */
export function TopBar({
  modelName,
  modelMenu,
  moreMenu,
  chip,
  history,
  onOpen,
  exportButton,
}: {
  /** name of the open model; null on the landing page */
  modelName: string | null;
  modelMenu: MenuEntry[];
  moreMenu: MenuEntry[];
  chip: ReactNode;
  /** undo and redo; null while there is nothing to step through */
  history: {
    canUndo: boolean;
    canRedo: boolean;
    undoLabel: string | null;
    redoLabel: string | null;
    onUndo: () => void;
    onRedo: () => void;
  } | null;
  onOpen: () => void;
  /** null without a model */
  exportButton: { disabled: boolean; tip: string; onExport: () => void } | null;
}) {
  return (
    <header className={`topbar${modelName === null ? '' : ' has-model'}`}>
      <h1 className="brand">
        <i aria-hidden="true" />
        <span>P3C Recolor</span>
      </h1>
      {modelName !== null && (
        <Menu
          label={`Model: ${modelName}`}
          items={modelMenu}
          className="modelmenu"
        >
          <Icon name="box" size={20} />
          <span className="modelname">{modelName}</span>
          <Icon name="chevron-down" />
        </Menu>
      )}
      <div className="dock">
        {(modelName !== null || history) && (
          <button
            type="button"
            className="ui-btn ui-ibtn ghost phone-only"
            aria-label="Open model"
            onClick={onOpen}
          >
            <Icon name="folder-open" size={20} />
          </button>
        )}
        {history && (
          <div className="steps">
            <button
              type="button"
              className="ui-btn ui-ibtn ghost"
              aria-label="Undo"
              data-tip={`Undo${history.undoLabel ? ` ${history.undoLabel}` : ''} (Ctrl+Z)`}
              disabled={!history.canUndo}
              onClick={history.onUndo}
            >
              <Icon name="undo-2" size={20} />
            </button>
            <button
              type="button"
              className="ui-btn ui-ibtn ghost"
              aria-label="Redo"
              data-tip={`Redo${history.redoLabel ? ` ${history.redoLabel}` : ''} (Shift+Ctrl+Z)`}
              disabled={!history.canRedo}
              onClick={history.onRedo}
            >
              <Icon name="redo-2" size={20} />
            </button>
          </div>
        )}
      </div>
      <span className="grow" />
      {chip}
      <Menu label="More" items={moreMenu} className="more" tip="More">
        <Icon name="ellipsis" size={20} />
      </Menu>
      {exportButton && (
        <button
          type="button"
          className="ui-btn primary export"
          aria-label="Export 3MF"
          data-tip={exportButton.tip}
          data-tip-pos="end"
          disabled={exportButton.disabled}
          onClick={exportButton.onExport}
        >
          <Icon name="download" size={20} />
          Export
        </button>
      )}
    </header>
  );
}
