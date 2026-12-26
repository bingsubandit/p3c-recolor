/** Every buffer behind the typed arrays of a message, once each: what a reply transfers instead of copying. */
export function buffersOf(value: unknown): ArrayBuffer[] {
  const out = new Set<ArrayBuffer>();
  const walk = (v: unknown) => {
    if (!v || typeof v !== 'object') return;
    if (ArrayBuffer.isView(v)) out.add(v.buffer as ArrayBuffer);
    else if (Array.isArray(v)) {
      // lists of numbers or strings hold no buffer
      if (typeof v[0] === 'object') v.forEach(walk);
    } else Object.values(v).forEach(walk);
  };
  walk(value);
  return [...out];
}
