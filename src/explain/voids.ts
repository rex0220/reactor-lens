import { balancedVoid, type GlanceOf, type Plant, type PlantOf, type ReactorType } from '../engine';

// 沸騰水型の泡の割合の動きを、わけごとに分ける（docs/architecture.md 7.9、AD-46）。
// 泡は、釣り合いの値（αeq）を遅れて追いかけるので、αeq が動いた分のうち、まだ泡に出ていない分を、わけごとに覚えておく。

/** αeq を決める 3 つ。燃料から水に伝わる熱、再循環の流量、圧力 */
type Driver = 'heat' | 'flow' | 'pressure';
/** 泡の割合を動かしたわけ。`late` は、前からの変化が、遅れて出た分 */
export type VoidCause = Driver | 'late';

interface Share {
  /** αeq を動かした分の合計 */
  readonly moved: number;
  /** そのうち、まだ泡に出ていない分 */
  readonly waiting: number;
}
/** 続いた刻みの、わけごとの分。泡の割合（比）で数える */
export interface VoidShares extends Readonly<Record<Driver, Share>> {
  /** 初めの、泡の割合と αeq の差 */
  readonly behind: number;
  /** この間に、遅れが減る割合。e^(−時間/泡の遅れ) */
  readonly fade: number;
}

export interface VoidWatch<T extends ReactorType> {
  /** 区間の初めと、すべての刻みで呼ぶ */
  tick(now: GlanceOf<T>): void;
  /** まだ何も受け取っていなければ null */
  end(): VoidShares | null;
}
/** 加圧水型では、見ない */
export function watchVoids<T extends ReactorType>(plant: PlantOf<T>): VoidWatch<T> | null;
export function watchVoids(plant: Plant): VoidWatch<'bwr'> | null {
  return plant.type === 'bwr' ? createWatch(plant) : null;
}
function createWatch({ bubbles, tickSeconds }: PlantOf<'bwr'>): VoidWatch<'bwr'> {
  const keep = Math.exp(-tickSeconds / bubbles.delay);
  const half = Math.exp(-tickSeconds / bubbles.delay / 2);
  let past: GlanceOf<'bwr'> | null = null;
  let level = 0;
  let behind = 0;
  let fade = 1;
  const moved = { heat: 0, flow: 0, pressure: 0 };
  const waiting = { heat: 0, flow: 0, pressure: 0 };
  /** `push` は、すぐに泡に出た分。圧力が上がって、つぶれた分。泡の割合は、刻みの前と後の平均 */
  const add = (driver: Driver, change: number, push: number): void => {
    moved[driver] += change;
    waiting[driver] = waiting[driver] * keep + (change - push) * half;
  };
  return {
    tick(now) {
      const { heat, flow, pressure } = now;
      if (past === null) {
        level = balancedVoid(bubbles, heat, flow, pressure);
        behind = now.void - level;
      } else {
        // 熱、流量、圧力の順に、1 つずつ新しい値に替える。同じ値なら、計算し直さない
        const heated = balancedVoid(bubbles, heat, past.flow, past.pressure);
        const flowed = flow === past.flow ? heated : balancedVoid(bubbles, heat, flow, past.pressure);
        const pressed = pressure === past.pressure ? flowed : balancedVoid(bubbles, heat, flow, pressure);
        add('heat', heated - level, 0);
        add('flow', flowed - heated, 0);
        add('pressure', pressed - flowed, -bubbles.collapse * ((past.void + now.void) / 2) * (pressure - past.pressure));
        level = pressed;
        fade *= keep;
      }
      past = now;
    },
    end: () => (past === null ? null : { heat: { moved: moved.heat, waiting: waiting.heat }, flow: { moved: moved.flow, waiting: waiting.flow }, pressure: { moved: moved.pressure, waiting: waiting.pressure }, behind, fade }),
  };
}

/** 続いた 2 つを 1 つにする。前の間に出ていなかった分は、後の間に出て、もとのわけに入る */
export function joinShares(a: VoidShares, b: VoidShares): VoidShares {
  const join = (x: Share, y: Share): Share => ({ moved: x.moved + y.moved, waiting: x.waiting * b.fade + y.waiting });
  return { heat: join(a.heat, b.heat), flow: join(a.flow, b.flow), pressure: join(a.pressure, b.pressure), behind: a.behind, fade: a.fade * b.fade };
}

/** わけごとの、泡の割合を動かした分。合計は、泡の割合の差に等しい */
export const causesOf = ({ heat, flow, pressure, behind, fade }: VoidShares): Readonly<Record<VoidCause, number>> => ({
  heat: heat.moved - heat.waiting,
  flow: flow.moved - flow.waiting,
  pressure: pressure.moved - pressure.waiting,
  late: behind * (fade - 1),
});
