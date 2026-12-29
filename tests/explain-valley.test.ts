import { describe, expect, it } from 'vitest';
import { type HistoryRecord, inspect, type Plant, type State } from '../src/engine/pwr-only';
import { explain, joinDigests } from '../src/explain';
import { SAMPLES } from '../src/samples';
import { tellStory, TEXTS } from '../src/text';
import { createPlayer, type Speed } from '../src/ui/model/player';
import { createTeller } from '../src/ui/model/teller';
import { type Json, plantOf, put, slowJson } from './helpers';
import { jump, quickly } from './jump';
import { counts, judge, readable } from './judge';
import { checker, kindsOf, leadTo, quick, settle, stage, topicOf } from './story-tools';
import type { Digest, Story } from './pwr';

// 谷に入る・出る区間、臨界に戻る場合、打ち消し合いの分かれ目、操作だけの記録と、前の無い記録（UI-15。設計書 6.9、2RB-03・2RB-04）

const HOUR = 3600;
const pit = plantOf(SAMPLES['xenon-pit-1']);
const written = (story: Story): readonly string[] => [TEXTS.ja, TEXTS.en].map((text) => {
  const { headline, topics } = tellStory(story, text);
  return [headline, ...topics].join('\n');
});

describe('谷に入る・出る区間（2RB-03。製品の刻み）', () => {
  const EDGES = [
    { name: '入る', from: 10_140, at: 10_191.35, isEnough: false, ja: '臨界に届かなくなりました', en: 'can no longer become critical' },
    { name: '出る', from: 56_580, at: 56_635.07, isEnough: true, ja: '臨界に届くようになりました', en: 'can now make the reactor critical' },
  ] as const;
  type Edge = (typeof EDGES)[number];
  const starts = new Map<string, State>(EDGES.map(({ name, from }) => [name, jump(pit, from)]));
  /** またいだ区間の解説は 1 つだけで、時刻と向きを書く。ほかの区間には、またいだと書かない */
  function checkStories(edge: Edge, stories: readonly Story[]): Story {
    const crossed = stories.filter(({ topics }) => topics.some((topic) => topic.kind === 'rods-out' && topic.crossing !== null));
    expect(crossed.length).toBe(1);
    const [story] = crossed as [Story];
    const topic = topicOf(story, 'rods-out');
    expect([topic.crossing?.isEnough, topic.crossing!.tick / 200]).toEqual([edge.isEnough, expect.closeTo(edge.at, 2)]);
    expect(story.headline).toMatchObject({ kind: 'section', major: { kind: 'rods-out', isEnough: edge.isEnough } });
    expect(story.others).toEqual([]); // 段落に書いたので、「できごと」には並べない
    const [ja, en] = written(story) as [string, string];
    expect([ja.includes(edge.ja), en.includes(edge.en)]).toEqual([true, true]);
    return story;
  }

  it.each(EDGES)('$name: 0.1 秒・1 秒・1 分の Step と、次のできごとまで', (edge) => {
    const start = starts.get(edge.name) as State;
    const told = ([0.1, 1, 60] as const).map((length) => {
      const at = stage(pit, start);
      if (length === 0.1) at.goTo(edge.at - 1);
      const sum = counts();
      const check = checker(sum);
      const stories: Story[] = [];
      while (at.player.record.state.tick < (edge.at + (length === 60 ? 60 : 1)) * 200) {
        stories.push(at.step(length));
        check(at);
      }
      // 1 秒までの区間では、キセノンの反応度の動きが 1 pcm より小さくても書く
      return [length, kindsOf(checkStories(edge, stories)), sum.slow.quietCrossings];
    });
    expect(told).toEqual([
      [0.1, ['rods-out', 'xenon-pace', 'heat'], 1],
      [1, ['rods-out', 'xenon-pace', 'heat'], 1],
      [60, ['rods-out', 'xenon', 'heat'], 0],
    ]);
    const at = stage(pit, start);
    checkStories(edge, [at.next()]);
  });

  it.each(EDGES)('$name: `Run` の間に、まとめて書いた区間', (edge) => {
    for (const speed of [10, 100, 1000] as const satisfies readonly Speed[]) {
      // 1,000 倍では、1 件が 1 分。まとめて書くまでに 20 分ほど進むように、手前から始める
      const player = createPlayer(pit, { opening: { state: speed === 1000 ? jump(pit, edge.from - 1200) : (starts.get(edge.name) as State) } });
      const teller = createTeller(player);
      const act = (change: () => void): void => {
        change();
        teller.advance(0);
      };
      act(() => player.setSpeed(speed));
      act(() => player.setStopsAtEvents(false));
      act(() => player.run());
      const stories: Story[] = [];
      for (let last = teller.story, count = 0; (stories.at(-1)?.headline as { to?: number } | undefined)?.to === undefined || (stories.at(-1)!.headline as { to: number }).to < (edge.at + 10) * 200; count += 1) {
        if (count > 5000) throw new Error('書き換えません');
        player.advance(1 / 64, () => true);
        teller.advance(1 / 64);
        if (teller.story !== last) stories.push((last = teller.story));
      }
      const story = checkStories(edge, stories);
      const { from, to } = story.headline as { from: number; to: number };
      const records = Array.from({ length: player.latest + 1 }, (_, i) => player.recordAt(i));
      const inside = records.filter(({ state: { tick } }) => tick > from && tick <= to);
      const position = records.findIndex(({ state: { tick } }) => tick === from);
      expect(inside.length).toBeGreaterThan(speed === 10 ? 0 : 1);
      judge(pit, records[position]!, inside, story, counts(), () => leadTo(player, position));
      readable(story);
    }
  });

  it('谷に入ってすぐ、値が ±0.0 pcm でも、またいだ向きを書く。またいでいなければ、「ちょうど境」と書く（2B-08）', () => {
    const at = stage(pit, starts.get('入る'));
    const crossed = at.next();
    expect(written(crossed)[0]).toMatch(/届かなくなりました。いまは ±0\.0 pcm です。/);
    // 境から動いていない値だけを差し替えて、またいでいない区間の文を見る
    const edge: Story = { ...crossed, topics: [{ kind: 'rods-out', reactivity: -0.0004e-5, crossing: null }] };
    expect(written(edge)[0]).toContain('±0.0 pcm です。臨界に届くかどうかの、ちょうど境です。');
  });
});

