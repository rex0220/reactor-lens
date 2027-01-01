// 制御棒の自動の調整の解説を、すべての刻みから別に求めた話題・順・値と比べる（UI-31。設計書 9.9・9.12）。何時間も進める操作は auto-story-night.test.ts、文は auto-tell.test.ts
import { describe, expect, it } from 'vitest';
import { type Change, readRodControl } from '../src/engine/pwr-only';
import type { Topic } from '../src/explain';
import { movedTopics, stillTopic } from '../src/explain/rod-topics';
import { SAMPLES } from '../src/samples';
import { AUTO_STORIES, checkAutoStories, checkAutoStory, LONG_STORIES } from './checks/auto-stories';
import { autoJson, autoSlowJson, flat, planned, plantOf, put } from './helpers';
import type { Digest } from './pwr';
import { counts, pcm } from './judge';
import { checker, kindsOf, MOVED_AFTER_CALM, stage, topicOf } from './story-tools';

it.each(AUTO_STORIES.filter((name) => !LONG_STORIES.includes(name)))('%s', (name) => {
  const { failures, counts } = checkAutoStory(name);
  expect(failures).toEqual([]);
  // 標準の値では、「落ち着いている」と書いた後の 60 秒で、棒が動かない
  expect(counts[MOVED_AFTER_CALM]).toBeUndefined();
  // この 2 つは、ほかの操作では通らない所を調べるためのもの
  if (name === '20% に下げて、100% に戻す') expect(counts['添える lack']).toBeGreaterThan(0);
  if (name === '動いている途中で切る') expect([counts['入り切りだけ']! > 0, counts['手で動かした分が混ざる']]).toEqual([true, undefined]);
  if (name === '手で動かして、戻す') expect(counts['手で動かした分が混ざる']).toBeGreaterThan(0);
  if (name === '840 ppm まで濃くして、負荷を下げて戻す') expect(counts['端に 2 度着いた']).toBeGreaterThan(0);
});
it('でたらめな原子炉と操作でも、解説が、すべての刻みの値と合う', () => {
  const { checked, failures, counts } = checkAutoStories(1, 4);
  expect([checked, failures]).toEqual([4, []]);
  for (const kind of ['rods-moved', 'rods-still', 'power', 'calm', '手動', '位置 amounts', '添える load']) expect([kind, counts[kind]! > 0]).toEqual([kind, true]);
});

const step = () => stage(plantOf(SAMPLES['auto-step-1']));
/** 数を、読める桁に丸める */
const brief = (value: unknown): unknown => JSON.parse(JSON.stringify(value, (_, each: unknown) => (typeof each === 'number' ? Number(each.toFixed(4)) : each)));

describe('書いた桁の値（UI-31。付録 B.24・B.25）', () => {
  it('動き始めの 2 秒は、差が縮んでいるのに、ならした差より多いほうにあるので、入れる（5RA-02）', () => {
    const at = step();
    at.goTo(11);
    const [first, second] = [at.step(1), at.step(1)].map((story) => topicOf(story, 'rods-moved'));
    expect(first!.why.causes.map(({ cause }) => cause)).toEqual(['mismatch']);
    expect(first!.why).toMatchObject({ side: 'in' });
    // +8.0 と +0.2 ポイント
    expect(brief(first!.why.causes[0])).toMatchObject({ at: { tick: 2200, mismatch: 0.0804, usual: 0.0016 } });
    expect(second!.why.causes.map(({ cause }) => cause)).toEqual(['mismatch']);
  });

  it('出力が負荷より多いのに抜くときは、ならした差より少ないほうにある、と書く（5A-03）', () => {
    const at = stage(plantOf(autoJson(flat, put('start.rodAuto', false))));
    for (const [seconds, change] of [[10, { load: 0.7 }], [20, { load: 0.99 }], [22, { rod: null }]] as const) {
      at.goTo(seconds);
      at.control(change);
    }
    const { why } = topicOf(at.step(1), 'rods-moved');
    expect(brief(why)).toEqual({ side: 'out', causes: [{ cause: 'mismatch', at: { tick: 4400, error: 2.7118, mismatch: 0.01, usual: 0.0645 } }] });
  });
});

