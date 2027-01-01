// 制御棒の自動の調整の、区間の要約（UI-31。設計書 9.9）。数え上げた答えと同じこと。途中で切ってつないでも、1 度に求めたのと同じになること
import { describe, expect, it } from 'vitest';
import { type Glance, initialState, inspect, type RodControlReadings, type State } from '../src/engine/pwr-only';
import { createDigester } from '../src/explain/digest';
import { joinRods, type RodDigest, watchRods } from '../src/explain/rods';
import { autoJson, plantOf, randomNumbers, standard } from './helpers';
import { movesIn, turnsIn } from './judge-auto';
import { stage } from './story-tools';

const plant = plantOf(autoJson());
/** 棒の位置と、その刻みの初めの、差と食い違いの分。`isAuto` を偽にすると、手動 */
interface Brief {
  readonly rod: number;
  readonly error?: number;
  readonly lead?: number;
  readonly isAuto?: boolean;
  readonly stuck?: 'in' | 'out' | null;
  readonly lack?: number;
}
const glanceOf = ({ rod, error = 0, lead = 0, isAuto = true, stuck = null, lack = 0 }: Brief, tick: number): Glance => {
  const total = error + lead;
  const way = !isAuto || stuck !== null || Math.abs(total) < 0.83 ? 0 : Math.sign(total);
  const rodControl = { error, lead, total, isAuto, way, stuck, lack, mismatch: lead / 10, usual: 0, goal: 580, rate: 0 } as unknown as RodControlReadings;
  return { tick, rod, rodControl } as Glance;
};
function digest(all: readonly Brief[], from = 0): RodDigest {
  const watch = watchRods<'pwr'>(plant)!;
  all.forEach((each, i) => watch.tick(glanceOf(each, from + i)));
  return watch.end()!;
}
const near = (digest: RodDigest): unknown => JSON.parse(JSON.stringify(digest, (_, each: unknown) => (typeof each === 'number' ? Number(each.toFixed(9)) : each)));