it('まとめて書いた区間で 2 回またいだら、後のほうを段落に、前のほうを「できごと」に書く', () => {
  const { player, ...at } = stage(quick('xenon-pit-1'));
  while (player.record.state.tick < 16 * HOUR * 10) at.step(600);
  const all = Array.from({ length: player.latest + 1 }, (_, i) => player.recordAt(i));
  const [before, ...records] = all.filter(({ state: { tick } }) => tick >= 2 * HOUR * 10) as [HistoryRecord, HistoryRecord, ...HistoryRecord[]];
  const story = explain({ plant: player.plant, before, records, digest: records.map((record) => player.digestOf(record) as Digest).reduce(joinDigests) });
  judge(player.plant, before, records, story, counts(), () => leadTo(player, before.position));
  expect(kindsOf(story)).toEqual(['rods-out', 'xenon', 'heat']);
  expect([topicOf(story, 'rods-out').crossing?.isEnough, story.others.map(({ what }) => what)]).toEqual([true, [{ kind: 'rods-out', isEnough: false, tick: expect.any(Number) }]]);
  expect(story.headline).toMatchObject({ major: { kind: 'rods-out', isEnough: true } });
});

/** 800 ppm でスクラムし、すぐに 1 ppm まで薄める（TST-09） */
const diluted = (change: (json: Json) => void = () => undefined, tail: Json[] = []): Plant =>
  quickly(plantOf(slowJson(800, (json) => {
    json.schedule = [{ at: 10, set: { scram: true } }, { at: 20, set: { boron: 1 } }, ...tail];
    change(json);
  })));

