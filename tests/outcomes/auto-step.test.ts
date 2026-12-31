import { expect, it } from 'vitest';
import { checkAutoOutcomes } from '../checks/auto-outcomes';
import { every } from '../checks/report';
import { COMBINATIONS } from '../helpers';

// 195 個おきの 22 通りなら、どの値も、低いほうと高いほうが 11 通りずつになる。全部の組は、長いテストで計算する（設計書 9.12）
it('「自動で温度を合わせる」の見どころは、仮の値を 20% 増減しても変わらない（TST-22）', () => {
  expect(checkAutoOutcomes('自動で温度を合わせる', every(195, COMBINATIONS))).toMatchObject({ checked: 22, failures: [] });
});
