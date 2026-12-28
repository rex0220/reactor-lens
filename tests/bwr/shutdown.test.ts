// スクラムの後、止まり続けること（PHY-23・PHY-18、3A-01・3RA-01。設計書 7.3、付録 F.5）
import { describe, expect, it } from 'vitest';
import { currentReactivity, rangeEnd } from '../../src/engine/bwr/state';
import { type BwrPlant, shutdownReactivity } from '../../src/engine/definition/bwr-compile';
import { bwr, type Put, runTicks } from './helpers';

/** 予定の操作のとおりに動かし、スクラムの 5 秒後から、すべての刻みでの反応度の最大（pcm）を求める */
function follow(plant: BwrPlant, seconds: number) {
  let highest = -Infinity;
  const { state } = runTicks(plant, seconds, (now) => {
    if (now.scram && now.tick >= now.scram.tick + 1000) highest = Math.max(highest, currentReactivity(plant, now) * 1e5);
  });
  return { state, highest };
}
const acts = (...list: [at: number, set: Record<string, unknown>][]): Put => ['schedule', list.map(([at, set]) => ({ at, set }))];

const WEAKEST: Put[] = [['core.void', -150], ['core.doppler', -5], ['core.decayHeat', false]];

describe('止まり続ける（PHY-23）', () => {
  it.each([
    ['標準', [], [], -5586],
    ['係数をいちばん強く、崩壊熱なし', WEAKEST, [], -2391],
    ['同じく、流量を 60% に下げ、700 秒後に 102% へ', WEAKEST, [[5.1, { flow: 60 }], [705, { flow: 102 }]] as [number, Record<string, unknown>][], -2391],
  ])('%s: 2 時間、反応度は負のまま。上の端の見積もりより小さい', (_, changes, flows, expected) => {
    const plant = bwr(...changes, acts([5, { scram: true }], ...flows));
    const { state, highest } = follow(plant, 7205);
    expect(state.tick).toBe(7205 * 200);
    expect(highest).toBeLessThan(shutdownReactivity(plant) * 1e5);
    expect(Math.abs(highest - expected)).toBeLessThan(4); // 付録 F.5。流量では、3 pcm までしか変わらない
    expect(state.neutron).toBeLessThan(1e-6);
    expect([rangeEnd(plant, state), state.rod, state.controls.valve]).toEqual([null, 1, null]);
  });

  it('係数が正だと、上の端の見積もりを上回ることがある。それでも、−5,000 pcm より小さい（3RA-01）', () => {
    const cases: [Put[], number][] = [
      // 始め 10%、自動スクラムを切って棒を 60 秒抜いてから、手動でスクラム。上回る量が最大
      [[['rods.worth', 8000], ['core.void', 100], ['core.doppler', -5], ['start.power', 10], acts([1, { rod: 0, autoScram: false }], [61, { scram: true }])], -6361],
      // 操作 1 つで、自動スクラムのまま、上回る量が最大
      [[['rods.worth', 8000], ['core.void', 100], ['core.doppler', 0], ['core.fuelTemperature', 782.8], ['core.slip', 1.064], ['start.power', 10], acts([1, { flow: 60 }], [120, { scram: true }])], -7180],
      // 反応度が最大
      [[['rods.worth', 8000], ['core.void', 25], ['core.doppler', -5], ['core.fuelTemperature', 782.8], ['core.slip', 1.064], acts([1, { flow: 60 }], [120, { scram: true }])], -6229],
    ];
    const over: number[] = [];
    for (const [changes, expected] of cases) {
      const plant = bwr(...changes);
      const { state, highest } = follow(plant, 520);
      expect(state.scram).not.toBeNull();
      expect(highest).toBeLessThan(-5000);
      expect(Math.abs(highest - expected), JSON.stringify(changes)).toBeLessThan(1);
      over.push(highest - shutdownReactivity(plant) * 1e5);
    }
    expect(over.map((pcm) => pcm > 0)).toEqual([true, true, false]);
    expect(Math.abs((over[0] as number) - 1219)).toBeLessThan(3);
  });

  it('止まった後の崩壊熱で、圧力は、調整の範囲に保たれる', () => {
    const plant = bwr(acts([5, { scram: true }]));
    const { state } = follow(plant, 1800);
    expect(state.pressure / 1e6).toBeGreaterThan(6.823);
    expect(state.pressure / 1e6).toBeLessThan(6.85);
  });
});
