import { expect, it } from 'vitest';
import { checkOutcomes, SOME } from '../checks/outcomes';

it('選んだ 66 通りで、どの値も、低いほうと高いほうが 33 通りずつ', () => {
  expect(SOME).toHaveLength(66);
  for (let bit = 0; bit < 12; bit += 1) expect(SOME.filter((index) => (index >> bit) & 1)).toHaveLength(33);
});

it('定格運転は、仮の値を 20% 増減しても、何も起きない（TST-03）', () => {
  expect(checkOutcomes('steady-1', SOME)).toMatchObject({ checked: 66, failures: [] });
});