describe('前の記録が無いときと、操作だけの記録（UI-31。設計書 9.9）', () => {
  const auto = (goal: number | null): Topic => ({ kind: 'rods-auto', goal });
  const startOf = (json: unknown) => stage(plantOf(json)).tell().topics;
  it('始まりの記録。いまの目標か、切ってあること', () => {
    const [calm, rods, next] = startOf(SAMPLES['auto-step-1']);
    expect([calm!.kind, next!.kind]).toEqual(['calm', 'planned']);
    expect(brief(rods)).toEqual(brief(auto(readRodControl(plantOf(SAMPLES['auto-step-1']), step().player.record.state)!.goal)));
    expect(brief(startOf(autoJson()).slice(1))).toEqual([brief(auto(581.15)), { kind: 'guide' }]);
    expect(startOf(autoJson(put('start.rodAuto', false))).slice(1)).toEqual([auto(null), { kind: 'guide' }]);
  });

  it('共有 URL で開いた状態では、終わりの値だけから書く。動かしている途中なら、止まる境まで続ける', () => {
    const openedAt = (seconds: number, ...changes: readonly Change[]) => {
      const at = step();
      at.goTo(seconds);
      for (const change of changes) at.control(change);
      const { state } = at.player.record;
      const { topics } = stage(at.player.plant, state).tell();
      return topics.map((topic) => (topic.kind === 'rods-still' ? [topic.state, topic.side] : topic.kind));
    };
    // 32 秒は、動いていて、合計が 0.83 ℃ より小さい
    expect([openedAt(5), openedAt(12), openedAt(32), openedAt(40), openedAt(32, { rod: 0.2 })]).toEqual([
      ['standing', ['short', 'out']],
      ['standing', ['reached', 'in'], 'unsettled'],
      ['standing', ['going', 'in'], 'unsettled'],
      ['standing', ['short', 'out'], 'unsettled'],
      ['standing', 'unsettled'],
    ]);
  });

  it('切っただけなら、止まる位置。入れたなら、動かないわけか、これから動かすこと。別の位置へ動かすなら、いままでどおり', () => {
    const at = step();
    at.goTo(12);
    const { rod } = at.player.record.state;
    const only = (change: Change) => at.control(change).topics.slice(1);
    expect(only({ rod })).toEqual([{ kind: 'rods-held', rod }]);
    expect(only({ rod: null })).toMatchObject([{ kind: 'rods-still', state: 'reached', side: 'in' }]);
    expect(only({ rod: 0.3 })).toEqual([{ kind: 'pending', what: ['rods'] }]);
    expect(only({ rod: 0.3, load: 0.8 })).toEqual([{ kind: 'pending', what: ['load'] }]);
    at.control({ rod: null });
    expect(only({ rod, load: 0.7 })).toEqual([{ kind: 'rods-held', rod }, { kind: 'pending', what: ['load'] }]);
    // 32 秒で入れ直すと、合計は境に届いていないので、すぐには動かない
    const other = step();
    other.goTo(32);
    other.control({ rod: other.player.record.state.rod });
    expect(other.control({ rod: null }).topics[1]).toMatchObject({ kind: 'rods-still', state: 'short' });
  });

  it('手動のまま、動いている棒をその場で止めても、「自動の調整を切ったので」とは書かない', () => {
    const at = stage(plantOf(autoJson(put('start.rodAuto', false))));
    at.control({ rod: 0.3 });
    at.step(1);
    const { rod } = at.player.record.state;
    expect(at.control({ rod }).topics.slice(1)).toEqual([{ kind: 'pending', what: ['rods'] }]);
  });

  it('共有 URL で開いた状態で、熱が足りなければ、いまの大きさを書く', () => {
    const at = step();
    at.goTo(60);
    at.control({ load: 0.2 });
    while (at.player.record.state.tick < 600 * 200) at.step(60);
    at.control({ load: 1 });
    const { plant } = at.player;
    const lackNow = (): number => readRodControl(plant, at.player.record.state)!.lack;
    for (let count = 0; count < 120 && lackNow() < 0.01; count += 1) at.step(1);
    const { state } = at.player.record;
    const lack = lackNow();
    expect(lack).toBeGreaterThanOrEqual(0.01);
    expect(topicOf(stage(plant, state).tell(), 'rods-limit')).toEqual({ kind: 'rods-limit', stuck: null, lack: { size: lack, now: lack, tick: state.tick, isNow: null } });
  });

  it('スクラムの後に、自動の調整を入れようとしても、動くとは書かない', () => {
    const at = step();
    at.goTo(12);
    at.control({ scram: true });
    expect(kindsOf(at.step(1))).toEqual(['heat', 'cooling']);
  });
});