describe('スクラムの後に、臨界に戻る（2RB-04）', () => {
  it('反応度が正になってから、核分裂の熱が増えて、1 時間ずつ進んでも、止まった後の文に戻らない', () => {
    const at = stage(diluted());
    const sum = counts();
    const check = checker(sum);
    const step = (length: 1 | 60 | 600 | 3600): Story => {
      const story = at.step(length);
      check(at);
      return story;
    };
    while (at.player.record.state.tick < 12 * HOUR * 10) step(3600);
    // 0 を超える所を 1 分ずつ
    const stages: string[] = [];
    let first: Story | null = null;
    while (at.player.record.state.tick < 14 * HOUR * 10) {
      const story = step(60);
      const [back] = story.topics.flatMap((topic) => (topic.kind === 'back' ? [topic] : []));
      const now = back === undefined ? 'まだ' : back.isLasting ? '続いている' : '正になった';
      if (now !== stages.at(-1)) stages.push(now);
      if (now === '正になった' && first === null) first = story;
    }
    expect(stages).toEqual(['まだ', '正になった', '続いている']);
    // 0 を超えた区間でだけ、超えたと書く
    const [ja, en] = written(first as Story) as [string, string];
    expect([ja, en]).toEqual([expect.stringMatching(/制御棒は入ったままなのに、反応度が 0 を超えました（−\d+\.\d → \+\d+\.\d pcm）。核分裂の熱は/), expect.stringContaining('yet reactivity has risen above 0 (')]);
    expect(ja).toMatch(/始めから反応度を増やしたのは、主に、ホウ素（\+[\d,.]+ pcm）とドップラー（\+[\d.]+ pcm）です。/);
    expect(sum.slow.faint).toBeGreaterThan(5);
    // 14 時間後から先は、どの長さの区間でも、止まった後の文を出さない
    for (const length of [1, 60, 600, 3600] as const) {
      const [now, later] = written(step(length)) as [string, string];
      expect([now, later]).toEqual([expect.stringContaining('制御棒は入ったままなのに、核分裂が続いています。'), expect.stringContaining('The rods are still in, yet fission goes on.')]);
      expect(now).not.toMatch(/ほぼ止ま|出続けています|熱の行き先|全部抜/);
      expect(later).not.toMatch(/almost stopped|still gives|Heat now goes|rods out/);
    }
  });

  it('前の記録が無ければ、いまの値だけを書く。共有 URL で開いた状態と、残っているいちばん古い記録', () => {
    const plant = diluted();
    const from = stage(plant);
    while (from.player.record.state.tick < 14 * HOUR * 10) from.step(3600);
    const { record } = from.player;
    const { story } = createTeller(createPlayer(plant, { opening: { state: record.state } }));
    readable(story);
    expect([story.headline.kind, topicOf(story, 'back').from, topicOf(story, 'back').isLasting]).toEqual(['opened', null, true]);
    const [ja, en] = written(story) as [string, string];
    expect(ja).toMatch(/核分裂の熱は \d+ MW、反応度は \+\d\.\d pcm です。始めから/);
    expect(en).toMatch(/It gives \d+ MW, and reactivity is \+\d\.\d pcm\./);
    // 反応度だけが正の状態でも、超えたとは書かない
    const early = explain({ plant, before: null, records: [{ ...record, cause: { kind: 'opened' }, state: { ...record.state, neutron: 1e-7 } }], digest: null });
    readable(early);
    expect(topicOf(early, 'back')).toMatchObject({ isLasting: false, from: null });
    expect(written(early)[0]).toMatch(/反応度が正（\+\d\.\d pcm）になっています。核分裂の熱は、まだ、ごくわずか（0\.1 MW 未満）です。/);

    const player = createPlayer(plant, { opening: { state: record.state }, limit: 1 });
    player.setAnimated(false);
    const teller = createTeller(player);
    player.step();
    settle(player);
    teller.advance(0);
    expect([teller.story.headline.kind, topicOf(teller.story, 'back').from]).toEqual(['oldest', null]);
  });

  it('戻った後に濃くし直して、反応度が −10 pcm より下がれば、止まった後の文に戻る', () => {
    const at = stage(diluted());
    while (at.player.record.state.tick < 14 * HOUR * 10) at.step(3600);
    at.control({ boron: 800 });
    const check = checker(counts());
    const kinds = [0, 1, 2].map(() => {
      const story = at.step(600);
      check(at);
      return kindsOf(story);
    });
    // 初めの 10 分は、核分裂の熱が、まだ残っている。大きさは、熱の段落に出る
    expect(kinds[0]).toEqual(['xenon', 'rods-out', 'heat']);
    expect(kinds.every(([kind]) => kind !== 'back')).toBe(true);
  });

  it.each([
    ['係数を最大', (json: Json): void => void Object.assign(json.core, { doppler: -5, moderator: -40 })],
    ['係数を 0', (json: Json): void => void Object.assign(json.core, { doppler: 0, moderator: 0 })],
    ['崩壊熱なし', put('core.decayHeat', false)],
  ] as const)('%s: 書いたことが値と合う', (_, change) => {
    const at = stage(diluted(change));
    const sum = counts();
    const check = checker(sum);
    for (let count = 0; count < 24 * 6 && inspect(at.player.plant, at.player.record.state).end === null; count += 1) {
      at.step(600);
      check(at);
    }
    expect([sum.slow.topics.back ?? 0, sum.slow.faint]).toEqual([expect.toSatisfy((count) => count > 10), 2]);
  });
});

