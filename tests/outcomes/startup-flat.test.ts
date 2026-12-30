import { expect, it } from 'vitest';
import { every } from '../checks/report';
import { checkStartupOutcomes } from '../checks/startup-outcomes';
import { COMBINATIONS } from '../helpers';

// 195 個おきの 22 通りなら、どの値も、低いほうと高いほうが 11 通りずつになる。全部の組は、長いテストで計算する（設計書 8.12）
it('温度の係数をどちらも 0 にすると 25% でスクラムすることは、仮の値を 20% 増減しても変わらない（TST-17）', () => {
  expect(checkStartupOutcomes('臨界を越える、係数がどちらも 0', every(195, COMBINATIONS))).toMatchObject({ checked: 22, failures: [] });
});
