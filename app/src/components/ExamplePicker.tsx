import { EXAMPLES, type ExampleModel } from '../lib/examples';
import { Dialog, PickTile } from '../ui';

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

/** The same tiles over an open model (File > Examples). */
export function ExamplesDialog({
  onPick,
  onClose,
}: {
  onPick: (example: ExampleModel) => void;
  onClose: () => void;
}) {
  return (
    <Dialog title="Examples" onClose={onClose}>
      <ExampleTiles
        onPick={(e) => {
          onClose();
          onPick(e);
        }}
      />
    </Dialog>
  );
}