describe('区間の要約（UI-31）', () => {
  it('入れた分と抜いた分を、わけごとに分ける。動かした向きと同じ符号で、大きいほうの値がわけ', () => {
    // 0→1: 差、1→2: 食い違いの分、2→3: 抜くほうで、差は逆の向き
    const all: Brief[] = [{ rod: 0.2, error: 1, lead: 0.5 }, { rod: 0.21, error: 0.4, lead: 0.5 }, { rod: 0.215, error: 0.5, lead: -1.5 }, { rod: 0.2 }];
    const { pushes, turns, ways, range } = digest(all);
    expect(near({ pushes } as RodDigest)).toEqual({
      pushes: {
        in: { warmth: { amount: 0.01, best: { tick: 0, error: 1, mismatch: 0.05, usual: 0, size: 1 } }, mismatch: { amount: 0.005, best: { tick: 1, error: 0.4, mismatch: 0.05, usual: 0, size: 0.5 } } },
        out: { warmth: { amount: 0, best: null }, mismatch: { amount: 0.015, best: { tick: 2, error: 0.5, mismatch: -0.15, usual: 0, size: 1.5 } } },
      },
    });
    expect([turns, ways, range]).toEqual([1, ['in', 'out'], [0.2, 0.215]]);
  });

  it('いちばん効いた刻みが同じ大きさなら、先のほう。足りない大きさも', () => {
    const all: Brief[] = [{ rod: 0.2, error: 1, lack: 0.01 }, { rod: 0.21, error: 1, lack: 0.02 }, { rod: 0.22, lack: 0.02 }];
    expect(digest(all)).toMatchObject({ pushes: { in: { warmth: { best: { tick: 0 } } } }, lack: { size: 0.02, tick: 1 } });
    expect(joinRods(digest(all.slice(0, 2)), digest(all.slice(1), 1))).toMatchObject({ pushes: { in: { warmth: { best: { tick: 0 } } } }, lack: { size: 0.02, tick: 1 } });
  });

  it('手で動かした分は、量に入れない。幅には入れる', () => {
    expect(digest([{ rod: 0.2, isAuto: false }, { rod: 0.3, isAuto: false }, { rod: 0.3, error: 0.1 }])).toMatchObject({ pushes: { in: { warmth: { amount: 0 } } }, ways: null, range: [0.2, 0.3], stopped: null, isActive: false });
  });

  it('最後に止まったわけ。端か、止まる境か、動いている途中で切った', () => {
    const last = (...all: Brief[]): RodDigest['stopped'] => digest(all).stopped;
    expect([
      last({ rod: 0.2, error: 1 }, { rod: 0.21 }, { rod: 0.21 }),
      last({ rod: 0.01, error: -1 }, { rod: 0, error: -1, stuck: 'out' }, { rod: 0 }),
      last({ rod: 0.99, error: 1 }, { rod: 1, error: 1, stuck: 'in' }, { rod: 1 }),
      last({ rod: 0.2, error: 1 }, { rod: 0.21, error: 1 }),
      last({ rod: 0.2, error: 1 }, { rod: 0.21, error: 1, isAuto: false }, { rod: 0.21, error: 0.7 }),
    ]).toEqual(['below', 'out', 'in', null, null]);
  });

  it('でたらめな並びで、数え上げた答えと同じ。どこで切ってつないでも、1 度に求めたのと同じ', () => {
    const random = randomNumbers(17);
    const pick = <T>(values: readonly T[]): T => values[Math.floor(random() * values.length)] as T;
    const seen = new Set<unknown>();
    for (let run = 0; run < 1500; run += 1) {
      let rod = pick([0, 0.01, 0.2, 0.99, 1]);
      const all: Brief[] = Array.from({ length: 10 }, () => {
        const [error, lead, isAuto] = [pick([0, 0, 1, -1, 0.5, -0.5]), pick([0, 0, 0.5, -0.5, 2, -2]), random() < 0.8];
        const now = { rod, error, lead, isAuto, lack: pick([0, 0, 0.01, 0.02]) };
        const way = isAuto && Math.abs(error + lead) >= 0.83 ? Math.sign(error + lead) : 0;
        const stuck = way > 0 && rod === 1 ? 'in' : way < 0 && rod === 0 ? 'out' : null;
        rod = Math.min(1, Math.max(0, Math.round((rod + (isAuto ? way : pick([0, 1, -1])) * pick([0.01, 0.02])) * 100) / 100));
        return { ...now, stuck } as const;
      });
      const whole = digest(all);
      const moves = movesIn(all.map(glanceOf));
      const amount = (side: 'in' | 'out', cause: 'warmth' | 'mismatch'): number => moves.filter((each) => each.side === side && each.cause === cause).reduce((sum, each) => sum + each.amount, 0);
      for (const side of ['in', 'out'] as const) for (const cause of ['warmth', 'mismatch'] as const) expect(whole.pushes[side][cause].amount).toBeCloseTo(amount(side, cause), 12);
      expect([whole.turns, whole.ways]).toEqual([turnsIn(moves), moves.length === 0 ? null : [moves[0]!.side, moves.at(-1)!.side]]);
      // 手で動かして終わったなら、自動の調整が動かしているとは言わない
      expect(whole.isMoving).toBe(moves.at(-1)?.at.tick === all.length - 2);
      for (const key of ['turns', 'stopped', 'isMoving', 'isActive'] as const) seen.add(`${key} ${whole[key]}`);
      // 後ろの初めの刻みは、前の終わりの刻みと同じ
      for (let at = 1; at < all.length - 1; at += 1) expect(near(joinRods(digest(all.slice(0, at + 1)), digest(all.slice(at), at)))).toEqual(near(whole));
    }
    expect([...seen].filter((each) => !(each as string).startsWith('turns')).sort()).toEqual(['isActive false', 'isActive true', 'isMoving false', 'isMoving true', 'stopped below', 'stopped in', 'stopped null', 'stopped out']);
    expect(seen.has('turns 3')).toBe(true);
  });

  it('「落ち着いている」は、自動の調整が棒を動かしていない間だけ数える。端で止まっている間と、手動は、数える（9.9）', () => {
    const base = initialState(plant);
    const readings = inspect(plant, base);
    const calmOf = (change: Partial<State>): number | null => {
      const state = { ...base, ...change };
      const digester = createDigester<'pwr'>(plant, state, null);
      digester.tick({ ...glanceOf({ rod: state.rod }, 0), power: readings.power, reactivity: readings.reactivity });
      digester.mark(state, readings);
      return digester.end()!.calm;
    };
    // ならした差を下げると、食い違いの分が、棒を入れる向きになる。上げると、抜く向き
    const [into, out] = [-0.2, 0.2].map((usual) => ({ rodControl: { usual, way: 0 } }) as const);
    expect([calmOf({}), calmOf(into!), calmOf(out!), calmOf({ ...out!, rod: 0 }), calmOf({ ...into!, controls: { ...base.controls, rod: base.rod } })]).toEqual([0, null, null, 0, 0]);
  });

  it('自動の調整を計算しない原子炉では、作らない（DEF-17）', () => {
    const digestOf = (json: unknown) => {
      const at = stage(plantOf(json));
      at.step(1);
      const { player } = at;
      return player.digestOf(player.record)!.rods;
    };
    expect([digestOf(autoJson()) === null, digestOf(standard())]).toEqual([false, null]);
  });
});
