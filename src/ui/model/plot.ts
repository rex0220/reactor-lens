import type { HistoryRecord, State } from '../../engine';
import type { Line, Point } from './line';

// 反応度の内訳と波形の、範囲・目盛り・線・印の名前（docs/architecture.md 5.8）。

/** 記録と線を読む相手。再生（player.ts）のうち、ここで使うところ */
export interface Reader {
  readonly oldest: number;
  recordAt(position: number): HistoryRecord;
  lineOf(record: HistoryRecord): Line;
  pointOf(state: State): Point;
}

/** 波形に出す時間（刻み）。始めから `span` に届くまでは 0 から、届いたら、いまの時刻が右の端に来る */
export const rangeOf = (now: number, span: number): readonly [from: number, to: number] => {
  const from = Math.max(now - span, 0);
  return [from, from + span];
};

/** 時刻が `tick` 以前の、いちばん新しい記録。無ければ、いちばん古い記録。`last` より後は見ない */
function recordBy({ oldest, recordAt }: Reader, tick: number, last: number): number {
  let [low, high] = [oldest, last];
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (recordAt(middle).state.tick <= tick) low = middle;
    else high = middle - 1;
  }
  return low;
}

/** 番号 `position` の記録より前の点。`span` の範囲と、その左の端をまたぐ点までを、時刻の順に返す */
export function pastOf(reader: Reader, position: number, span: number): readonly Point[] {
  const last = position - 1;
  if (last < reader.oldest) return [];
  const first = recordBy(reader, reader.recordAt(last).state.tick - span, last);
  const points = reader.lineOf(reader.recordAt(first)).points.slice(-1);
  for (let at = first + 1; at <= last; at += 1) for (const point of reader.lineOf(reader.recordAt(at)).points) points.push(point);
  return points;
}
/** 見せている区間の、`state` までの点。`state` は、区間の途中か、記録の状態 */
export function currentOf(reader: Reader, position: number, state: State): readonly Point[] {
  const record = position < reader.oldest ? null : reader.recordAt(position);
  if (record?.state === state) return reader.lineOf(record).points;
  return [...(record === null ? [] : reader.lineOf(record).points.filter(({ tick }) => tick < state.tick)), reader.pointOf(state)];
}

/** `tick` での値。2 つの点の間を直線で結ぶ */
function between(before: Point, after: Point, tick: number): Point {
  const share = (tick - before.tick) / (after.tick - before.tick);
  const all = Object.entries(before).map(([key, value]) => [key, key === 'tick' ? tick : value + share * ((after[key as keyof Point] as number) - value)]);
  return Object.fromEntries(all) as unknown as Point;
}
/** 左の端 `from` から後の点。端が 2 つの点の間なら、端での値を足す */
export function visibleOf(points: readonly Point[], from: number): readonly Point[] {
  const first = points.findIndex(({ tick }) => tick >= from);
  const [before, after] = [points[first - 1], points[first]];
  if (before === undefined || after === undefined || after.tick === from) return points.slice(Math.max(first, 0));
  return [between(before, after, from), ...points.slice(first)];
}

/** 波形に出ている範囲に掛かる区間での、反応度の図の棒の、大きさの最大 */
export function reachOf(reader: Reader, position: number, span: number): number {
  if (position < reader.oldest) return 0;
  const from = reader.recordAt(position).state.tick - span;
  let reach = 0;
  for (let at = position; at >= reader.oldest; at -= 1) {
    const record = reader.recordAt(at);
    if (at < position && record.state.tick <= from) break;
    reach = Math.max(reach, reader.lineOf(record).reach);
  }
  return reach;
}

/** 反応度の棒の、いちばん狭い目盛りの幅（pcm） */
const LEAST_WIDTH = 10;
/** 反応度の棒の、目盛りの幅（pcm）。`reach` が入る、10・20・50・100… のいちばん狭いもの */
export function widthFor(reach: number): number {
  for (let digit = LEAST_WIDTH; ; digit *= 10) for (const width of [digit, digit * 2, digit * 5]) if (!(width < reach)) return width;
}

/** 1・2・5 刻みの目盛り。`low` と `high` も目盛りの上にある */
export interface Ticks {
  readonly low: number;
  readonly high: number;
  readonly step: number;
  /** 小さい順 */
  readonly values: readonly number[];
}
/**
 * `least` から `most` までを含む目盛り。`count` は、区切りの数の上限。
 * 範囲が `span` より狭ければ、上と下へ同じだけ広げる。わずかな変化を、大きな山に見せないため。`isPositive` なら、0 より下へは広げない。
 */
