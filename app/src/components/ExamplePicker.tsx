import { useState } from 'react';
import { EXAMPLES, type ExampleModel } from '../lib/examples';
import { Dialog, PickTile, Toggle } from '../ui';

/** The example models as picture tiles. */
export function ExampleTiles({
  onPick,
}: {
  onPick: (example: ExampleModel) => void;
}) {
  return (
    <div className="ui-picks" role="group" aria-label="Examples">
      {EXAMPLES.map((e) => (
        <PickTile
          key={e.id}
          picture={
            <img
              src={`${import.meta.env.BASE_URL}examples/thumbs/${e.id}.png`}
              alt=""
              width={120}
              height={90}
            />
          }
          onClick={() => onPick(e)}
        >
          {e.name}
        </PickTile>
      ))}
    </div>
  );
}

/** The same tiles over an open model (File > Examples): the model is opened, or added to the plate. */
export function ExamplesDialog({
  onPick,
  onAdd,
  onClose,
}: {
  onPick: (example: ExampleModel) => void;
  onAdd?: (example: ExampleModel) => void;
  onClose: () => void;
}) {
  const [add, setAdd] = useState(false);
  return (
    <Dialog title="Examples" onClose={onClose}>
      {onAdd && (
        <Toggle
          name="What an example does"
          value={add ? 'add' : 'open'}
          onChange={(v) => setAdd(v === 'add')}
          options={[
            { value: 'open', label: 'Open' },
            { value: 'add', label: 'Add to plate' },
          ]}
        />
      )}
      <ExampleTiles
        onPick={(e) => {
          onClose();
          (add && onAdd ? onAdd : onPick)(e);
        }}
      />
    </Dialog>
  );
}
