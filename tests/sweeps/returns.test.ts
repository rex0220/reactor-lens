import { describe, expect, it } from 'vitest';
import { checkReturns, RETURNS } from '../checks/returns';

describe('スクラムの後に薄める・濃くする場合、長くおく場合、運転中に端の濃度へ変える場合（TST-09。0.1 秒の刻み）', () => {
  it.each(RETURNS.map(({ name }, i) => [name, i] as const))('%s: 最後まで進むか、範囲の端で止まる', (_, i) => {
    expect(checkReturns([i], 10)).toMatchObject({ checked: 1, failures: [] });
  });
});
