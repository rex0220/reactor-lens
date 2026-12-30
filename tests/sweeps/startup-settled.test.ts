// 「落ち着いた」と、落ち着いていないわけを、10 分先まで進めて確かめる（PHY-28・TST-19）。2,000 件は、長いテストで動かす（設計書 8.12）
import { expect, it } from 'vitest';
import { checkSettled } from '../checks/startup-settled';

it('「落ち着いた」なら 10 分の間、動かず、スクラムもしない。スクラムする・水が温まる・冷えると読んだら、そのとおりになる', () => {
  const { checked, failures, counts } = checkSettled(6, 40);
  expect([checked, failures]).toEqual([40, []]);
  expect(Object.keys(counts)).toEqual(expect.arrayContaining(['書き換え 落ち着いた', '書き換え tripping', '書き換え warming', '書き換え cooling', '操作 落ち着いた']));
});
