/** The menus of the top bar, one function per menu: data for `TopBar`, no state of their own. */
import type { MenuDef, MenuEntry } from '../ui/Menu';
import type { useMySetup } from './MySetup';
import { saveSwatch, swatchHint, type useSwatchPlan } from './SwatchPrint';
import * as Corr from '../lib/corrections';
import { isIdentityRot, type Rot } from '../lib/orientation';
import { LIGHT_PRESETS } from '../lib/viewerLighting';
import type { ViewMode } from './Viewer';

const sep = (id: string): MenuEntry => ({ kind: 'sep', id });

export function fileMenu(p: {
  hasModel: boolean;
  canExport: boolean;
  corrCount: number;
  mySetup: ReturnType<typeof useMySetup>;
  onOpen: () => void;
  onAdd: () => void;
  onExamples: () => void;
  onClose: () => void;
  onExport: () => void;
  onExportCorrections: () => void;
  onImportCorrections: () => void;
}): MenuDef {
  return {
    id: 'file',
    label: 'File',
    items: [
      {
        id: 'open',
        label: 'Open model…',
        icon: 'folder-open',
        shortcut: 'Ctrl+O',
        onSelect: p.onOpen,
      },
      {
        id: 'add',
        label: 'Add model…',
        icon: 'plus',
        disabled: !p.hasModel,
        onSelect: p.onAdd,
      },
      {
        id: 'example',
        label: 'Examples…',
        icon: 'box',
        onSelect: p.onExamples,
      },
      {
        id: 'close',
        label: 'Close model',
        icon: 'x',
        disabled: !p.hasModel,
        onSelect: p.onClose,
      },
      {
        id: 'export',
        label: 'Export 3MF…',
        icon: 'download',
        shortcut: 'Ctrl+E',
        disabled: !p.canExport,
        onSelect: p.onExport,
      },
      sep('f1'),
      {
        id: 'setup-save',
        label: 'Save setup…',
        icon: 'file-down',
        onSelect: () => void p.mySetup.save(),
      },
      {
        id: 'setup-load',
        label: 'Load setup…',
        icon: 'upload',
        onSelect: p.mySetup.choose,
      },
      sep('f2'),
      {
        id: 'corr-export',
        label: 'Export print corrections…',
        icon: 'file-text',
        disabled: !p.corrCount,
        onSelect: p.onExportCorrections,
      },
      {
        id: 'corr-import',
        label: 'Import print corrections…',
        icon: 'arrow-down-to-line',
        onSelect: p.onImportCorrections,
      },
    ],
  };
}

export function editMenu(p: {
  hasModel: boolean;
  canUndo: boolean;
  canRedo: boolean;
  corrCount: number;
  rot: Rot;
  undo: () => void;
  redo: () => void;
  onRemix: () => void;
  onResetOrientation: () => void;
  setInfo: (text: string) => void;
}): MenuDef {
  return {
    id: 'edit',
    label: 'Edit',
    items: [
      {
        id: 'undo',
        label: 'Undo',
        icon: 'undo-2',
        shortcut: 'Ctrl+Z',
        disabled: !p.canUndo,
        onSelect: p.undo,
      },
      {
        id: 'redo',
        label: 'Redo',
        icon: 'redo-2',
        shortcut: 'Shift+Ctrl+Z',
        disabled: !p.canRedo,
        onSelect: p.redo,
      },
      sep('e1'),
      {
        id: 'reopt',
        label: 'Re-mix all colours',
        icon: 'sparkles',
        disabled: !p.hasModel,
        onSelect: p.onRemix,
      },
      {
        id: 'orient-reset',
        label: 'Reset orientation',
        icon: 'rotate-3d',
        disabled: !p.hasModel || isIdentityRot(p.rot),
        onSelect: p.onResetOrientation,
      },
      {
        id: 'corr-reset',
        label: p.corrCount
          ? `Reset ${p.corrCount} print correction${p.corrCount === 1 ? '' : 's'}`
          : 'Reset print corrections',
        icon: 'rotate-ccw',
        disabled: !p.corrCount,
        onSelect: () => {
          Corr.clearAll();
          p.setInfo('Print corrections reset');
        },
      },
    ],
  };
}

export function viewMenu(p: {
  hasModel: boolean;
  mode: ViewMode;
  setMode: (mode: ViewMode) => void;
  transparency: boolean;
  setTransparency: (on: boolean) => void;
  lightId: string;
  pickLight: (id: (typeof LIGHT_PRESETS)[number]['id']) => void;
  onFit: () => void;
}): MenuDef {
  return {
    id: 'view',
    label: 'View',
    items: [
      {
        id: 'painted',
        label: 'Model colours',
        checked: p.mode === 'painted',
        radio: true,
        disabled: !p.hasModel,
        onSelect: () => p.setMode('painted'),
      },
      {
        id: 'predicted',
        label: 'Predicted print',
        checked: p.mode === 'predicted',
        radio: true,
        disabled: !p.hasModel,
        onSelect: () => p.setMode('predicted'),
      },
      {
        id: 'see',
        label: 'Show transparency',
        checked: p.transparency,
        disabled: !p.hasModel,
        onSelect: () => p.setTransparency(!p.transparency),
      },
      sep('v1'),
      { kind: 'heading', id: 'v-light', label: 'Lighting' },
      ...LIGHT_PRESETS.map((preset) => ({
        id: `light-${preset.id}`,
        label: preset.label,
        checked: p.lightId === preset.id,
        radio: true,
        disabled: !p.hasModel,
        onSelect: () => p.pickLight(preset.id),
      })),
      sep('v2'),
      {
        id: 'fit',
        label: 'Fit view',
        icon: 'maximize',
        disabled: !p.hasModel,
        onSelect: p.onFit,
      },
    ],
  };
}

export function calibrateMenu(p: {
  swatch: ReturnType<typeof useSwatchPlan>;
  printedSwatch: boolean;
  stale: boolean;
  name: string;
  setInfo: (text: string | null, o?: { sticky?: boolean }) => void;
  onSetup: () => void;
  onCalibrate: () => void;
  onSwatchPhoto: () => void;
}): MenuDef {
  return {
    id: 'calibrate',
    label: 'Calibrate',
    items: [
      {
        id: 'setup',
        label: 'Printer and filaments…',
        icon: 'printer',
        onSelect: p.onSetup,
      },
      {
        id: 'cal',
        label: 'Calibrate filaments…',
        icon: 'target',
        onSelect: p.onCalibrate,
      },
      sep('c1'),
      {
        id: 'swatch-print',
        label: 'Print a swatch',
        icon: 'file-down',
        hint: swatchHint(p.swatch),
        disabled: !p.swatch || p.stale,
        onSelect: () => {
          if (p.swatch)
            void saveSwatch(p.swatch, p.name).then((t) =>
              p.setInfo(t, { sticky: true }),
            );
        },
      },
      {
        id: 'swatch-photo',
        label: 'Photograph a printed swatch…',
        icon: 'camera',
        hint: 'Or compare by eye: "After printing" on a colour.',
        disabled: !p.printedSwatch && (!p.swatch || p.stale),
        onSelect: p.onSwatchPhoto,
      },
    ],
  };
}

export function helpMenu(p: {
  onGuide: () => void;
  onCredits: () => void;
}): MenuDef {
  return {
    id: 'help',
    label: 'Help',
    items: [
      {
        id: 'guide',
        label: 'Getting started',
        icon: 'circle-help',
        onSelect: p.onGuide,
      },
      {
        id: 'credits',
        label: 'Credits and version',
        icon: 'info',
        onSelect: p.onCredits,
      },
    ],
  };
}
