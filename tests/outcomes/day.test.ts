import { expect, it } from 'vitest';
import { COMBINATIONS } from '../helpers';
import { every } from '../checks/report';
import { checkSlowOutcomes } from '../checks/slow-outcomes';

// 195 個おきの 22 通りなら、どの値も、低いほうと高いほうが 11 通りずつになる。4,096 通りの全部は、長いテストで計算する（設計書 6.12）
it('「負荷を下げて 1 日おく」の見どころは、仮の値を 20% 増減しても変わらない（TST-07）', () => {
  expect(checkSlowOutcomes('xenon-day-1', every(195, COMBINATIONS))).toMatchObject({ checked: 22, failures: [] });
});
