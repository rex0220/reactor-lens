import { expect, it } from 'vitest';
import { SLOW_SAMPLES } from '../../src/samples';
import { compareTicks } from '../checks/slow-outcomes';

it('谷を出る 16 時間後まで、0.1 秒の刻みでも、製品の刻みと同じ結末になる（TST-08。標準の値）', () => {
  const report = compareTicks('xenon-pit-1', [SLOW_SAMPLES['xenon-pit-1']], 16 * 3600);
  expect(report).toMatchObject({ checked: 1, failures: [] });
  // 4 つの値が、どれも決まっている
  expect(Object.keys(report.widths)).toHaveLength(4);
  // 同じ刻みどうしを比べていれば、差がすべて 0 になる
  expect(Math.max(...Object.values(report.widths).map(([, high]) => high))).toBeGreaterThan(0);
});
