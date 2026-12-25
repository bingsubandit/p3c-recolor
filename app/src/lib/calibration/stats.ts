export function median(a: readonly number[]): number {
  if (!a.length) return NaN;
  // a typed array sorts numerically without a comparator: the photo guards take thousands of medians per read
  const s = Float64Array.from(a).sort();
  const n = s.length;
  return n % 2 ? s[n >> 1] : (s[n / 2 - 1] + s[n / 2]) / 2;
}
