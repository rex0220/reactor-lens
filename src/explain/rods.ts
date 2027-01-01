import { type GlanceOf, type Plant, type PlantOf, type ReactorType, readRodControl, type RodControlReadings, type StateOf } from '../engine';
import type { RodCause, RodMoment, Side } from './topics';

// 制御棒の自動の調整の、区間の要約（docs/architecture.md 9.9）。すべての刻みを見て、入れた分と抜いた分を、わけごとに足す。話題は rod-topics.ts で選ぶ。

/** ある向きに、あるわけで動かした分。`amount` は、位置（挿入率）の量。`best` は、わけの値がいちばん大きかった刻みで、同じなら先のほう。`size` は、その値（K） */
interface Push {
  readonly amount: number;
  readonly best: (RodMoment & { readonly size: number }) | null;
}
export interface RodDigest {
  readonly pushes: Readonly<Record<Side, Readonly<Record<RodCause, Push>>>>;
  /** 向きを変えた回数。止まりをはさんでも数える */
  readonly turns: number;
  /** 動かした、初めの向きと、終わりの向き。動かしていなければ null */
  readonly ways: readonly [first: Side, last: Side] | null;
  /** 棒の位置の幅。手で動かした分も入る */
  readonly range: readonly [low: number, high: number];
  /** 負荷に足りなかった大きさ（定格を 1 とする）の、最大。いつも足りていれば null */
  readonly lack: { readonly size: number; readonly tick: number } | null;
  /** いちばん後ろの刻みで、自動の調整が動かしたか */
  readonly isMoving: boolean;
  /** 最後に止まったわけ。端（`in`・`out`）か、合計が止まる境を下回った。止まる前に切ったか、まだ動かしていれば null */
  readonly stopped: Side | 'below' | null;
  /** 動かしたか、動かそうとしたか。偽なら、`stopped` は、前の区間のものを使う */
  readonly isActive: boolean;
}

export const sideOf = (way: number): Side => (way > 0 ? 'in' : 'out');
const NOTHING: Push = Object.freeze({ amount: 0, best: null });
/** 効いた分の大きいほう。同じなら、先のほう */
const stronger = (a: Push['best'], b: Push['best']): Push['best'] => (a === null || (b !== null && b.size > a.size) ? b : a);

/** すべての刻みを受け取って、要約を作る。自動の調整を計算しない原子炉では null */
export function watchRods<T extends ReactorType>({ rodControl }: Pick<PlantOf<T>, 'rodControl'>): { tick(now: GlanceOf<T>): void; end(): RodDigest | null } | null {
  if (rodControl === null) return null;
  // 何万回も呼ばれるので、値は手元に置く
  const pushes = { in: { warmth: NOTHING, mismatch: NOTHING }, out: { warmth: NOTHING, mismatch: NOTHING } };
  let past: { readonly rod: number; readonly tick: number; readonly control: RodControlReadings } | null = null;
  let [low, high, turns, isMoving, isActive] = [Infinity, -Infinity, 0, false, false];
  let ways: RodDigest['ways'] = null;
  let lack: RodDigest['lack'] = null;
  let stopped: RodDigest['stopped'] = null;
  /** 1 刻みぶん。向きと速さは、刻みの初めの値で決まる（AD-59） */
  const see = (from: NonNullable<typeof past>, rod: number, control: RodControlReadings): void => {
    const { isAuto, way, stuck, error, lead, mismatch, usual } = from.control;
    isMoving = isAuto && rod !== from.rod;
    if (!isAuto || (way === 0 && stuck === null)) return;
    isActive = true;
    if (isMoving) {
      const side = sideOf(way);
      const cause: RodCause = error * way >= lead * way ? 'warmth' : 'mismatch';
      const { amount, best } = pushes[side][cause];
      const size = Math.abs(cause === 'warmth' ? error : lead);
      pushes[side][cause] = { amount: amount + Math.abs(rod - from.rod), best: best !== null && best.size >= size ? best : { tick: from.tick, error, mismatch, usual, size } };
      if (ways !== null && ways[1] !== side) turns += 1;
      ways = [ways === null ? side : ways[0], side];
    }
    stopped = rod === 0 ? 'out' : rod === 1 ? 'in' : control.isAuto && control.way === 0 ? 'below' : null;
  };
  return {
    tick(now) {
      const { tick, rod } = now;
      const control = 'rodControl' in now ? now.rodControl : null;
      if (control === null) return;
      if (past !== null) see(past, rod, control);
      past = { rod, tick, control };
      low = Math.min(low, rod);
      high = Math.max(high, rod);
      if (control.lack > (lack === null ? 0 : lack.size)) lack = { size: control.lack, tick };
    },
    end: () => (past === null ? null : { pushes: { in: { ...pushes.in }, out: { ...pushes.out } }, turns, ways, range: [low, high], lack, isMoving, stopped, isActive }),
  };
}
/** 続いた 2 つを、1 つにする。後ろの初めの刻みは、前の終わりの刻みと同じ */
export function joinRods(a: RodDigest, b: RodDigest): RodDigest {
  const both = (side: Side, cause: RodCause): Push => {
    const [one, other] = [a.pushes[side][cause], b.pushes[side][cause]];
    return { amount: one.amount + other.amount, best: stronger(one.best, other.best) };
  };
  const pushesOf = (side: Side): RodDigest['pushes'][Side] => ({ warmth: both(side, 'warmth'), mismatch: both(side, 'mismatch') });
  return {
    pushes: { in: pushesOf('in'), out: pushesOf('out') },
    turns: a.turns + b.turns + (a.ways !== null && b.ways !== null && a.ways[1] !== b.ways[0] ? 1 : 0),
    ways: a.ways === null || b.ways === null ? (a.ways ?? b.ways) : [a.ways[0], b.ways[1]],
    range: [Math.min(a.range[0], b.range[0]), Math.max(a.range[1], b.range[1])],
    lack: a.lack === null || (b.lack !== null && b.lack.size > a.lack.size) ? b.lack : a.lack,
    isMoving: b.isMoving,
    stopped: b.isActive ? b.stopped : a.stopped,
    isActive: a.isActive || b.isActive,
  };
}

/** 自動の調整が、棒を動かしていないか。端で止まっている間も、動かしていない。計算しない原子炉では、いつも真 */
export const isRodStill = (plant: Plant, state: StateOf<ReactorType>): boolean => plant.type !== 'pwr' || state.type !== 'pwr' || (readRodControl(plant, state)?.way ?? 0) === 0;
