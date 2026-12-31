import { expect, it } from 'vitest';
import { AUTO_COMPARED, compareAutoTicks } from '../checks/auto-outcomes';

it('薄めておく夜を、0.1 秒の刻みで計算しても、製品の刻みと同じ結末になる（TST-22。標準の値）', () => {
  const report = compareAutoTicks([['夜に下げて、朝に戻す、3 時間後に 740 ppm', null]]);
  expect(report).toMatchObject({ checked: 1, failures: [] });
  // 抜ききらないので、比べる 8 つの値のうち、その時刻だけが無い
  expect(Object.keys(report.widths)).toHaveLength(7);
  // 同じ刻みどうしを比べていれば、差がすべて 0 になる
  expect(Math.max(...Object.values(report.widths).map(([, high]) => high))).toBeGreaterThan(0.01);
});

it('比べる 39 件は、標準の値と 511 個おきの 9 通りが 2 組と、合否の境に近い 19 組。同じ組は無い', () => {
  expect([AUTO_COMPARED.length, new Set(AUTO_COMPARED.map((pair) => pair.join())).size]).toEqual([39, 39]);
});
