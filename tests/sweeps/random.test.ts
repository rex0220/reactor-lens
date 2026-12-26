import { expect, it } from 'vitest';
import { checkRandom } from '../checks/random';

it('でたらめな定義と操作で、おかしな値が出ず、すべての区間で収支が合う（ENG-07・TST-02・PHY-07）', () => {
  const report = checkRandom(1, 15);
  expect(report).toMatchObject({ checked: 15, failures: [] });
  expect(report.counts['区間']).toBeGreaterThan(150);
});
