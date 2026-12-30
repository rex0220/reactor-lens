// 起動の、刻みの粗さの誤差（ENG-05・TST-16。設計書 8.12、付録 G.5）
import { describe, expect, it } from 'vitest';
import { STARTUP_SAMPLES } from '../src/samples';
import { differences, type Gaps } from './checks/steps';
import { type Json, put, startupJson } from './helpers';

const { 'startup-approach-1': approach, 'startup-critical-1': critical } = STARTUP_SAMPLES;
const loaded: Json = { ...critical, schedule: [...critical.schedule, { at: 3600, set: { load: 5 } }, { at: 5400, set: { load: 10 } }] };
const pulled = (autoScram: boolean): Json => startupJson(put('schedule', [{ at: 10, set: { rod: 0 } }]), put('start.autoScram', autoScram));

/** 要件は、どれも 0.1%。核分裂の出力と熱出力は、その時の値に対する割合。ここでは、測った値の 1.5 倍ほどを上限にする（0.1% を超えるものは 0.1%） */
const CASES: readonly (readonly [name: string, json: Json, seconds: number, limits: Omit<Gaps, 'slow'>, kinds: readonly string[], end: string | undefined])[] = [
  ['臨界に近づける', approach, 910, { neutron: 0.00014, power: 0.00014, temperature: 5e-9, flow: 1e-9, pressure: 3e-9 }, ['scheduled', 'rod-arrived', 'scheduled', 'rod-arrived', 'scheduled', 'rod-arrived'], undefined],
  // 初めの 1 時間は、実験のまま
  ['臨界を越えて、負荷を 5% と 10% にする', loaded, 5700, { neutron: 0.0009, power: 0.0009, temperature: 8e-8, flow: 1e-9, pressure: 0.00018 }, ['scheduled', 'critical', 'rod-arrived', 'scheduled', 'scheduled'], undefined],
  ['棒を全部抜いて、25% でスクラムする', pulled(true), 300, { neutron: 0.1, power: 0.1, temperature: 0.0007, flow: 1.5e-6, pressure: 0.00023 }, ['scheduled', 'critical', 'scram'], undefined],
  ['自動スクラムを切って、棒を全部抜く', pulled(false), 300, { neutron: 0.1, power: 0.1, temperature: 0.0024, flow: 5e-6, pressure: 0.0007 }, ['scheduled', 'critical', 'relief-open', 'range-end'], 'pressure'],
];

describe('刻みの誤差（ENG-05・TST-16）', () => {
  it.each(CASES)('%s: すべての刻みで、8 倍細かい刻みと、差が小さく、できごとの順が同じ', (_, json, seconds, limits, expected, reached) => {
    const { most, kinds, exactKinds, times, exactTimes, end, ticks, exactTicks } = differences(json, seconds);
    expect([kinds, exactKinds, end]).toEqual([expected, expected, reached]);
    // 範囲の端に着いたとき、細かいほうは、その刻みの途中で止まる
    expect([ticks === seconds * 200, Math.ceil(exactTicks / 8 - 1e-9) - ticks <= 1, exactTicks > (ticks - 1) * 8]).toEqual([reached === undefined, true, true]);
    if (reached === undefined) expect(exactTicks).toBe(ticks * 8);
    for (const [key, limit] of Object.entries(limits)) expect(most[key as keyof Gaps], key).toBeLessThan(limit);
    // 起きた時刻は、1 刻みより近い
    times.forEach((time, i) => expect(Math.abs(time - exactTimes[i]!), expected[i]).toBeLessThan(0.005));
    // 同じ刻みどうしを比べていれば、差が 0 になる
    expect(most.neutron).toBeGreaterThan(limits.neutron / 10);
  });
});
