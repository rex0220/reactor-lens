// 自動の調整の 2 つの実験の、刻みの粗さの誤差（TST-21。設計書 9.12、付録 H.2）。24 時間の全部は、長いテストで比べる
import { describe, expect, it } from 'vitest';
import { checkAutoSteps, compareAuto } from './checks/auto-steps';

/** 測った値の 1.5 倍ほどを上限にし、解き方の小さな誤りも見つける */
describe('刻みの誤差（TST-21）', () => {
  it('「自動で温度を合わせる」の 1 時間は、要件の 0.1% と 0.1 ポイントより、ずっと小さい', () => {
    const { most, rod, kinds, exactKinds } = compareAuto('自動で温度を合わせる');
    expect([kinds, exactKinds]).toEqual([['scheduled'], ['scheduled']]);
    for (const [key, limit] of Object.entries({ neutron: 0.022, power: 0.021, temperature: 0.0012, flow: 0.000011, pressure: 0.0006 })) expect(most[key as keyof typeof most], key).toBeLessThan(limit);
    expect(rod).toBeLessThan(0.0038);
    // 同じ刻みどうしを比べていれば、差が 0 になる
    expect([most.neutron > 0.0022, rod > 0.0004]).toEqual([true, true]);
  });

  it('係数がどちらも 0 でも、どちらの刻みもスクラムせず、10 分後から先の水が、目標から 1.5 ℃ より離れない', () => {
    // 揺れ続けるので、値そのものは、刻みで違う（P103）
    const name = '自動で温度を合わせる、係数がどちらも 0';
    const report = checkAutoSteps([name]);
    expect(report).toMatchObject({ checked: 1, failures: [] });
    // 差を測れている
    expect(report.widths[`${name} 10 分後からの、水と目標の差 K`]![0]).toBeCloseTo(0.89, 2);
  });

  it('「夜に下げて、朝に戻す」の、朝の 40 分。抜ききる時刻も、値も、近い', () => {
    const { most, rod, water, late, kinds, exactKinds, times } = compareAuto('夜に下げて、朝に戻す', { from: 28_800, until: 31_200 });
    expect([kinds, exactKinds]).toEqual([['scheduled', 'rod-limit out'], ['scheduled', 'rod-limit out']]);
    expect(times[1]).toBeCloseTo(29_016.606, 3);
    for (const [key, limit] of Object.entries({ neutron: 0.0025, temperature: 0.00045, pressure: 0.00055, slow: 2.2e-6 })) expect(most[key as keyof typeof most], key).toBeLessThan(limit);
    expect(rod).toBeLessThan(0.00062);
    expect(water).toBeLessThan(0.000075);
    expect(late).toBeLessThan(0.0015);
    expect([most.neutron > 0.00025, rod > 0.00006, late > 0.00015]).toEqual([true, true, true]);
  });
});
