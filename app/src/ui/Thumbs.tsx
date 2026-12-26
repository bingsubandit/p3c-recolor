import { Icon } from '../components/Icon';

export interface Thumb {
  /** the name of the entry, shown under its picture */
  label: string;
  /** more about its state, as tooltip and for screen readers */
  note?: string;
  /** data URL; absent: an empty frame */
  src?: string | null;
  done?: boolean;
}

/** A row of pictures to pick between, ending in a tile that adds one. */
export function Thumbs({
  name,
  items,
  selected,
  onSelect,
  addLabel,
  onAdd,
}: {
  name: string;
  items: readonly Thumb[];
  selected: number;
  onSelect: (i: number) => void;
  addLabel: string;
  onAdd: () => void;
}) {
  return (
    <div className="ui-thumbs">
      <ul aria-label={name}>
        {items.map((t, i) => (
          <li key={i}>
            <button
              type="button"
              aria-current={i === selected ? 'true' : undefined}
              data-tip={t.note}
              onClick={() => onSelect(i)}
            >
              <span className="ui-thumb">
                {t.src ? <img src={t.src} alt="" /> : <Icon name="image" />}
                {t.done && <Icon name="circle-check" size={16} />}
              </span>
              <span>{t.label}</span>
              {t.note && <span className="sr-only">{t.note}</span>}
            </button>
          </li>
        ))}
      </ul>
      <button type="button" className="ui-thumb-add" onClick={onAdd}>
        <span className="ui-thumb">
          <Icon name="plus" />
        </span>
        <span>{addLabel}</span>
      </button>
    </div>
  );
}
