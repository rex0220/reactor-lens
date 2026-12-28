// 沸騰水型の、刻みの誤差（ENG-05・TST-11。設計書 7.12、付録 F.4・C.22）
import { describe, expect, it } from 'vitest';
import type { BwrControlChange } from '../../src/engine/definition/bwr-types';
import { BWR_SAMPLES } from '../../src/samples';
import { bwrDifferences, type BwrGaps } from '../checks/bwr-steps';
import type { Json } from '../helpers';
import { bwrJson, type Put } from './helpers';

const acting = (acts: readonly (readonly [at: number, set: BwrControlChange])[], ...changes: readonly Put[]): Json => ({ ...bwrJson(...changes), schedule: acts.map(([at, set]) => ({ at, set })) });

/** 要件は、どれも 0.1%。ここでは、測った値の 1.5 倍ほどを上限にし、解き方の小さな誤りも見つける */
const CASES: readonly (readonly [name: string, json: Json, limits: Omit<BwrGaps, 'flow'>, events: readonly string[]])[] = [
  ['定格運転', BWR_SAMPLES['bwr-steady-1'], { neutron: 1e-9, power: 1e-9, fuel: 1e-9, void: 1e-9, pressure: 1e-9 }, []],
  ['流量を下げる', BWR_SAMPLES['bwr-flow-1'], { neutron: 3.5e-5, power: 3.1e-5, fuel: 1e-6, void: 3e-6, pressure: 5e-8 }, ['scheduled', 'flow-arrived']],
  ['圧力の調整を止める', BWR_SAMPLES['bwr-valve-1'], { neutron: 0.0162, power: 0.0152, fuel: 1.6e-5, void: 3.1e-4, pressure: 3.4e-5 }, ['scheduled', 'valve-arrived', 'scram high-pressure']],
  ['正のボイド係数', BWR_SAMPLES['bwr-void-1'], { neutron: 0.0188, power: 0.0176, fuel: 7.1e-5, void: 8.3e-5, pressure: 8.7e-6 }, ['scheduled', 'rod-arrived', 'scram power']],
  ['弁を閉め続け、逃がし弁が開いて、圧力の上の端', acting([[1, { valve: 0, autoScram: false }]]), { neutron: 0.0012, power: 0.0011, fuel: 3.9e-6, void: 9.4e-5, pressure: 9.4e-6 }, ['scheduled', 'relief-open', 'range-end pressure']],
  ['逃がし弁が開いてから、調整へ戻す', acting([[1, { valve: 60, autoScram: false }], [60, { valve: null }]]), { neutron: 0.0037, power: 0.0034, fuel: 1.8e-5, void: 4.4e-4, pressure: 4.1e-5 }, ['scheduled', 'relief-open', 'scheduled', 'relief-close']],
  // 出力が定格の 7.6 倍まで上がる。端の直前がいちばん大きい（3A-05）
  ['即発臨界に届く', acting([[1, { rod: 0, autoScram: false }]], ['core.void', 100], ['core.doppler', 0], ['start.power', 10]), { neutron: 0.066, power: 0.066, fuel: 5.6e-4, void: 0.001, pressure: 2.9e-5 }, ['scheduled', 'range-end prompt']],
];

describe('刻みの誤差（ENG-05・TST-11）', () => {
  it.each(CASES)('%s: 600 秒か範囲の端までのすべての刻みで、8 倍細かい刻みと、差が小さく、できごとの順が同じ', (_, json, limits, expected) => {
    const { most, events, exactEvents, times, exactTimes, ticks } = bwrDifferences(json, 600, 8);
    expect([events, exactEvents]).toEqual([expected, expected]);
    expect(ticks === 600 * 200).toBe(!expected.at(-1)?.startsWith('range-end'));
    for (const [key, limit] of Object.entries(limits)) expect(most[key as keyof BwrGaps], key).toBeLessThan(limit);
    expect(most.flow).toBeLessThan(1e-8);
    // 起きた時刻は、1 刻みより近い
    times.forEach((time, i) => expect(Math.abs(time - (exactTimes[i] as number)), expected[i]).toBeLessThan(0.005));
    // 同じ刻みどうしを比べていれば、差が 0 になる
    if (expected.length > 0) expect(most.neutron).toBeGreaterThan(limits.neutron / 10);
  });
});
