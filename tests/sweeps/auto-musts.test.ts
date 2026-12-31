// 自動の調整で、必ず含めると決めた操作（TST-23。設計書 9.12）
import { expect, it } from 'vitest';
import { AUTO_MUSTS, checkAutoMusts } from '../checks/auto-random';
import { COARSE } from '../checks/slow-outcomes';

it.each(AUTO_MUSTS.map(({ name, seconds }, index) => [name, seconds, index] as const))('%s: %d 秒か、決めた範囲の端まで進む', (_, seconds, index) => {
  // 何時間も進めるものは、ふだんは 0.1 秒の刻み。製品の刻みでは、長いテストで動かす
  expect(checkAutoMusts([index], seconds > 3600 ? COARSE : 200)).toMatchObject({ checked: 1, failures: [] });
});
