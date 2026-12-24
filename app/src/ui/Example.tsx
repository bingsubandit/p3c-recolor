/** The picture of a matching choice: a colour out of reach and what stands in for it. */
export function Example({ kind }: { kind: 'hue' | 'near' }) {
  return (
    <span className={`ui-example ${kind}`} aria-hidden="true">
      <i />
      <i />
    </span>
  );
}
