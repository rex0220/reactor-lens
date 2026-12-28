// キセノンとホウ素を計算する実験の、共有 URL（SHR-04、設計書 6.10）。24 時間先まで計算するので、share.test.ts と分けて動かす
import { expect, it } from 'vitest';
import { checkReopen } from './share-tools';

const TITLE = 'できごとのある記録も、ほかの記録も、URL を開くと、直前の記録・できごと・熱の収支まで同じで、1 件戻れる（SHR-04）';
it(`止めた後のキセノン: 谷に入る記録と、出る記録も含めて、${TITLE}`, () => {
  expect(checkReopen('xenon-pit-1', 2).filter((kind) => kind === 'rods-out')).toHaveLength(2);
});
it(`負荷を下げて 1 日おく: ${TITLE}`, () => {
  checkReopen('xenon-day-1', 1);
});
it(`ホウ素を薄める: ホウ素が着く記録も含めて、${TITLE}`, () => {
  expect(checkReopen('boron-dilute-1', 1)).toContain('boron-arrived');
});
