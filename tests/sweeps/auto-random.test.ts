// 自動の調整の、でたらめな原子炉と操作（TST-23・ENG-07・PHY-34）。1 時間の区間も混ぜる 500 件は、長いテストで動かす（設計書 9.12）
import { expect, it } from 'vitest';
import { checkAutoRandom } from '../checks/auto-random';

it('でたらめな原子炉と操作で、おかしな値にならず、範囲の端で止まり、収支が合い、棒が決まりのとおりに動き、どの状態も受け渡せる', () => {
  const { checked, failures, counts, widths } = checkAutoRandom(2, 10, { hasHours: false });
  expect([checked, failures]).toEqual([10, []]);
  // 抜ききることと、向きを変えることと、いくつもの終わり方を通る
  expect(counts['（抜ききった）']).toBeGreaterThan(0);
  expect(counts['（向きを変えた）']).toBeGreaterThan(10);
  expect(Object.keys(counts)).toEqual(expect.arrayContaining(['最後まで', 'empty', 'スクラム manual', 'スクラム power']));
  expect(widths['ならした食い違いの最大']![1]).toBeLessThan(1);
});
