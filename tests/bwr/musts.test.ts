// 沸騰水型で、必ず含めると決めた操作（TST-13。設計書 7.12）
import { expect, it } from 'vitest';
import { BWR_MUSTS, checkBwrMusts } from '../checks/bwr-random';

it.each(BWR_MUSTS.map(({ name }, index) => [name, index] as const))('%s: 2 時間か、決めた範囲の端まで進む', (_, index) => {
  expect(checkBwrMusts([index])).toMatchObject({ checked: 1, failures: [] });
});
