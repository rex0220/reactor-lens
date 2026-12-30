// 起動で、必ず含めると決めた操作（TST-18。設計書 8.12）
import { expect, it } from 'vitest';
import { checkStartupMusts, STARTUP_MUSTS } from '../checks/startup-random';

it.each(STARTUP_MUSTS.map(({ name }, index) => [name, index] as const))('%s: 2 時間か、決めた範囲の端まで進む', (_, index) => {
  expect(checkStartupMusts([index])).toMatchObject({ checked: 1, failures: [] });
});
