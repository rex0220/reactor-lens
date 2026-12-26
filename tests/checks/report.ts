// 何百〜何千通りも計算する試験の、結果のまとめ方。ふだんのテストと長いテスト（設計書 3.9）で、同じ試験を使う

/** 1 つの試験の結果。`failures` は、満たさなかったこと。`counts` は種類ごとの件数、`widths` は値の最小と最大 */
export interface Report {
  readonly checked: number;
  readonly failures: readonly string[];
  readonly counts: Readonly<Record<string, number>>;
  readonly widths: Readonly<Record<string, readonly [low: number, high: number]>>;
}

/** 結果を集める。`Report` として、そのまま返せる */
export class Tally implements Report {
  checked = 0;
  readonly failures: string[] = [];
  readonly counts: Record<string, number> = {};
  readonly widths: Record<string, [low: number, high: number]> = {};

  count(name: string, amount = 1): void {
    this.counts[name] = (this.counts[name] ?? 0) + amount;
  }
  width(name: string, ...values: number[]): void {
    const [low, high] = this.widths[name] ?? [Infinity, -Infinity];
    this.widths[name] = [Math.min(low, ...values), Math.max(high, ...values)];
  }
  /** 組に分けて動かした結果を、1 つにする */
  add(report: Report): this {
    this.checked += report.checked;
    this.failures.push(...report.failures);
    for (const [name, amount] of Object.entries(report.counts)) this.count(name, amount);
    for (const [name, values] of Object.entries(report.widths)) this.width(name, ...values);
    return this;
  }
}

/** 0 から `total` − 1 までのうち、`step` 個おきの番号。`from` は、始めの番号 */
export const every = (step: number, total: number, from = 0): number[] => Array.from({ length: Math.ceil((total - from) / step) }, (_, i) => from + i * step);
