// 解説の辞書の、どの文を使ったかを調べる道具（UI-05・GEN-04）

/** 使った文の場所を `seen` に覚える、辞書の写し */
export const watched = <T>(value: T, seen: Set<string>, where = 'story'): T => watching(value, seen, where) as T;
function watching(value: unknown, seen: Set<string>, where: string): unknown {
  if (typeof value === 'function') return (...values: unknown[]): unknown => (seen.add(where), (value as (...all: unknown[]) => unknown)(...values));
  if (typeof value !== 'object' || value === null) return value;
  return Object.defineProperties({}, Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, { enumerable: true, get: () => (typeof inner === 'string' && seen.add(`${where}.${key}`), watching(inner, seen, `${where}.${key}`)) }])));
}
/** 辞書の、すべての文の場所 */
export const placesOf = (value: unknown, where = 'story'): string[] => (typeof value === 'object' && value !== null ? Object.entries(value).flatMap(([key, inner]) => placesOf(inner, `${where}.${key}`)) : [where]);
