import type { Glance, GlanceOf, Plant, PlantOf, ReactorType } from '../engine';
import { type Band, type Digest, written, writtenPercent } from './digest';

// 熱出力がどう動き、それを反応度で説明できるか（docs/architecture.md 5.9、AD-28）。
// 理由は、値がそのとおりのときだけ書く。当てはまらなければ、値だけを書く。

/** 反応度の内訳（加圧水型）。キセノンとホウ素は、計算しない原子炉では 0 のままなので、選ばれない（6.9） */
export const PARTS = ['rods', 'doppler', 'moderator', 'xenon', 'boron'] as const;
export type Part = (typeof PARTS)[number];
/** 反応度の内訳（沸騰水型） */
export type BwrPart = 'rods' | 'doppler' | 'void';
/** 炉型ごとの、反応度の内訳 */
export type PartOf<T extends ReactorType> = { readonly pwr: Part; readonly bwr: BwrPart }[T];

/** 反応度を、いちばん動かしたもの */
export interface Mover<P extends Part | BwrPart = Part> {
  readonly part: P;
  /** 反応度の差（比）。反応度の合計と同じ向き */
  readonly change: number;
  /** わけになる値の前と後。制御棒なら挿入率、ドップラーなら燃料、減速材なら 1 次系の温度（K）、キセノンなら量、ホウ素なら濃度（ppm）、泡なら泡の割合 */
  readonly from: number;
  readonly to: number;
}
/**
 * sign は、反応度がずっと正（負）なので上がった（下がった）。still は、反応度はまだ逆の符号だが、同じ向きに動いた。
 * through は、反応度が符号を越えて動いた。same は、熱出力が同じ。facts は、どれでもない。
 */
export type Reason = 'sign' | 'still' | 'through' | 'same' | 'facts';

/** 2 つの時刻の間の、熱出力（定格を 1 とする）と反応度の動き */
export interface Leg<P extends Part | BwrPart = Part> {
  readonly reason: Reason;
  /** 熱出力が、書いた桁で上がったら 1、下がったら −1 */
  readonly move: -1 | 0 | 1;
  readonly power: readonly [from: number, to: number];
  readonly reactivity: readonly [from: number, to: number];
  /** 反応度の合計が、書いた桁で動いていなければ null */
  readonly mover: Mover<P> | null;
}

export const pcm = (reactivity: number): number => written(reactivity * 1e5);
export const signOf = (value: number): -1 | 0 | 1 => (value > 0 ? 1 : value < 0 ? -1 : 0);
/** 熱出力（W）を、定格に対する、書いた数字にする。起動の原子炉だけ、小さい値の書き方で比べる（8.9） */
export const percentOf = ({ rated, startup }: Pick<Plant, 'rated' | 'startup'>, watts: number): number => (startup === null ? written : writtenPercent)((watts / rated.power) * 100);

/** 反応度の内訳の動きを、並べる */
const MOVES: { readonly [T in ReactorType]: (from: GlanceOf<T>, to: GlanceOf<T>) => readonly Mover<PartOf<T>>[] } = {
  pwr(from, to) {
    const slowOf = (key: 'xenon' | 'boron'): readonly [number, number] => [from.slow?.[key] ?? 0, to.slow?.[key] ?? 0];
    const causes = { rods: [from.rod, to.rod], doppler: [from.fuel, to.fuel], moderator: [from.water, to.water], xenon: slowOf('xenon'), boron: slowOf('boron') } as const;
    return PARTS.map((part) => ({ part, change: to.reactivity[part] - from.reactivity[part], from: causes[part][0], to: causes[part][1] }));
  },
  bwr(from, to) {
    const causes = { rods: 'rod', doppler: 'fuel', void: 'void' } as const;
    return (['rods', 'doppler', 'void'] as const).map((part) => ({ part, change: to.reactivity[part] - from.reactivity[part], from: from[causes[part]], to: to[causes[part]] }));
  },
};
export function moverOf<T extends ReactorType>(type: T, from: GlanceOf<T>, to: GlanceOf<T>): Mover<PartOf<T>> | null {
  const way = signOf(pcm(to.reactivity.total) - pcm(from.reactivity.total));
  if (way === 0) return null;
  const [main] = [...MOVES[type](from, to)]
    .filter(({ change }) => signOf(pcm(change)) === way)
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
  return main ?? null;
}

/** 熱出力の動きのうち、核分裂の分が、崩壊熱の分より大きいか。止まった後は、崩壊熱が減るだけでも、熱出力が下がる */
function isFissionLed({ rated, kinetics }: Plant, from: Glance, to: Glance): boolean {
  const all = (to.power - from.power) / rated.power;
  const fission = kinetics.promptShare * (to.neutron - from.neutron);
  return fission * all > 0 && Math.abs(fission) >= Math.abs(all - fission);
}

/** `seen` は、その間の、すべての刻みの幅。`isStopped` は、スクラムの後か */
function legOf<T extends ReactorType>(plant: PlantOf<T>, from: GlanceOf<T>, to: GlanceOf<T>, seen: Band, isStopped: boolean): Leg<PartOf<T>> {
  const { rated } = plant;
  const percent = (watts: number): number => percentOf(plant, watts);
  const [before, after] = [percent(from.power), percent(to.power)];
  const move = signOf(after - before);
  // 途中に、もう 1 つの山か谷がある
  const isBent = percent(seen.high) > Math.max(before, after) || percent(seen.low) < Math.min(before, after);
  const reasonFor = (): Reason => {
    if (isBent) return 'facts';
    if (move === 0) return 'same';
    if (isStopped && !isFissionLed(plant, from, to)) return 'facts';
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
    mover: moverOf<T>(plant.type, from, to),
  };
}

/** 途中の山か谷 */
export interface Extreme {
  readonly kind: 'peak' | 'trough';
  readonly tick: number;
  readonly power: number;
}
/** 区間の動き。途中に山か谷があれば、そこまでと、そこからに分ける。両方あれば、前と後から遠いほうで分ける */
export type Course<T extends ReactorType> = { readonly extreme: null; readonly legs: readonly [Leg<PartOf<T>>] } | { readonly extreme: Extreme; readonly legs: readonly [Leg<PartOf<T>>, Leg<PartOf<T>>] };

export function courseOf<T extends ReactorType>(plant: PlantOf<T>, { first, last, all, top, bottom }: Digest<T>, isStopped = false): Course<T> {
  const percent = ({ power }: Glance): number => percentOf(plant, power);
  const [before, after] = [percent(first), percent(last)];
  const over = percent(top.at) - Math.max(before, after);
  const under = Math.min(before, after) - percent(bottom.at);
  if (over <= 0 && under <= 0) return { extreme: null, legs: [legOf<T>(plant, first, last, all, isStopped)] };
  const [kind, turn] = over >= under ? (['peak', top] as const) : (['trough', bottom] as const);
  return {
    extreme: { kind, tick: turn.at.tick, power: turn.at.power / plant.rated.power },
    legs: [legOf<T>(plant, first, turn.at, turn.before, isStopped), legOf<T>(plant, turn.at, last, turn.after, isStopped)],
  };
}
