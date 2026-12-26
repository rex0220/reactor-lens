import { expect, it } from 'vitest';
import { SOME } from '../checks/outcomes';
import { checkStart } from '../checks/start';

it('仮の値の 66 通り × 係数の 2 組 × 5 つの出力で始めて、10 秒間、何も動かない（DEF-04）', () => {
  expect(checkStart(SOME)).toMatchObject({ checked: 660, failures: [] });
});
