import { expect, it } from 'vitest';
import { every } from '../checks/report';
import { checkStartupOutcomes } from '../checks/startup-outcomes';
import { COMBINATIONS } from '../helpers';

// 195 個おきの 22 通りなら、どの値も、低いほうと高いほうが 11 通りずつになる。並列に動かすために、2 つのファイルに分けた、後の半分。全部の組は、長いテストで計算する（設計書 8.12）
it('「臨界を越える」の見どころは、負荷を 5% にした後も、仮の値を 20% 増減しても変わらない（TST-17、後の半分）', () => {
  expect(checkStartupOutcomes('臨界を越える', every(390, COMBINATIONS, 195))).toMatchObject({ checked: 11, failures: [] });
});
