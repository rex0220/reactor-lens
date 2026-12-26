import { expect, it } from 'vitest';
import { checkOutcomes, SOME } from '../checks/outcomes';

// 1 時間後まで計算するので、3 つのファイルに分けて、並列に動かす
it('「ポンプが止まる」の見どころは、仮の値を 20% 増減しても変わらない（TST-03、3 / 3）', () => {
  expect(checkOutcomes('pump-stop-1', SOME.filter((_, i) => i % 3 === 2))).toMatchObject({ checked: 22, failures: [] });
});