describe('打ち消し合いの分かれ目（2B-01）', () => {
  it('ホウ素も動いた区間には、打ち消し合いと書かない', () => {
    const at = stage(quick('xenon-day-1'));
    while (at.player.record.state.tick < HOUR * 10) at.step(600);
    at.control({ boron: 799.8 });
    expect(kindsOf(at.step(600))).toEqual(['power', 'power', 'unsettled']);
    expect(kindsOf(at.step(600))).toEqual(['offset', 'xenon', 'since']); // 着いた後は、書く
  });

  const single = (change: (json: Json) => void): readonly [string, string] => {
    const at = stage(quickly(plantOf(slowJson(800, (json) => {
      json.schedule = [{ at: 10, set: { load: 90 } }];
      change(json);
    }))));
    const check = checker(counts());
    for (let count = 0; count < 13; count += 1) {
      at.step(600);
      check(at);
    }
    return written(at.tell()) as [string, string];
  };
  it('片方の係数が 0 なら、動いたほうだけを書く', () => {
    const [ja, en] = single(put('core.moderator', 0));
    expect([ja, en]).toEqual([expect.stringMatching(/pcm 減らし、燃料が冷えて [\d.]+ pcm 増やしました。/), expect.stringMatching(/, and cooler fuel raised it by [\d.]+ pcm\./)]);
    const [water, primary] = single(put('core.doppler', 0));
    expect([water, primary]).toEqual([expect.stringMatching(/pcm 減らし、1 次系の水が冷えて [\d.]+ pcm 増やしました。/), expect.stringMatching(/, and cooler primary water raised it by [\d.]+ pcm\./)]);
  });
  it('2 つの向きが逆なら、分けて書く。熱出力の桁が動いていれば、幅で書く。水がほとんど動いていなければ、そう書く', () => {
    const { story } = createTeller(createPlayer(pit));
    const [ja, en] = written({
      ...story,
      topics: [{ kind: 'offset', xenon: 5e-5, causes: [{ part: 'doppler', change: 1.2e-5 }, { part: 'moderator', change: -6.2e-5 }], power: [0.8996, 0.9012], water: [580.15, 580.16] }],
    }) as [string, string];
    expect(ja).toContain('キセノンが反応度を 5.0 pcm 増やし、燃料が冷えて 1.2 pcm 増やし、1 次系の水が温まって 6.2 pcm 減らしました。合わせると、ほぼ 0 です。熱出力は 90.0%〜90.1% の間で、1 次系の水は 307.0 ℃ から、ほとんど動いていません。');
    expect(en).toContain('Xenon raised reactivity by 5.0 pcm, and cooler fuel raised it by 1.2 pcm, and warmer primary water lowered it by 6.2 pcm. Together they come to almost 0. Thermal power stayed between 90.0% and 90.1%, and the primary water hardly moved from 307.0 ℃.');
  });
});

