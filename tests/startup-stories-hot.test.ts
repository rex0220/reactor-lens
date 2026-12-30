// 起動の解説を、すべての刻みから別に求めた話題・順・値と比べる（UI-05・UI-27。設計書 8.9・8.12）。熱が出た後まで進める操作と、でたらめな原子炉
import { expect, it } from 'vitest';
import { checkStartupStories, checkStartupStory, HOT_STORIES } from './checks/startup-stories';

it.each(HOT_STORIES)('%s', (name) => {
  expect(checkStartupStory(name, [[1, 60]]).failures).toEqual([]);
});
it('でたらめな原子炉と操作でも、解説が、すべての刻みの値と合う', () => {
  const { checked, failures, counts } = checkStartupStories(1, 4);
  expect([checked, failures]).toEqual([4, []]);
  for (const kind of ['neutrons', 'growth', 'power', 'calm', 'warmth', 'heat', 'guess', '増え方 平均']) expect([kind, counts[kind]! > 0]).toEqual([kind, true]);
});
