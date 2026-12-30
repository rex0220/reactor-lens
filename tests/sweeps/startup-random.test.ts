// 起動の、でたらめな原子炉と操作（TST-18・ENG-07・PHY-07）。500 件は、長いテストで動かす（設計書 8.12）
import { expect, it } from 'vitest';
import { checkStartupRandom, shutdownLimit } from '../checks/startup-random';
import { plantOf, put, startupJson, variant } from '../helpers';

it('でたらめな原子炉と操作で、おかしな値にならず、範囲の端で止まり、収支が合い、止まった後に臨界へ戻らず、どの状態も受け渡せる', () => {
  const { checked, failures, counts, widths } = checkStartupRandom(1, 10, { hasHours: false });
  expect([checked, failures]).toEqual([10, []]);
  // 臨界に届くことと、終わり方と、止まった後を通る
  expect(counts['（臨界に届いた）']).toBeGreaterThan(2);
  expect(Object.keys(counts)).toEqual(expect.arrayContaining(['empty', 'スクラム startup-power', 'スクラム manual']));
  expect(Object.keys(widths)).toContain('棒が落ちきった後の反応度の最大 pcm');
});

it('止まった後の反応度の上限は、水が縮んで、加圧器の水が無くなる所で決まる。どの値の組でも、臨界からは遠い（付録 G.6）', () => {
  const strong = startupJson(put('core.doppler', -5), put('core.moderator', -40));
  expect(shutdownLimit(plantOf(strong))).toBeCloseTo(-2900.9, 1);
  // 12 個の値を増減した全部の組では、−3,090〜−2,617 pcm。両端は、どの値も高いほうと、どの値も低いほう
  const limits = [0, 4095].map((index) => {
    const json = variant(strong, index);
    Object.assign(json.core, { doppler: -5, moderator: -40 });
    return shutdownLimit(plantOf(json));
  });
  expect(limits.map((limit) => limit.toFixed(0))).toEqual(['-2617', '-3090']);
});
