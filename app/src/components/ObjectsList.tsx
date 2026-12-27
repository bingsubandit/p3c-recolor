import { useEffect, useRef } from 'react';
import { Button, IconButton, ListRow } from '../ui';

export interface ObjectEntry {
  id: number;
  name: string;
  picture?: string;
  /** it can be split into the objects of its file */
  splittable?: boolean;
}

/**
 * The objects of the plate: a row each, picture and name. The selected one, or the only one, has Split if it can be
 * split; the selected one of several has a bin.
 */
export function ObjectsList({
  objects,
  selected,
  onSelect,
  onRemove,
  onSplit,
  focus,
  onFocused,
}: {
  objects: readonly ObjectEntry[];
  selected: number | null;
  onSelect: (id: number) => void;
  onRemove: (id: number) => void;
  onSplit: (id: number) => void;
  /** the row that takes the keyboard focus, once */
  focus?: number | null;
  onFocused?: () => void;
}) {
  const list = useRef<HTMLUListElement>(null);
  // an added or clicked object is brought into view
  useEffect(() => {
    list.current
      ?.querySelector('li.on')
      ?.scrollIntoView?.({ block: 'nearest' });
  }, [selected]);
  useEffect(() => {
    if (focus == null) return;
    list.current
      ?.querySelector<HTMLElement>(`li[data-id="${focus}"] .ui-rowopen`)
      ?.focus();
    onFocused?.();
  }, [focus, objects]);
  return (
    <ul ref={list} className="objects" aria-label="Objects">
      {objects.map((o) => (
        <li key={o.id} data-id={o.id} className={o.id === selected ? 'on' : ''}>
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
            {o.splittable && (o.id === selected || objects.length === 1) && (
              <Button
                size="sm"
                onClick={(e) => {
                  e.stopPropagation();
                  onSplit(o.id);
                }}
              >
                Split
              </Button>
            )}
            {o.id === selected && objects.length > 1 && (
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
