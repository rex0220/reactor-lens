import { expect, it } from 'vitest';
import { checkOutcomes, SOME } from '../checks/outcomes';

it('「制御棒を少し抜く」の見どころは、仮の値を 20% 増減しても変わらない（TST-03）', () => {
  expect(checkOutcomes('rod-out-1', SOME)).toMatchObject({ checked: 66, failures: [] });
});
