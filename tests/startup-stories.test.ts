// 起動の解説を、すべての刻みから別に求めた話題・順・値と比べる（UI-05・UI-27。設計書 8.9・8.12）。熱が出るまでの操作。熱が出た後は startup-stories-hot.test.ts。
// 1 分と 1 時間の区間と、でたらめな原子炉の 200 件は、長いテストで動かす
import { afterAll, expect, it } from 'vitest';
import { Tally } from './checks/report';
import { checkStartupStory, COLD_STORIES } from './checks/startup-stories';

const sum = new Tally();
it.each(COLD_STORIES)('%s', (name) => {
  // 1 秒の区間と、`Run` の 1 分。10 分の区間と、続いた 3 件
  const report = checkStartupStory(name, [[1, 60], [600, 3]]);
  sum.add(report);
  expect(report.failures).toEqual([]);
});
it('棒を戻した直後の、0.1 秒の区間。釣り合う量は上にあるのに、まだ減っている', () => {
  const report = checkStartupStory('臨界を越えて、43% に戻す', [[0.1, 20]], 130);
  sum.add(report);
  expect(report.failures).toEqual([]);
});
afterAll(() => {
  // どの書き分けも、どこかの操作で出ている
  const wanted = [
    ...['moving', 'away', 'away（逆）', 'settled', 'heat', 'passing', 'tripping', 'edge'].map((kind) => `向かう先 ${kind}`),
    ...['same', 'rods', 'warmed', 'returned', 'wandered', 'both'].map((kind) => `反応度 ${kind}`),
    ...['rods', 'water', 'rods（戻った）'].map((cause) => `臨界に届いた ${cause}`),
    'guess', '見込み 届かない', '見込み little', '見込み warmth', '途中の peak', '途中の trough', '増え方 時間', '増え方 falling', '負荷の分だけ冷える',
  ];
  expect(wanted.filter((kind) => !sum.counts[kind])).toEqual([]);
});