export function ticksOf(least: number, most: number, count: number, span: number, isPositive = false): Ticks {
  const spread = least - Math.max(span - (most - least), 0) / 2;
  const bottom = isPositive && least >= 0 ? Math.max(spread, 0) : spread;
  const top = Math.max(most, bottom + span);
  const digit = 10 ** Math.floor(Math.log10((top - bottom) / count));
  // 端がちょうど目盛りの上にあるとき、割り算の丸めで 1 つ余らせない
  const first = (step: number): number => Math.floor(bottom / step + 1e-9);
  const last = (step: number): number => Math.ceil(top / step - 1e-9);
  const step = [1, 2, 5, 10, 20].map((times) => times * digit).find((each) => last(each) - first(each) <= count) ?? 50 * digit;
  const values = Array.from({ length: last(step) - first(step) + 1 }, (_, i) => Number(((first(step) + i) * step).toPrecision(12)));
  return { low: values[0] ?? bottom, high: values.at(-1) ?? top, step, values };
}
/** 10 倍ごとの目盛りが、いつも含む下の端（10 の何乗）と、いちばん狭い幅（10 倍の数）。起動の始めは 7.7×10⁻⁸%（P87） */
const LOWEST_DECADE = -8;
const LEAST_DECADES = 2;
/** 1 目盛りごとに 10 倍になる縦軸の目盛り。値は、10 の何乗か。`least` から `most` までを含む */
export function decadesOf(least: number, most: number): Ticks {
  // 端がちょうど目盛りの上にあるとき、対数の丸めで 1 つ余らせない
  const low = Math.min(Math.floor(least + 1e-9), LOWEST_DECADE);
  const high = Math.max(Math.ceil(most - 1e-9), low + LEAST_DECADES);
  return { low, high, step: 1, values: Array.from({ length: high - low + 1 }, (_, i) => low + i) };
}
/** 目盛りの数を書く桁 */
export const digitsFor = (step: number): number => Math.max(0, -Math.floor(Math.log10(step) + 1e-9));

/** 横軸の目盛りの間隔（秒） */
const TIME_STEPS = [5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 10_800, 21_600, 43_200, 86_400] as const;
/** 横軸の目盛り（秒）。間隔の倍数の時刻に置くので、送っても、目盛りと線のずれは変わらない。`least` は、隣と重ならない間隔 */
export function timesIn(from: number, to: number, least: number): readonly number[] {
  const step = TIME_STEPS.find((each) => each >= least) ?? to - from;
  const first = Math.ceil(from / step - 1e-9);
  return Array.from({ length: Math.floor(to / step + 1e-9) - first + 1 }, (_, i) => (first + i) * step);
}

/** 画面の上の場所（ピクセル） */
interface Spot {
  readonly x: number;
  readonly y: number;
}
/** 1 ピクセルの幅に重なる点は、最初・最小・最大・最後だけにする。1 日ぶんの線を、軽く描くため */
export function thinned<T extends Spot>(spots: readonly T[]): readonly T[] {
  const kept: T[] = [];
  const at = (i: number): T => spots[i] as T;
  for (let start = 0; start < spots.length; ) {
    const column = Math.floor(at(start).x);
    let [low, high, end] = [start, start, start];
    for (let i = start + 1; i < spots.length && Math.floor(at(i).x) === column; i += 1) {
      if (at(i).y < at(low).y) low = i;
      if (at(i).y > at(high).y) high = i;
      end = i;
    }
    for (const i of new Set([start, Math.min(low, high), Math.max(low, high), end])) kept.push(at(i));
    start = end + 1;
  }
  return kept;
}
/** 折れ線の `d` */
export const pathOf = (spots: readonly Spot[]): string => thinned(spots).map(({ x, y }, i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`).join('');

/** 縦の線に付ける名前。`left`〜`right` に書く */
export interface Label<K> {
  readonly names: readonly K[];
  readonly left: number;
  readonly right: number;
}
/** 縦の線の名前を、`left`〜`right` の中に、重ならないように置く。重なるものは 1 つにまとめる。`marks` は左から順に渡す */
export function labelsFor<K>(marks: readonly { readonly x: number; readonly name: K }[], widthOf: (names: readonly K[]) => number, left: number, right: number, gap: number): readonly Label<K>[] {
  const place = (x: number, names: readonly K[]): Label<K> & { readonly x: number } => {
    const start = Math.max(Math.min(x, right - widthOf(names)), left);
    return { x, names, left: start, right: start + widthOf(names) };
  };
  const labels: ReturnType<typeof place>[] = [];
  for (const { x, name } of marks) {
    let next = place(x, [name]);
    for (let last = labels.at(-1); last !== undefined && last.right + gap > next.left; last = labels.at(-1)) {
      labels.pop();
      next = place(last.x, [...new Set([...last.names, ...next.names])]);
    }
    labels.push(next);
  }
  return labels;
}