describe('ホウ素の操作と、見どころ（6.9）', () => {
  it('ホウ素が目標に着いていないか、ヨウ素と出力がずれていれば、落ち着いていると書かない', () => {
    const { player, ...at } = stage(quick('boron-dilute-1'));
    for (let count = 0; count < 4; count += 1) at.step(600);
    const { plant, record } = player;
    const kindsWith = (change: Partial<State>): string[] =>
      kindsOf(explain({ plant, before: player.recordAt(record.position - 1), records: [{ ...record, state: { ...record.state, ...change } }], digest: player.digestOf(record) }));
    const slow = record.state.slow!;
    expect(kindsWith({})).toEqual(['calm', 'since']);
    expect(kindsWith({ controls: { ...record.state.controls, boron: 789 } })[0]).toBe('power');
    // キセノンの山のように、増える分と減る分が、たまたま同じ所（2B-02）
    const iodine = slow.iodine - 0.006;
    const { burnup, xenonDecay, iodineShare } = plant.slow!;
    const xenon = ((xenonDecay + burnup) * (iodineShare * iodine + (1 - iodineShare) * record.state.neutron)) / (xenonDecay + burnup * record.state.neutron);
    expect(kindsWith({ slow: { ...slow, iodine, xenon } })[0]).toBe('power');
  });
  it('操作だけの記録では、濃度と反応度は、まだ変わっていない', () => {
    const at = stage(quick('boron-dilute-1'));
    const story = at.control({ boron: 795 });
    expect(story).toMatchObject({ headline: { kind: 'control' }, topics: [{ kind: 'changed' }, { kind: 'pending', what: ['boron'] }] });
    expect(written(story)).toEqual(['0 秒で操作\n操作: ホウ素 800 ppm → 795 ppm。\n時間は進んでいないので、ホウ素の濃度と反応度は、まだ変わっていません。', 'Operation at 0 s\nOperation: Boron 800 ppm → 795 ppm.\nNo time has passed, so the boron concentration and its reactivity have not changed yet.']);
  });
  it('ホウ素だけを動かしたら、制御棒と同じ見どころ。制御棒も動かしたら、書かない', () => {
    const lessonOf = (rod: number | null): unknown => {
      const at = stage(quick('boron-dilute-1'));
      if (rod !== null) at.control({ rod });
      for (let count = 0; count < 4; count += 1) at.step(600);
      return topicOf(at.tell(), 'since').lesson;
    };
    expect([lessonOf(null), lessonOf(0.21)]).toEqual(['boron', null]);
  });
  it('反応度を動かしたものに、ホウ素の濃度とキセノンの量を書く', () => {
    const at = stage(quick('boron-dilute-1'));
    at.goTo(10);
    const { leg } = topicOf(at.step(1), 'power');
    expect(leg.mover).toMatchObject({ part: 'boron', from: 800, to: at.player.record.state.slow?.boron });
    expect(written(at.tell())[0]).toMatch(/主にホウ素（\+0\.\d pcm）です。/);
  });
  it('谷の途中を共有 URL で開くと、熱と冷やし方と、キセノンの速さ。運転中なら、いまの値と、速さ', () => {
    const openedAt = (plant: Plant, state: State): Story => createTeller(createPlayer(plant, { opening: { state } })).story;
    const story = openedAt(pit, jump(pit, 10_140));
    readable(story);
    expect(kindsOf(story)).toEqual(['heat', 'cooling', 'xenon-pace']);
    const day = plantOf(SAMPLES['xenon-day-1']);
    expect(kindsOf(openedAt(day, jump(day, HOUR)))).toEqual(['standing', 'unsettled', 'xenon-pace']);
  });
});
