import { describe, expect, it } from 'vitest';
import { type SampleId, SAMPLES } from '../src/samples';
import { differences } from './checks/steps';
import type { Json, SlowSampleId } from './helpers';

const withLoad = (load: number): Json => ({ ...structuredClone(SAMPLES['load-drop-1']), schedule: [{ at: 10, set: { load } }] });

/** 要件は、どれも 0.1%。ここでは、測った値（付録 A.4・C.5）の 1.5 倍ほどを上限にし、解き方の小さな誤りも見つける */
describe('刻みの誤差（ENG-05）', () => {
  it.each<[SampleId, number, number, number, number, number]>([
    ['steady-1', 600, 1e-6, 1e-6, 1e-6, 1e-6],
    ['rod-out-1', 910, 0.0003, 0.0003, 1e-6, 0.0017],
    ['load-drop-1', 910, 1e-6, 1e-6, 1e-7, 0.0017],
    ['pump-stop-1', 3610, 0.06, 0.056, 0.0033, 0.0164],
  ])('%s: 始めから終わりまでのすべての刻みで、8 倍細かい刻みと、差が小さく、できごとの順が同じ', (id, seconds, neutron, power, temperature, pressure) => {
    const { most, kinds, exactKinds, end } = differences(SAMPLES[id], seconds);
    expect([kinds, end]).toEqual([exactKinds, undefined]);
    expect(kinds.filter((kind) => kind === 'scheduled').length).toBe(id === 'steady-1' ? 0 : 1);
    expect(most.neutron).toBeLessThan(neutron);
    expect(most.power).toBeLessThan(power);
    expect(most.temperature).toBeLessThan(temperature);
    expect(most.pressure).toBeLessThan(pressure);
  });

  // 40 時間の全部は、長いテストで比べる
  it.each<[SlowSampleId, number, number, number, number, number, number]>([
    ['xenon-pit-1', 3600, 0.0087, 0.0079, 0.000034, 0.0002, 3e-8],
    ['xenon-day-1', 3600, 4e-6, 4e-6, 1.1e-6, 0.0017, 2e-8],
    ['boron-dilute-1', 1800, 0.00016, 0.00015, 0.000025, 0.0002, 1.6e-7],
  ])('%s: 初めの %d 秒のすべての刻みで、ヨウ素・キセノン・ホウ素も含めて、差が小さい（TST-06）', (id, seconds, neutron, power, temperature, pressure, slow) => {
    const { most, kinds, exactKinds, end } = differences(SAMPLES[id], seconds);
    expect([kinds, end]).toEqual([exactKinds, undefined]);
    expect(kinds).toEqual({ 'xenon-pit-1': ['scheduled', 'scram'], 'xenon-day-1': ['scheduled'], 'boron-dilute-1': ['scheduled', 'boron-arrived'] }[id]);
    for (const [key, limit] of Object.entries({ neutron, power, temperature, pressure, slow })) expect(most[key as keyof typeof most], key).toBeLessThan(limit);
    // 同じ刻みどうしを比べていれば、差が 0 になる
    expect(most.pressure).toBeGreaterThan(pressure / 10);
  });

  it('逃がし弁が何度も開く場合（負荷 10%）と、弁の後にスクラムする場合（負荷 0%）も、圧力の差が小さい', () => {
    const [low, none] = [differences(withLoad(10), 60), differences(withLoad(0), 60)];
    for (const { kinds, exactKinds, end } of [low, none]) expect([kinds, end]).toEqual([exactKinds, undefined]);
    expect(low.kinds.filter((kind) => kind === 'relief-open').length).toBeGreaterThan(3);
    expect(low.most.pressure).toBeLessThan(0.0054);
    expect(none.kinds.indexOf('scram')).toBeGreaterThan(none.kinds.indexOf('relief-open'));
    expect(none.most.pressure).toBeLessThan(0.008);
  });
});
