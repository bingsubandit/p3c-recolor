/** Names as a plain-language list: "A", "A and B", "A, B and C". */
export const joinNames = (names: readonly string[]): string =>
  names.length < 3
    ? names.join(' and ')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