it('棒の分と、反応度の合計が、書いた桁で違えば、「だけ」とは書かない。すぐ後の段落の、棒の分と同じ数を書く（P120。付録 B.26 の 5D-04）', () => {
  const at = step();
  at.goTo(10.1);
  const sum = counts();
  const check = checker(sum);
  const stories = [at.step(0.1), at.step(0.1)].map((story) => {
    check(at);
    return story;
  });
  const [rods, power] = [topicOf(stories[0]!, 'rods-moved').reactivity!, topicOf(stories[0]!, 'power')];
  expect([rods.how, pcm(rods.rods), pcm(rods.total)]).toEqual(['mostly', -0.9, -0.8]);
  expect('mover' in power.leg && power.leg.mover !== null && [power.leg.mover.part, pcm(power.leg.mover.change)]).toEqual(['rods', -0.9]);
  expect(sum.auto['棒の分を、2 つの段落に書いた']).toBe(2);
});

describe('めったに無い区間（UI-31）。要約の値を替えて、じかに調べる', () => {
  const at = step();
  at.goTo(12);
  at.step(1);
  const { plant, record } = at.player;
  const digest = at.player.digestOf(record) as Digest;
  const moved = (change: Partial<Digest>): Extract<Topic, { kind: 'rods-moved' }> => movedTopics(plant, record.state, { ...digest, ...change }, [])[0] as Extract<Topic, { kind: 'rods-moved' }>;
  it('最後に動いた向きと、次に動く向きが違えば、「いまも入れている」ではなく「入れ始めるところ」', () => {
    expect([moved({}).end, moved({ rods: { ...digest.rods!, ways: ['in', 'out'] } }).end, moved({ rods: { ...digest.rods!, isMoving: false } }).end]).toEqual([{ kind: 'moving', side: 'in' }, { kind: 'starting', side: 'in' }, { kind: 'starting', side: 'in' }]);
  });

  it('並べなかった内訳が、足して、書いた桁で 0 なら、「ほかに」を書かない', () => {
    const lastWith = (xenon: number, boron: number): Partial<Digest> => ({ last: { ...digest.first, reactivity: { total: -7e-5, rods: -60e-5, doppler: 50e-5, moderator: 3e-5, xenon, boron } }, first: { ...digest.first, reactivity: { total: 0, rods: 0, doppler: 0, moderator: 0, xenon: 0, boron: 0 } } });
    expect([moved(lastWith(0.3e-5, -0.3e-5)).reactivity!.rest, moved(lastWith(0.3e-5, -0.1e-5)).reactivity!.rest]).toEqual([null, expect.closeTo(0.2e-5, 12)]);
  });

  it('ほかの内訳が、どれも書いた桁で 0 なら、棒の分と合計の、書いた桁の数で「だけ」と「おもに」を分ける（P120）', () => {
    const howAt = (total: number, doppler: number) =>
      moved({ first: { ...digest.first, reactivity: { total: 0, rods: 0, doppler: 0, moderator: 0, xenon: 0, boron: 0 } }, last: { ...digest.first, reactivity: { total: total * 1e-5, rods: -0.92e-5, doppler: doppler * 1e-5, moderator: 0, xenon: 0, boron: 0 } } }).reactivity!.how;
    expect([howAt(-0.88, 0.04), howAt(-0.84, 0.04), howAt(-0.72, 0.2)]).toEqual(['alone', 'mostly', 'net']);
  });

  it('「すぐ手前」は、合計が、動かし始める境に届いていないときだけ（付録 B.26 の 5D-01）', () => {
    const { start } = plant.rodControl!;
    const stateAt = (total: number) => (stillTopic(plant, { ...readRodControl(plant, record.state)!, way: 0, total }) as Extract<Topic, { kind: 'rods-still' }>).state;
    expect([0.8, start - 1e-6, -start + 1e-6, 14, -14].map(stateAt)).toEqual(['short', 'near', 'near', 'short', 'short']);
  });
});

it('負荷が動いている途中は、操作か、熱出力の段落に、着くまでを添える（P108）', () => {
  const at = stage(plantOf(autoSlowJson(planned([10, { load: 50 }]))));
  at.goTo(10);
  const [first, second] = [at.step(0.1), at.step(1)];
  expect([kindsOf(first)[first.additions[0]!.at], kindsOf(second)[second.additions[0]!.at]]).toEqual(['changed', 'power']);
  expect(brief(second.additions)).toEqual([{ at: 0, kind: 'load', goal: 0.5, load: 0.9992, seconds: 599 }]);
  // 着いた後は、書かない
  const fast = step();
  fast.goTo(11);
  expect(fast.step(1).additions).toEqual([]);
});
