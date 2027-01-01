// 制御棒の自動の調整の解説を、すべての刻みから別に求めた話題・順・値と比べる（UI-31。設計書 9.9・9.12）。何時間も進める操作。ほかは auto-story.test.ts
import { expect, it } from 'vitest';
import { checkAutoStory, LONG_STORIES, LONGEST_STORY } from './checks/auto-stories';
import { plantOf } from './helpers';
import { counts, type Counts } from './judge';
import { quickly } from './jump';
import { SAMPLES } from '../src/samples';
import { checker, stage, topicOf } from './story-tools';

it.each(LONG_STORIES.filter((name) => name !== LONGEST_STORY))('%s', (name) => {
  const { failures, counts: seen } = checkAutoStory(name);
  expect(failures).toEqual([]);
  // 端にいる間に入れ直すと、「すぐ手前」ではなく、もう動かせないことを書く（付録 B.26 の 5D-01）
  if (name === '1 ppm まで薄める') expect(seen['操作だけ 端 in']).toBe(1);
  if (name === '2000 ppm まで濃くする') expect(seen['操作だけ 端 out']).toBe(1);
});

// 抜ききるのは 8 時間 3 分 36.6 秒。9 時間 19 分台に、その先へ動かそうとしなくなり、9 時間 25 分に入れ始める
it('端に着いて止まり、いまは動かそうとしていない区間と、端から離れた区間（`Run` でまとめたもの）', () => {
  const at = stage(quickly(plantOf(SAMPLES['auto-night-1'])));
  while (at.player.record.state.tick < 8 * 36_000) at.step(600);
  const from = at.player.record.position;
  const readTo = (minutes: number): { readonly sum: Counts; readonly names: readonly string[] } => {
    while (at.player.record.state.tick < (8 * 60 + minutes) * 600) at.step(60);
    const sum = counts();
    checker(sum)(at, from);
    return { sum, names: Object.keys(sum.auto).filter((name) => /^(終わり|端)/.test(name)) };
  };
  expect(readTo(70).names).toEqual(['終わり stuck', '端 out・足りない 済んだ']);
  expect(readTo(81).names).toEqual(['終わり limit', '端 無し・足りない 済んだ']);
  expect(readTo(100).names).toEqual(['終わり below', '端に着いて、離れた', '端 無し・足りない 済んだ']);
  // 1 分だけの区間では、端にいる間も、離れる途中も、着いた時刻を書かない
  expect(topicOf(at.step(600), 'rods-moved').limit).toBeNull();
});
