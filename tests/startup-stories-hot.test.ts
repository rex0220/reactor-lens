// 起動の解説を、すべての刻みから別に求めた話題・順・値と比べる（UI-05・UI-27。設計書 8.9・8.12）。熱が出た後まで進める操作と、でたらめな原子炉
import { expect, it } from 'vitest';
import { inspect } from '../src/engine/pwr-only';
import { checkStartupStories, checkStartupStory, HOT_STORIES } from './checks/startup-stories';
import { plantOf, startupJson } from './helpers';
import { counts } from './judge';
import { checker, stage, topicOf } from './story-tools';

it.each(HOT_STORIES)('%s', (name) => {
  expect(checkStartupStory(name, [[1, 60]]).failures).toEqual([]);
});
it('でたらめな原子炉と操作でも、解説が、すべての刻みの値と合う', () => {
  const { checked, failures, counts } = checkStartupStories(1, 4);
  expect([checked, failures]).toEqual([4, []]);
  for (const kind of ['neutrons', 'growth', 'power', 'calm', 'warmth', 'heat', 'guess', '増え方 平均']) expect([kind, counts[kind]! > 0]).toEqual([kind, true]);
});

/** 10 秒に 42% まで抜いて、`seconds` 秒まで進めたもの。`from` は、抜いた後の記録 */
function crossed(seconds: number) {
  const at = stage(plantOf(startupJson()));
  at.goTo(10);
  at.control({ rod: 0.42 });
  const from = at.player.record.position;
  at.goTo(seconds);
  return { at, from };
}

// 付録 B.21 の 4D-01。負荷をかけた直後の 0.1 秒で、燃料は温まり、水は冷える。どちらも、書いた桁では動かない
it('燃料と水が、書いた桁より小さく、逆の向きに動いた区間では、それぞれの向きを書く', () => {
  const { at } = crossed(1208);
  at.control({ load: 0.01 });
  const [sum, slight] = [counts(), [] as unknown[]];
  const check = checker(sum);
  for (let i = 0; i < 6; i += 1) {
    const { fuel, water } = at.player.record.state;
    const story = at.step(0.1);
    check(at);
    const { state } = at.player.record;
    const topic = story.topics.find((each) => each.kind === 'growth');
    if (topic?.kind === 'growth' && topic.shift?.kind === 'warmed' && topic.shift.isSlight) slight.push([topic.shift.ways, [Math.sign(state.fuel - fuel), Math.sign(state.water - water)]]);
  }
  expect(slight).toContainEqual([[1, -1], [1, -1]]);
});

// 付録 B.21 の 4D-02。「臨界に届いた」と、「ここから先は、釣り合う量が無い」を、続けて書かない
it('臨界に届いた区間の終わりで、熱が出ていて、反応度が負なら、いまの反応度を書く', () => {
  const reached = (at: ReturnType<typeof stage>, from: number): readonly string[] => {
    const sum = counts();
    checker(sum)(at, from);
    return Object.keys(sum.startup).filter((name) => name.startsWith('臨界に届いた'));
  };
  const { at, from } = crossed(1300);
  // 熱が出ていても、反応度が正なら、釣り合う量は無い
  expect([inspect(at.player.plant, at.player.record.state).reactivity.total > 0, reached(at, from)]).toEqual([true, ['臨界に届いた rods']]);
  at.goTo(3600);
  at.control({ rod: 0.5 });
  at.goTo(3620);
  expect(reached(at, from)).toEqual(['臨界に届いた rods（熱が出て、負）']);
  expect(topicOf(at.tell(), 'warmth').total * 1e5).toBeCloseTo(-608.33, 1);
});
