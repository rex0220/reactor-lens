import { expect, it } from 'vitest';
import { checkRandom } from '../checks/random';

it('でたらめな操作に、ホウ素の操作と 1 時間の区間を足しても、おかしな値が出ず、すべての区間で収支が合う（TST-09）', () => {
  // ふだんは 0.1 秒の刻み。製品の刻みでは、長いテストで動かす
  const { checked, failures, counts, widths } = checkRandom(1, 20, { isSlow: true, ticksPerSecond: 10 });
  expect([checked, failures]).toEqual([20, []]);
  expect(Math.min(counts['区間']! / 100, counts['boron-arrived']!, counts['rods-out -']!, counts['rods-out +']!)).toBeGreaterThan(1);
  expect(widths['時間']![1]).toBeGreaterThan(8);
});
