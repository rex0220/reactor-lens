// 定義の項目の表の書き方。表そのものは、炉型ごとに分ける（設計書 3.2・7.3）
import type { PlantOf, ReactorType } from '../kinds';
import type { Diagnostic } from './types';

/** 数の範囲。端の値を含む。JSON の単位のまま比べる（設計書 3.2） */
export interface Range {
  readonly min: number;
  readonly max: number;
}
// 範囲の端は、十進の数で書く。`36 × 1.2` のように計算すると、丸め誤差で、端の値そのものが外れる
export const between = (min: number, max: number): Range => ({ min, max });
/** 標準の値に固定する項目（P9）。後の版で標準の値を変えても、公開した定義の意味が変わらないように、定義には書く */
export const only = (value: number): Range => ({ min: value, max: value });

type NumberKeys<T> = { [K in keyof T]-?: T[K] extends number ? K : never }[keyof T];
export type Ranges<T> = Readonly<Record<NumberKeys<T>, Range>>;

/** 1 つの炉型の、定義の項目。並びの順に調べて知らせる */
export interface Shape<T extends ReactorType = ReactorType> {
  /** 組の名前、数の項目の範囲、入り切りの項目 */
  readonly groups: readonly (readonly [key: string, ranges: Readonly<Record<string, Range>>, switches?: readonly string[]])[];
  /** キセノンとホウ素の組と、ホウ素の目標の範囲（DEF-09）。計算できない定義では `null` */
  readonly slow: { readonly xenon: Readonly<Record<string, Range>>; readonly boron: Readonly<Record<string, Range>>; readonly goal: Range } | null;
  /** 2 通りの書き方がある数の項目。場所と、代わりに書ける項目。どちらか片方だけを書く（DEF-17） */
  readonly instead?: Readonly<Record<string, { readonly key: string; readonly range: Range }>>;
  /** 使えない項目のうち、わけを書けるもの。場所と知らせ */
  readonly refused?: Readonly<Record<string, Omit<Diagnostic, 'where'>>>;
  /** 操作の、数の項目の範囲（%）、`null` も書ける数の項目、入り切りの項目 */
  readonly controls: Readonly<Record<string, Range>>;
  readonly nullable?: readonly string[];
  readonly switches: readonly string[];
  /** 検査を通った定義から、原子炉を作る */
  readonly compile: (definition: unknown) => PlantOf<T>;
  /** 1 つずつの項目が、全部通った後に調べること */
  readonly review?: (plant: PlantOf<T>) => Diagnostic | null;
}
