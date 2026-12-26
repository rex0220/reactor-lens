import { expect, it } from 'vitest';
import { checkPrompt, REACHING } from '../checks/prompt';

it('出力がほぼ 0 になってから棒を抜き、反応度が 650 pcm に届くと、その刻みで終わる（TST-02・PHY-11、P14）', () => {
  const report = checkPrompt(REACHING);
  expect(report).toMatchObject({ checked: 10, failures: [], counts: { '届いた（自動スクラムあり）': 4, '届いた（自動スクラムなし）': 6 } });
  expect(report.widths['行き過ぎ pcm']?.[1]).toBeLessThan(0.5);
});
