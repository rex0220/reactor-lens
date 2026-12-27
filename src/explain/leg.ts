import type { Glance, Plant } from '../engine';
import { type Band, type Digest, written } from './digest';

// 熱出力がどう動き、それを反応度で説明できるか（docs/architecture.md 5.9、AD-28）。
// 理由は、値がそのとおりのときだけ書く。当てはまらなければ、値だけを書く。

export const PARTS = ['rods', 'doppler', 'moderator'] as const;
export type Part = (typeof PARTS)[number];

/** 反応度を、いちばん動かしたもの */
export interface Mover {
  readonly part: Part;
  /** 反応度の差（比）。反応度の合計と同じ向き */
  readonly change: number;
  /** わけになる値の前と後。制御棒なら挿入率、ドップラーなら燃料、減速材なら 1 次系の温度（K） */
  readonly from: number;
  readonly to: number;
}
/**
 * sign は、反応度がずっと正（負）なので上がった（下がった）。still は、反応度はまだ逆の符号だが、同じ向きに動いた。
 * through は、反応度が符号を越えて動いた。same は、熱出力が同じ。facts は、どれでもない。
 */
export type Reason = 'sign' | 'still' | 'through' | 'same' | 'facts';

/** 2 つの時刻の間の、熱出力（定格を 1 とする）と反応度の動き */
export interface Leg {
  readonly reason: Reason;
  /** 熱出力が、書いた桁で上がったら 1、下がったら −1 */
  readonly move: -1 | 0 | 1;
  readonly power: readonly [from: number, to: number];
  readonly reactivity: readonly [from: number, to: number];
  /** 反応度の合計が、書いた桁で動いていなければ null */
  readonly mover: Mover | null;
}

const pcm = (reactivity: number): number => written(reactivity * 1e5);
const signOf = (value: number): -1 | 0 | 1 => (value > 0 ? 1 : value < 0 ? -1 : 0);

function moverOf(from: Glance, to: Glance): Mover | null {
  const way = signOf(pcm(to.reactivity.total) - pcm(from.reactivity.total));
  if (way === 0) return null;
  const causes = { rods: [from.rod, to.rod], doppler: [from.fuel, to.fuel], moderator: [from.water, to.water] } as const;
  const [main] = PARTS.map((part) => ({ part, change: to.reactivity[part] - from.reactivity[part], from: causes[part][0], to: causes[part][1] }))
    .filter(({ change }) => signOf(pcm(change)) === way)
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
  return main ?? null;
}

/** `seen` は、その間の、すべての刻みの幅 */
function legOf({ rated }: Plant, from: Glance, to: Glance, seen: Band): Leg {
  const percent = (watts: number): number => written((watts / rated.power) * 100);
  const [before, after] = [percent(from.power), percent(to.power)];
  const move = signOf(after - before);
  // 途中に、もう 1 つの山か谷がある
  const isBent = percent(seen.high) > Math.max(before, after) || percent(seen.low) < Math.min(before, after);
  const reasonFor = (): Reason => {
    if (isBent) return 'facts';
    if (move === 0) return 'same';
    // 熱出力の動いた向きを、正にそろえる
    const [start, end] = [pcm(from.reactivity.total) * move, pcm(to.reactivity.total) * move];
    if (start >= 0 && end >= 0 && start + end > 0) {
      const farthest = move > 0 ? pcm(seen.lowReactivity) : -pcm(seen.highReactivity);
      return farthest < 0 ? 'facts' : 'sign';
    }
    if (end <= start) return 'facts';
    return end < 0 ? 'still' : 'through';
  };
  return {
    reason: reasonFor(),
    move,
    power: [from.power / rated.power, to.power / rated.power],
    reactivity: [from.reactivity.total, to.reactivity.total],
    mover: moverOf(from, to),
  };
}

/** 途中の山か谷 */
export interface Extreme {
  readonly kind: 'peak' | 'trough';
  readonly tick: number;
  readonly power: number;
}
/** 区間の動き。途中に山か谷があれば、そこまでと、そこからに分ける。両方あれば、前と後から遠いほうで分ける */
export type Course = { readonly extreme: null; readonly legs: readonly [Leg] } | { readonly extreme: Extreme; readonly legs: readonly [Leg, Leg] };

export function courseOf(plant: Plant, { first, last, all, top, bottom }: Digest): Course {
  const percent = ({ power }: Glance): number => written((power / plant.rated.power) * 100);
  const [before, after] = [percent(first), percent(last)];
  const over = percent(top.at) - Math.max(before, after);
  const under = Math.min(before, after) - percent(bottom.at);
  if (over <= 0 && under <= 0) return { extreme: null, legs: [legOf(plant, first, last, all)] };
  const [kind, turn] = over >= under ? (['peak', top] as const) : (['trough', bottom] as const);
  return {
    extreme: { kind, tick: turn.at.tick, power: turn.at.power / plant.rated.power },
    legs: [legOf(plant, first, turn.at, turn.before), legOf(plant, turn.at, last, turn.after)],
  };
}
