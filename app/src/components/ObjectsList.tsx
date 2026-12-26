import { useEffect, useRef } from 'react';
import { IconButton, ListRow } from '../ui';

export interface ObjectEntry {
  id: number;
  name: string;
  picture?: string;
}

/** The objects of the plate: a row each, picture and name; the selected one has a bin. */
export function ObjectsList({
  objects,
  selected,
  onSelect,
  onRemove,
}: {
  objects: readonly ObjectEntry[];
  selected: number | null;
  onSelect: (id: number) => void;
  onRemove: (id: number) => void;
}) {
  const list = useRef<HTMLUListElement>(null);
  // an added or clicked object is brought into view
  useEffect(() => {
    list.current
      ?.querySelector('li.on')
      ?.scrollIntoView?.({ block: 'nearest' });
  }, [selected]);
  return (
    <ul ref={list} className="objects" aria-label="Objects">
      {objects.map((o) => (
        <li key={o.id} className={o.id === selected ? 'on' : ''}>
          <ListRow
            className="objrow"
            label={o.name}
            current={o.id === selected}
            onPress={() => onSelect(o.id)}
          >
            <ObjectPicture src={o.picture} />
            <span className="objname" title={o.name}>
              {o.name}
            </span>
            {o.id === selected && (
              <IconButton
                size="sm"
                icon="trash"
                label="Remove"
                onClick={(e) => {
                  e.stopPropagation();
                  onRemove(o.id);
                }}
              />
            )}
          </ListRow>
        </li>
      ))}
    </ul>
  );
}

export const ObjectPicture = ({
  src,
  small,
  name,
}: {
  src?: string;
  small?: boolean;
  /** names the picture where no words stand beside it */
  name?: string;
}) => (
  <img
    className={`objpic${small ? ' small' : ''}`}
    // an empty picture until it is drawn: the box keeps its size
    src={src ?? 'data:image/gif;base64,R0lGODlhAQABAAAAACw='}
    alt={name ?? ''}
    title={name}
  />
);
