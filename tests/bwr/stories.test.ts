// 沸騰水型の解説を、すべての刻みから別に求めた話題・順・値と比べる（UI-05・UI-22。設計書 7.9・7.12）。
// 付録 F.11 の 21 の操作の残りと、30 分の先は、長いテストで動かす
import { expect, it } from 'vitest';
import { checkBwrCase } from '../checks/bwr-stories';

it.each(['再循環の流量を下げる', '圧力の調整を止める', '正のボイド係数', '係数 0・流量', '弁を絞って、調整へ戻す'])('%s', (name) => {
  for (const [lengths, end] of [[[1, 10, 60], 120], [[0.1, 1], 30]] as const) {
    const { failures, widths } = checkBwrCase(name, lengths, end);
    expect(failures).toEqual([]);
    for (const [what, [, high]] of Object.entries(widths)) expect([what, high < (what.includes('熱出力') ? 0.05 : 0.001)]).toEqual([what, true]);
  }
});
