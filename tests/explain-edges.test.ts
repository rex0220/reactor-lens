import { describe, expect, it } from 'vitest';
import { type Glance, initialState, inspect, type Readings } from '../src/engine/pwr-only';
import { createDigester } from '../src/explain/digest';
import { courseOf } from '../src/explain/leg';
import { backTopics, isStill, offsetTopics, xenonTopics } from '../src/explain/slow';
import { SAMPLES } from '../src/samples';
import { plantOf } from './helpers';
import type { Digest } from './pwr';

// キセノンとホウ素の話題の、分かれ目（UI-15。設計書 6.9）。境のすぐ両側の値を、じかに渡す。
// 計算した原子炉では、境のすぐそばに来ることがまれで、来なければ、決まりを外しても気づけない。

const plant = plantOf(SAMPLES['xenon-day-1']);
const now = inspect(plant, initialState(plant));
const worth = plant.slow!.xenonWorth;
const PCM = 1e-5;
const MW = 1e6;
const NOTABLE = 3 * MW;

type Parts = Partial<Record<'rods' | 'doppler' | 'moderator' | 'xenon' | 'boron', number>>;
/** 内訳は pcm。`total` を省くと、内訳の和 */
const reactivity = (parts: Parts, total?: number): Glance['reactivity'] => {
  const all = { rods: 0, doppler: 0, moderator: 0, xenon: 0, boron: 0, ...parts };
  const each = Object.fromEntries(Object.entries(all).map(([key, value]) => [key, value * PCM])) as Record<keyof typeof all, number>;
  return { ...each, total: (total ?? Object.values(all).reduce((sum, value) => sum + value)) * PCM };
};
interface Given {
  /** 熱出力と、核分裂の出力（定格の %） */
  readonly power?: number;
  readonly neutron?: number;
  readonly parts?: Parts;
  readonly total?: number;
}
const glance = (tick: number, { power = 100, neutron = power, parts = {}, total }: Given): Glance => ({
  tick, power: (power / 100) * plant.rated.power, neutron: neutron / 100, reactivity: reactivity(parts, total), fuel: 900, water: 580, rod: 0.2, slow: now.slow, rodControl: null,
});
function digestOf(...list: readonly Given[]): Digest {
  const digester = createDigester(plant, initialState(plant), null);
  list.forEach((each, tick) => digester.tick(glance(tick, each)));
  digester.mark(initialState(plant), now);
  return digester.end() as Digest;
}
/** 反応度を、1 時間に `pace` pcm の速さで動かしているキセノン */
const readingsAt = (pace: number, given: Partial<Readings> = {}): Readings => {
  const rate = (-pace * PCM) / worth / 3600;
  return { ...now, slow: { ...now.slow!, rates: { fromIodine: Math.max(rate, 0), fromFission: 0, absorbed: 0, decayed: Math.max(-rate, 0) } }, ...given };
};

describe('キセノンの話題（2B-02）', () => {
  const kindsAt = (change: number, pace: number) => xenonTopics(plant, readingsAt(pace), digestOf({}, { parts: { xenon: change }, total: 0 })).map((topic) => [topic.kind, topic.kind === 'xenon' && topic.turn !== null]);
  it('区間で 1 pcm 以上動けば量を、そうでなければ、いまの速さが 1 時間に 1 pcm 以上のときだけ速さを書く', () => {
    expect([kindsAt(-1.01, -5), kindsAt(-0.99, -5), kindsAt(-0.99, -1.01), kindsAt(-0.99, -0.99), kindsAt(0.99, 0.99)]).toEqual([[['xenon', false]], [['xenon-pace', false]], [['xenon-pace', false]], [], []]);
  });
  it('「いまは逆に」と添えるのは、向きが逆で、いまの速さが 1 時間に 1 pcm 以上のときだけ', () => {
    expect([kindsAt(-5, 1.01), kindsAt(-5, 0.99), kindsAt(5, -1.01), kindsAt(5, -0.99), kindsAt(5, 1.01)]).toEqual([[['xenon', true]], [['xenon', false]], [['xenon', true]], [['xenon', false]], [['xenon', false]]]);
  });
});

