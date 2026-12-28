// 沸騰水型の、でたらめな原子炉と操作（TST-13・ENG-07・PHY-07・PHY-23）。1,000 件は、長いテストで動かす（設計書 7.12）
import { expect, it } from 'vitest';
import { checkBwrRandom } from '../checks/bwr-random';

it('でたらめな原子炉と操作で、おかしな値にならず、範囲の端で止まり、収支が合い、止まった後に臨界へ戻らない（TST-13）', () => {
  const { checked, failures, counts, widths } = checkBwrRandom(1, 20, { hasHours: false });
  expect([checked, failures]).toEqual([20, []]);
  // 終わり方と、止まった後の両方を通る
  expect(Object.keys(counts)).toEqual(expect.arrayContaining(['depressurized', 'スクラムして、最後まで']));
  expect(Object.keys(widths)).toContain('スクラムの 5 秒後からの反応度 pcm');
});
