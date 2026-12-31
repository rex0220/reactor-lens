import { expect, it } from 'vitest';
import { checkAutoOutcomes } from '../checks/auto-outcomes';
import { every } from '../checks/report';
import { COMBINATIONS } from '../helpers';

// 819 個おきの 6 通りなら、どの値も、低いほうと高いほうが 3 通りずつになる。全部の組は、長いテストで計算する（設計書 9.12）
it.each(['夜に下げて、朝に戻す', '夜に下げて、朝に戻す、3 時間後に 740 ppm'] as const)('「%s」の、朝に戻した後の話は、仮の値を 2 割増減しても変わらない（TST-22）', (name) => {
  expect(checkAutoOutcomes(name, every(819, COMBINATIONS))).toMatchObject({ checked: 6, failures: [] });
});
