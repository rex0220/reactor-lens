// 外から来た値の、読み方（SHR-02。設計書 5.3 の 3）
import type { Fields } from './reactor';

export const fieldsOf = (value: unknown): Fields => (typeof value === 'object' && value !== null ? (value as Fields) : {});
/** `min` 以上 `max` 以下の数か */
export const isWithin = (value: unknown, min: number, max: number): value is number => typeof value === 'number' && value >= min && value <= max;
export const isPositive = (value: unknown, max: number): value is number => isWithin(value, Number.MIN_VALUE, max);
export const isSwitch = (value: unknown): value is boolean => typeof value === 'boolean';
/** 温度（K）か。0 ℃ から 3,000 K まで */
export const isTemperature = (value: unknown): value is number => isWithin(value, 273.15, 3000);

/** `length` 個の、0 より大きく `max` 以下の数。`every()` は抜けた要素を飛ばすので、先に写して埋める */
export function readGroups(value: unknown, length: number, max: number): number[] | null {
  if (!Array.isArray(value) || value.length !== length) return null;
  const amounts: unknown[] = [...value];
  return amounts.every((amount): amount is number => isPositive(amount, max)) ? amounts : null;
}

/** `x` と `y` の差が、`room` までか */
export const near = (x: number, y: number, room: number): boolean => Math.abs(x - y) <= room;
/** 差が、大きいほうの `relative` 倍までか */
export const similar = (x: number, y: number, relative: number): boolean => near(x, y, relative * Math.max(Math.abs(x), Math.abs(y)));
export const similarAll = (x: readonly number[], y: readonly number[], relative: number): boolean => x.length === y.length && x.every((value, i) => similar(value, y[i] as number, relative));
