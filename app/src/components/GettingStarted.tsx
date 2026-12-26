import type { ReactNode } from 'react';
import '../styles/guide.css';
import { Button, Dialog } from '../ui';
import type { IconName } from './Icon';

export interface GuideActions {
  hasModel: boolean;
  canExport: boolean;
  onOpen: () => void;
  onExamples: () => void;
  onSetup: () => void;
  /** show the print colours of the open model, or of the first example when none is open */
  onColours: () => void;
  onCalibrate: () => void;
  onExport: () => void;
}

interface Action {
  label: string;
  icon: IconName;
  run: () => void;
  disabled?: boolean;
}

interface Step {
  title: string;
  text: ReactNode;
  /** public/guide/<name>.webp, made by scripts/guide_shots.ts; the size is in CSS pixels */
  picture: { name: string; width: number; height: number; alt: string };
  actions: Action[];
  /** why an action is not available now */
  note?: string;
}

function steps(a: GuideActions): Step[] {
  return [
    {
      title: 'Open a model',
      text: 'Open a model that has colours: 3MF, GLB, glTF, OBJ, PLY or FBX. No model at hand? Try an example. To print several together, add them with File > Add model….',
      picture: {
        name: 'open',
        width: 470,
        height: 522,
        alt: 'The start page: a box to drop a model on, an Open model button and six example models.',
      },
      actions: [
        { label: 'Open model…', icon: 'folder-open', run: a.onOpen },
        { label: 'Examples…', icon: 'box', run: a.onExamples },
      ],
    },
    {
      title: 'Choose your filaments',
      text: 'The app starts with cyan, magenta, yellow, black and white. If your spools are different, change them in Setup.',
      picture: {
        name: 'filaments',
        width: 456,
        height: 416,
        alt: 'The Setup panel with five spools: cyan, magenta, yellow, black and white.',
      },
      actions: [{ label: 'Open Setup', icon: 'printer', run: a.onSetup }],
    },
    {
      title: 'Check the colours',
      text: 'Model shows the colours in your file, Print what to expect off the printer. More bars means a closer match. To change a colour, pick it in the list.',
      picture: {
        name: 'colours',
        width: 390,
        height: 720,
        alt: 'The lighthouse example in Print view, with a list of its colours. Each shows the model colour, the print colour, the mix and match bars.',
      },
      actions: [
        {
          label: a.hasModel ? 'Back to my model' : 'Try the lighthouse',
          icon: 'box',
          run: a.onColours,
        },
      ],
    },
    {
      title: 'Calibrate for better colours (optional)',
      text: 'Until you do, the colours are an estimate. Print the test card, photograph it and load the photo. The app then adjusts its colours to your filaments.',
      picture: {
        name: 'calibrate',
        width: 390,
        height: 796,
        alt: 'The Calibrate window on its Photo step: a photo of the printed test card, found and outlined.',
      },
      actions: [{ label: 'Calibrate…', icon: 'target', run: a.onCalibrate }],
    },
    {
      title: 'Export and print',
      text: 'Open the exported file in Bambu Studio and load the filaments in the numbered order. Keep 0.2 mm layers, at least 3 walls and the mixed colours as they are. Turning the model on the plate is fine; tipping it over changes colours.',
      picture: {
        name: 'export',
        width: 390,
        height: 844,
        alt: 'The Export window: which filament goes in which slot, what to keep, and a Download 3MF button.',
      },
      actions: [
        {
          label: 'Export 3MF…',
          icon: 'download',
          run: a.onExport,
          disabled: !a.canExport,
        },
      ],
      note: a.hasModel ? undefined : 'Open a model first.',
    },
  ];
}

/** Help > Getting started: the way from a model to a print, with a picture and a button per step. */
export function GettingStarted({
  onClose,
  ...actions
}: GuideActions & { onClose: () => void }) {
  return (
    <Dialog title="Getting started" className="guide" onClose={onClose}>
      <p>
        P3C Recolor helps you print a multicolour model with your own filaments.
        It mixes them to make colours you have no spool of, and saves a file for
        Bambu Studio.
      </p>
      <p>
        A mixed colour is two or more filaments printed in very thin layers on
        top of each other. Seen from a little way off, they look like one
        colour.
      </p>
      <ol className="guide-steps">
        {steps(actions).map((s, i) => (
          <li key={s.picture.name}>
            <h3>
              {i + 1}. {s.title}
            </h3>
            <p>{s.text}</p>
            <img
              src={`${import.meta.env.BASE_URL}guide/${s.picture.name}.webp`}
              alt={s.picture.alt}
              width={s.picture.width}
              height={s.picture.height}
              loading="lazy"
              decoding="async"
            />
            <div className="guide-actions">
              {s.actions.map((x) => (
                <Button
                  key={x.label}
                  icon={x.icon}
                  disabled={x.disabled}
                  onClick={() => {
                    onClose();
                    x.run();
                  }}
                >
                  {x.label}
                </Button>
              ))}
              {s.note && <span>{s.note}</span>}
            </div>
          </li>
        ))}
      </ol>
    </Dialog>
  );
}
