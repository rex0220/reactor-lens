import { type GlanceOf, type PlantOf, type ReactorType, stageAt } from '../engine';

// 起動の区間の要約（docs/architecture.md 8.9）。すべての刻みを見て、中性子の山と谷、臨界を越えて増えていた間、棒の幅を覚える。
// 同じ値が 2 つあれば、先に起きたほうを採る。

/** ある時刻の、核分裂の出力（定格を 1 とする）。`tick` は刻み */
export interface Level {
  readonly tick: number;
  readonly neutron: number;
}
/** 臨界を越えていて、まだ熱が出ていない段（`rising`）が続いた間 */
export interface Climb {
  readonly from: Level;
  /** 続いていれば、いちばん新しい刻み。終わっていれば、次の段になった、初めの刻み */
  readonly to: Level;
  /** 次の段。まだ続いていれば null */
  readonly next: 'below' | 'hot' | null;
}
export interface StartupDigest {
  readonly high: Level;
  readonly low: Level;
  /** いちばん新しいもの。無ければ null。区間の初めから続いていたなら、`from` は区間の初め */
  readonly climb: Climb | null;
  /** 棒の位置（挿入率）の幅 */
  readonly rods: readonly [low: number, high: number];
}

/** すべての刻みを受け取って、要約を作る。起動の原子炉でなければ null */
export function watchClimb<T extends ReactorType>({ startup }: Pick<PlantOf<T>, 'startup'>): { tick(now: GlanceOf<T>): void; end(): StartupDigest | null } | null {
  if (startup === null) return null;
  let sum: StartupDigest | null = null;
  return {
    tick({ tick, neutron, reactivity, rod }) {
      const here: Level = { tick, neutron };
      const stage = stageAt(neutron, reactivity.total);
      const last = sum?.climb ?? null;
      const isOn = last !== null && last.next === null;
      const climb = isOn ? { from: last.from, to: here, next: stage === 'rising' ? null : stage } : stage === 'rising' ? { from: here, to: here, next: null } : last;
      sum = {
        high: sum === null || neutron > sum.high.neutron ? here : sum.high,
        low: sum === null || neutron < sum.low.neutron ? here : sum.low,
        climb,
        rods: sum === null ? [rod, rod] : [Math.min(sum.rods[0], rod), Math.max(sum.rods[1], rod)],
      };
    },
    end: () => sum,
  };
}

/** 続いた 2 つを、1 つにする。後ろの初めの刻みは、前の終わりの刻みと同じ */
export function joinClimbs(a: StartupDigest, b: StartupDigest): StartupDigest {
  const isOn = a.climb !== null && a.climb.next === null && b.climb?.from.tick === a.climb.to.tick;
  return {
    high: b.high.neutron > a.high.neutron ? b.high : a.high,
    low: b.low.neutron < a.low.neutron ? b.low : a.low,
    climb: a.climb !== null && b.climb !== null && isOn ? { ...b.climb, from: a.climb.from } : (b.climb ?? a.climb),
    rods: [Math.min(a.rods[0], b.rods[0]), Math.max(a.rods[1], b.rods[1])],
  };
}