describe('打ち消し合い（2B-01）', () => {
  const isTold = (...list: readonly Given[]) => offsetTopics(plant, digestOf(...list)).length === 1;
  const cancelled: Parts = { xenon: -5, moderator: 5 };
  it('キセノンが 1 pcm 以上動き、熱出力の幅が 0.2% より小さく、反応度の合計が前も後も 0.1 pcm より小さいときだけ', () => {
    expect(isTold({}, { parts: cancelled })).toBe(true);
    expect([isTold({}, { parts: { xenon: -1.01, moderator: 1.01 } }), isTold({}, { parts: { xenon: -0.99, moderator: 0.99 } })]).toEqual([true, false]);
    expect([isTold({}, { power: 100.19 }, { parts: cancelled }), isTold({}, { power: 100.21 }, { parts: cancelled })]).toEqual([true, false]);
    expect([isTold({}, { parts: cancelled, total: 0.09 }), isTold({}, { parts: cancelled, total: 0.11 }), isTold({ total: -0.11 }, { parts: cancelled })]).toEqual([true, false, false]);
  });
  it('制御棒かホウ素の反応度が、書いた桁で動いていれば、書かない', () => {
    for (const part of ['rods', 'boron'] as const) {
      const moved = (change: number) => isTold({}, { parts: { ...cancelled, [part]: change }, total: 0 });
      expect([part, moved(0.04), moved(0.06), moved(-0.06)]).toEqual([part, true, false, false]);
    }
  });
});

describe('「落ち着いている」に足した 6 つの条件（P38）', () => {
  /** 係数の和が `strength`（pcm/K）の原子炉で、1 つだけをずらす */
  const isCalmWith = (strength: number, { pace = 0, warming = 0, total = 0, iodine = 0, boron = 0 }): boolean => {
    const other = plantOf({ ...SAMPLES['xenon-day-1'], core: { ...SAMPLES['xenon-day-1'].core, doppler: -5, moderator: 5 - strength } });
    const state = initialState(other);
    const readings = readingsAt(pace, { reactivity: reactivity({}, total), fuelToWater: now.waterToSteam + (warming / 3600) * other.heat.waterCapacity });
    return isStill(other, state, { ...readings, slow: { ...readings.slow!, iodine: now.neutron + iodine, boron: state.controls.boron! + boron } });
  };
  it.each([
    ['キセノンの速さ。1 時間に 1 pcm', 40, 'pace', 1],
    ['その速さを温度に直したもの。1 時間に 0.05 ℃', 10, 'pace', 0.5],
    ['水の温度の速さ。1 時間に 0.05 ℃', 40, 'warming', 0.05],
    ['残りの反応度を温度に直したもの。0.005 ℃', 10, 'total', 0.05],
    ['ヨウ素の量と、核分裂の出力の差。0.005', 40, 'iodine', 0.005],
  ] as const)('%s', (_, strength, key, limit) => {
    expect([0.99, -0.99, 1.01, -1.01].map((times) => isCalmWith(strength, { [key]: limit * times }))).toEqual([true, true, false, false]);
  });
  it('ホウ素は、目標に着いている', () => {
    expect([isCalmWith(40, {}), isCalmWith(40, { boron: 0.001 }), isCalmWith(40, { boron: -0.001 })]).toEqual([true, false, false]);
  });
});

describe('臨界に戻った（2RB-04）', () => {
  /** 核分裂の熱（MW）と、反応度の合計（pcm） */
  const lastingAt = (fission: number, total: number, dropped = 1) =>
    backTopics(plant, { ...now, dropped, decayPower: 20 * MW, power: (20 + fission) * MW, reactivity: reactivity({}, total) }, null, NOTABLE).map((topic) => topic.kind === 'back' && topic.isLasting);
  it('反応度が、書いた桁で正か、核分裂の熱が 3 MW 以上で反応度が −10 pcm 以上のときだけ', () => {
    expect([lastingAt(0, 0.06), lastingAt(0, 0.04), lastingAt(0, -0.06)]).toEqual([[false], [], []]);
    expect([lastingAt(3.01, -9.9), lastingAt(3.01, -10.1), lastingAt(2.99, -9.9), lastingAt(2.99, 5), lastingAt(3.01, 5)]).toEqual([[true], [], [], [false], [true]]);
  });
  it('棒が落ち切るまでは、書かない', () => {
    expect([lastingAt(50, 5, 0.999), lastingAt(50, 5, 1)]).toEqual([[], [true]]);
  });
});

describe('止まった後の、熱出力のわけ（6.9）', () => {
  /** 熱出力が 2.0% から 1.5% に下がり、そのうち `fission`（%）が核分裂の分 */
  const reasonFor = (fission: number, isStopped: boolean) => {
    const neutron = fission / plant.kinetics.promptShare;
    return courseOf(plant, digestOf({ power: 2, neutron: 1, total: -5 }, { power: 1.5, neutron: 1 - neutron, total: -5 }), isStopped).legs[0].reason;
  };
  it('下がったうち、崩壊熱の分のほうが大きければ、反応度が負なので下がったとは書かない', () => {
    expect([reasonFor(0.26, true), reasonFor(0.24, true), reasonFor(-0.1, true)]).toEqual(['sign', 'facts', 'facts']);
    // 運転中は、分けない
    expect(reasonFor(0.24, false)).toBe('sign');
  });
});
