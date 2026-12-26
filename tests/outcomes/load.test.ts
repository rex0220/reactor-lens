import { expect, it } from 'vitest';
import { checkOutcomes, SOME } from '../checks/outcomes';

it('「負荷を急に減らす」の見どころは、仮の値を 20% 増減しても変わらない（TST-03）', () => {
  expect(checkOutcomes('load-drop-1', SOME)).toMatchObject({ checked: 66, failures: [] });
});
