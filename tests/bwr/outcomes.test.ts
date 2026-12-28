// 沸騰水型の実験の見どころが、仮の値で変わらないか（TST-12）。4,096 通りの全部は、長いテストで計算する（設計書 7.12）
import { describe, expect, it } from 'vitest';
import { BWR_CASE_NAMES, bwrCaseJson, bwrIndexes, checkBwrOutcomes, observeBwr } from '../checks/bwr-outcomes';
import { every } from '../checks/report';
import { cornerOf, TWELVE } from './helpers';

/** 195 個おきの 22 通りなら、どの値も、低いほうと高いほうが 11 通りずつになる */
const SOME = every(195, 4096);

describe('12 個の値を 20% 増減しても、見どころは変わらない（TST-12）', () => {
  it.each(BWR_CASE_NAMES)('%s', (name) => {
    expect(checkBwrOutcomes(name, SOME)).toMatchObject({ checked: 22, failures: [] });
  });

  it('出力高が先になる組（泡の遅れが長く、つぶれやすく、蒸気の体積が小さい）でも、弁の実験の見どころは同じ（P56）', () => {
    // 泡の遅れ・つぶれやすさ・燃料の熱容量などが高いほう、蒸気の体積が低いほう
    const index = TWELVE.reduce((sum, [path], bit) => sum + (['core.voidDelay', 'core.voidCollapse', 'core.void', 'core.fuelHeatCapacity', 'core.slip'].includes(path) ? 1 << bit : 0), 0);
    const { counts, failures } = checkBwrOutcomes('圧力の調整を止める', [index]);
    expect(failures).toEqual([]);
    expect(Object.keys(counts).join()).toMatch(/scram power$/);
  });
});

it('定格運転の「ずれの最大」は、動けば大きくなる（ずれが 0 なのは、見ていないからではない）', () => {
  expect(observeBwr('沸騰水型の定格運転', bwrCaseJson('沸騰水型の定格運転', null)).values['ずれの最大']).toBe(0);
  // 流量を下げた原子炉では、流量と出力が 4 割近く動く
  expect(observeBwr('沸騰水型の定格運転', bwrCaseJson('再循環の流量を下げる', null)).values['ずれの最大']).toBeCloseTo(0.4, 6);
});

it('番号の選び方。+100 だけは、ボイド係数を増減しない（P50）', () => {
  for (let bit = 0; bit < 12; bit += 1) expect(SOME.filter((index) => (index >> bit) & 1)).toHaveLength(11);
  expect(BWR_CASE_NAMES.map((name) => bwrIndexes(name).length)).toEqual([4096, 4096, 4096, 2048, 4096, 4096]);
  // 組に分けても、抜けも重なりも無い
  for (const name of BWR_CASE_NAMES) expect([0, 1, 2].flatMap((part) => bwrIndexes(name, part, 3)).sort((a, b) => a - b)).toEqual(bwrIndexes(name));
  const voids = (name: (typeof BWR_CASE_NAMES)[number]): number[] => [null, 0, 4095].map((index) => bwrCaseJson(name, index).core.void);
  expect(BWR_CASE_NAMES.map(voids)).toEqual([[-100, -80, -120], [-100, -80, -120], [-100, -80, -120], [100, 100, 100], [-100, -80, -120], [10, 8, 12]]);
  // +100 では、係数の桁だけが違う 2 つが、同じ定義になる
  const bit = TWELVE.findIndex(([path]) => path === 'core.void');
  expect(new Set(bwrIndexes('正のボイド係数').map((index) => JSON.stringify(bwrCaseJson('正のボイド係数', index)))).size).toBe(2048);
  expect(bwrCaseJson('正のボイド係数', 1 << bit)).toEqual(bwrCaseJson('正のボイド係数', 0));
  expect(cornerOf(0)[bit]).toEqual(['core.void', -80]);
});
