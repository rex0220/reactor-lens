import { describe, expect, it } from 'vitest';
import { type Change, type HistoryRecord, inspect, type Plant, type PlantEvent, SECTION_LENGTHS, type SectionLength, type State, stateAt } from '../src/engine';
import { explain, type Happened, type Story, type Topic } from '../src/explain';
import { type SampleId, SAMPLES } from '../src/samples';
import { celsius } from '../src/text/format';
import { createPlayer, type Player } from '../src/ui/model/player';
import { createTeller } from '../src/ui/model/teller';
import { changed, type Json, plantOf, put, randomNumbers } from './helpers';
import { counts, type Counts, judge, readable, storesIn } from './judge';

// 解説に書く話題と数値の選び方（UI-05・GEN-04。設計書 5.9、AD-28、付録 B.5・B.6・D.1）

const FAST = (): boolean => true;
function settle(player: Player): void {
  for (let count = 0; player.isBusy; count += 1) {
    if (count > 10_000) throw new Error('終わりません');
    player.advance(1, FAST);
  }
}
/** 止まっている画面と同じ組み合わせ */
function stage(plant: Plant) {
  const player = createPlayer(plant);
  player.setAnimated(false);
  const teller = createTeller(player);
  const tell = (): Story => {
    settle(player);
    teller.advance(0);
    return teller.story;
  };
  return {
    player,
    tell,
    step(length: SectionLength): Story {
      player.setLength(length);
      player.step();
      return tell();
    },
    control(change: Change): Story {
      player.control(change);
      return tell();
    },
    next(): Story {
      player.nextEvent();
      return tell();
    },
    /** `seconds` 秒まで、1 分・1 秒・0.1 秒ずつ進める */
    goTo(seconds: number): Story {
      const now = (): number => player.record.state.tick / plant.ticksPerSecond;
      while (now() < seconds - 1e-9) {
        const rest = seconds - now();
        this.step(([60, 1, 0.1] as const).find((length) => Math.abs(now() / length - Math.round(now() / length)) < 1e-9 && length <= rest + 1e-9) ?? 0.1);
      }
      return tell();
    },
  };
}
const sampleOf = (id: SampleId, change?: (json: Json) => void): Plant => {
  const json = structuredClone(SAMPLES[id]) as Json;
  change?.(json);
  return plantOf(json);
};
const topicOf = <K extends Topic['kind']>(story: Story, kind: K): Extract<Topic, { kind: K }> => {
  const found = story.topics.find((topic): topic is Extract<Topic, { kind: K }> => topic.kind === kind);
  if (found === undefined) throw new Error(`${kind} がありません（${story.topics.map((topic) => topic.kind).join()}）`);
  return found;
};
const kindsOf = (story: Story): string[] => story.topics.map(({ kind }) => kind);

/** 記録を足しながら、解説を、すべての刻みの値と比べる */
function checker(sum: Counts): (at: ReturnType<typeof stage>) => void {
  /** 操作をしないで進んだ間の、0.1 秒ごとの状態。新しい 10 秒ぶんだけを残す */
  let recent: readonly State[] = [];
  let isStart = true;
  let wasCalm = false;
  return ({ player, tell }) => {
    const { plant, record } = player;
    const { state } = record;
    const story = tell();
    readable(story);
    const { isCalm, states } = judge(plant, player.recordAt(record.position - 1), [record], story, sum);
    const since = state.tick - 10 * plant.ticksPerSecond;
    const isOperated = player.recordAt(record.position - 1).cause.kind === 'control' || record.events.some(({ kind }) => kind === 'scheduled');
    if (isOperated) [recent, isStart] = [[], false];
    recent = [...recent, ...states].filter(({ tick }) => tick >= since);
    if (isCalm) {
      // 10 秒前から、反応度も熱の出入りも、ほとんど無い（1B-04・1RB-03）。始まりは、ずっと前から釣り合っている
      if (!isStart && (recent[0] as State).tick > since) throw new Error(`操作してから 10 秒たたないのに、落ち着いていると書いた（${state.tick}）`);
      for (const each of recent) {
        const largest = Math.max(...Object.values(storesIn(plant, each)).map(Math.abs));
        if (Math.abs(inspect(plant, each).reactivity.total) >= 0.1e-5 || largest >= 0.5e6) throw new Error(`${each.tick} で、まだ落ち着いていない（${state.tick}）`);
      }
      // 操作をしなければ、その後の 60 秒で、熱出力が 0.05% 以上動かない。重いので、落ち着いたばかりの所と、ときどきだけ見る
      if (!wasCalm || sum.calm % 25 === 0) stays(plant, state);
    }
    wasCalm = isCalm;
  };
}
function stays(plant: Plant, from: State): void {
  const end = from.tick + 60 * plant.ticksPerSecond;
  if ((plant.schedule[from.applied]?.tick ?? Infinity) < end) return;
  for (let state = from; state.tick < end; ) {
    state = stateAt(plant, state, state.tick + 12 * plant.ticksPerSecond);
    const moved = Math.abs(inspect(plant, state).power - inspect(plant, from).power) / plant.rated.power;
    if (moved >= 0.0005) throw new Error(`落ち着いていると書いた後に、熱出力が ${moved} 動いた（${from.tick} → ${state.tick}）`);
  }
}

describe('解説と、すべての刻みの値（UI-05・GEN-04、AD-28）', () => {
  const zero = (json: Json): void => void Object.assign(json.core, { doppler: 0, moderator: 0 });
  const same = (): void => undefined;
  const CASES: readonly (readonly [name: string, id: SampleId, change: (json: Json) => void])[] = [
    ['定格運転', 'steady-1', same],
    ['制御棒を抜く', 'rod-out-1', same],
    ['負荷 90%', 'load-drop-1', same],
    ['ポンプが止まる', 'pump-stop-1', same],
    ['制御棒を抜く・係数 0', 'rod-out-1', zero],
    ['負荷 10%', 'load-drop-1', put('schedule[0].set.load', 10)],
    ['負荷 50%', 'load-drop-1', put('schedule[0].set.load', 50)],
    ['制御棒を入れる', 'rod-out-1', put('schedule[0].set.rod', 30)],
  ];
  it.each(CASES)('%s: どの長さの区間でも、書いたことが値と合う', (_, id, change) => {
    const sum = counts();
    for (const [length, until] of [[0.1, 16], [1, 120], [60, 900], [600, 2400], [3600, 3600]] as const) {
      const at = stage(sampleOf(id, change));
      const check = checker(sum);
      while (at.player.record.state.tick < until * at.player.plant.ticksPerSecond && at.player.stop === null) {
        at.step(length);
        if (at.player.stop === null) check(at);
      }
    }
    expect(sum.sections).toBeGreaterThan(100);
  });

  it.each([1, 2, 3, 4, 5, 6])('種 %d: でたらめな組み替えと操作でも、書いたことが値と合う', (seed) => {
    const random = randomNumbers(seed);
    const pick = <T,>(list: readonly T[]): T => list[Math.floor(random() * list.length)] as T;
    const sum = counts();
    for (let run = 0; run < 6; run += 1) {
      const at = stage(sampleOf('steady-1', (json) => {
        if (random() < 0.2) json.core.doppler = 0;
        if (random() < 0.2) json.core.moderator = 0;
        if (random() < 0.2) json.core.decayHeat = false;
        if (random() < 0.5) json.start.autoScram = false;
      }));
      const check = checker(sum);
      const isSmall = random() < 0.5;
      const change = (): Change =>
        isSmall
          ? pick<Change>([{ rod: 0.2 + Math.round((random() - 0.5) * 8) / 200 }, { load: 1 - Math.round(random() * 8) / 100 }, { pumpSpeed: Math.round(93 + random() * 17) / 100 }])
          : pick<Change>([{ rod: Math.round(random() * 80) / 200 }, { load: Math.round(30 + random() * 80) / 100 }, { pumpSpeed: Math.round(50 + random() * 60) / 100 }, { pump: random() < 0.6 }]);
      for (let move = 0; move < 36 && at.player.stop === null; move += 1) {
        if (random() < (move < 14 ? 0.45 : 0.05)) at.control(change());
        at.step(pick(random() < 0.03 ? [600] : [0.1, 1, 1, 1, 1, 60]));
        if (at.player.stop === null) check(at);
      }
    }
    expect(sum.sections).toBeGreaterThan(100);
  });
});

describe('レビューで見つけた例（付録 B.5・B.6）', () => {
  it('1B-02: 山を越えて下がった区間は、山までと、その後に分けて書く', () => {
    const at = stage(sampleOf('rod-out-1'));
    at.goTo(10);
    const story = at.step(60);
    expect(kindsOf(story)).toEqual(['changed', 'power', 'power']);
    const [, before, after] = story.topics as [Topic, Extract<Topic, { kind: 'power' }>, Extract<Topic, { kind: 'power' }>];
    expect([before.half, before.leg.move, before.leg.mover?.part, before.extreme?.kind, before.extreme?.tick]).toEqual(['before', 1, 'rods', 'peak', 15.7 * 200]);
    expect([after.half, after.leg.move, after.leg.mover?.part]).toEqual(['after', -1, 'moderator']);
    expect(story.others.map(({ what }) => what.kind)).toEqual(['rod-arrived']);
  });

  it('P13: 反応度がまだ正でも、減って出力が下がれば、そう書く', () => {
    const at = stage(sampleOf('rod-out-1'));
    at.goTo(16);
    const { leg } = topicOf(at.step(1), 'power');
    expect([leg.reason, leg.move, leg.mover?.part, leg.reactivity.every((value) => value > 0)]).toEqual(['still', -1, 'doppler', true]);
  });

  it('1RB-02: 出力が下がっても、反応度を戻した内訳を、反応度の増減として書く', () => {
    const at = stage(sampleOf('rod-out-1'));
    at.goTo(60);
    const { leg } = topicOf(at.step(60), 'power');
    expect([leg.reason, leg.move, leg.mover?.part, (leg.mover?.change ?? 0) > 0]).toEqual(['sign', -1, 'doppler', true]);
  });

  it('1RB-01: 前と後の符号が同じでも、途中で逆になっていれば、理由を書かない', () => {
    const at = stage(sampleOf('steady-1'));
    for (const [seconds, change] of [[0, { pumpSpeed: 0.97 }], [10, { pumpSpeed: 0.98 }], [20, { pumpSpeed: 1.04 }], [21, { load: 0.92 }]] as const) {
      at.goTo(seconds);
      at.control(change);
    }
    const reasons = at.step(60).topics.flatMap((topic) => (topic.kind === 'power' ? [topic.leg.reason] : []));
    expect(reasons).toContain('facts');
  });

  it('1B-04・1RB-03: 動き始めの、出力が変わらない区間は、落ち着いていると書かない', () => {
    const load = stage(sampleOf('load-drop-1'));
    load.goTo(10);
    const story = load.step(0.1);
    expect(kindsOf(story)).toEqual(['changed', 'power', 'unsettled']);
    expect([topicOf(story, 'power').leg.reason, topicOf(story, 'unsettled').place]).toEqual(['same', 'steamSide']);
    const early = stage(sampleOf('rod-out-1'));
    early.goTo(32.3);
    expect(kindsOf(early.step(0.1))).toEqual(['power', 'unsettled']);
    const rod = stage(sampleOf('steady-1'));
    rod.control({ rod: 0.195 });
    rod.goTo(67.3);
    expect(kindsOf(rod.step(0.1))).not.toContain('calm');
    expect(kindsOf(rod.goTo(600))).toEqual(['calm', 'since']);
  });

  it('1RB-05: 0.1 秒の目盛りの間の山も、書く', () => {
    const at = stage(sampleOf('steady-1'));
    for (const [seconds, change] of [[0, { pumpSpeed: 1.09 }], [60, { pumpSpeed: 0.93 }], [61, { rod: 0.195 }], [62, { rod: 0.18 }], [63, { load: 0.73 }], [64, { load: 1.09 }]] as const) {
      at.goTo(seconds);
      at.control(change);
    }
    const extreme = topicOf(at.step(1), 'power').extreme;
    expect([extreme?.kind, (extreme?.tick ?? 0) % 20 === 0]).toEqual(['peak', false]);
  });

  it('1RB-07: 書いた数字が同じなら、増えた・減ったと書かない', () => {
    const at = stage(sampleOf('rod-out-1'));
    at.goTo(15.2);
    const { leg } = topicOf(at.step(0.1), 'power');
    expect(leg.reactivity[0]).not.toBe(leg.reactivity[1]);
    expect([Math.round(leg.reactivity[0] * 1e6), leg.mover]).toEqual([Math.round(leg.reactivity[1] * 1e6), null]);
  });
});

describe('止まった後（1B-05・1RB-04）', () => {
  it('ポンプ停止: 勢いで流れ、2 次側にたまってから、2 次系の弁が開き、自然循環で冷やし続ける', () => {
    const at = stage(sampleOf('pump-stop-1'));
    at.next();
    const scrammed = at.next();
    expect(scrammed.headline).toMatchObject({ kind: 'section', major: { kind: 'scram', reason: 'low-flow' } });
    expect(topicOf(scrammed, 'scram')).toMatchObject({ reason: 'low-flow', isScheduled: false, value: at.player.record.state.flow });
    const soon = topicOf(at.step(1), 'cooling');
    expect([soon.drive, soon.destinations[0]?.place, soon.isFaint]).toEqual(['coasting', 'steamSide', false]);
    expect(topicOf(at.goTo(20), 'cooling')).toMatchObject({ drive: 'coasting', destinations: expect.arrayContaining([expect.objectContaining({ place: 'dump' })]) });
    const later = at.goTo(3600);
    expect(topicOf(later, 'heat')).toMatchObject({ fission: null, decay: inspect(at.player.plant, at.player.record.state).decayPower });
    expect(topicOf(later, 'cooling')).toMatchObject({ drive: 'natural', isFaint: false, destinations: [{ place: 'dump' }] });
  });

  it('崩壊熱を無しにすると、やがて、行き先が 1 つも無くなる。流れも、書いた桁で 0 になる', () => {
    const at = stage(sampleOf('steady-1', put('core.decayHeat', false)));
    at.control({ scram: true });
    at.control({ pump: false });
    expect(topicOf(at.goTo(1), 'heat')).toMatchObject({ decay: null });
    expect(topicOf(at.goTo(1), 'heat').fission).toBeGreaterThan(0);
    at.goTo(600);
    const small = topicOf(at.tell(), 'cooling');
    expect([small.isFaint, small.destinations.length]).toEqual([true, 1]);
    for (let count = 0; count < 5; count += 1) readable(at.step(600));
    expect(topicOf(at.tell(), 'cooling')).toMatchObject({ drive: 'coasting', isFaint: true }); // 熱が無いので、水が浮く力も無い
    // 何時間も後の、冷え切った状態を、じかに作る（24 時間ぶん計算しても、同じ話題になる）
    const { player } = at;
    const { plant, record } = player;
    const cold: HistoryRecord = { ...record, state: { ...record.state, neutron: 0, fuel: 560, water: 560, steamSide: 560, flow: 0.0004 } };
    const story = explain({ plant, before: player.recordAt(record.position - 1), records: [cold], digest: player.digestOf(record) });
    expect(topicOf(story, 'cooling')).toMatchObject({ drive: 'faint', isFaint: true, destinations: [] });
    expect(topicOf(story, 'heat').fission).toBeNull();
    readable(story);
  });

  it('流れの分け方の境目は、浮く力が、こすれの力の 8 割', () => {
    const at = stage(sampleOf('pump-stop-1'));
    at.next();
    at.next();
    const seen = new Set<string>();
    for (let count = 0; count < 300; count += 1) {
      const { drive } = topicOf(at.step(1), 'cooling');
      const { forces } = inspect(at.player.plant, at.player.record.state);
      expect(drive).toBe(forces.lift < 0.8 * forces.friction ? 'coasting' : 'natural');
      seen.add(drive);
    }
    expect(seen).toEqual(new Set(['coasting', 'natural']));
    at.control({ pump: true });
    expect(topicOf(at.step(1), 'cooling').drive).toBe('pump');
  });
});

describe('落ち着いたとき（要件 7.1）', () => {
  it('制御棒を抜いても、負荷が同じなら、出力は始めと同じ。変わったのは温度', () => {
    const at = stage(sampleOf('rod-out-1'));
    const since = topicOf(at.goTo(1200), 'since');
    expect([since.lesson, since.differences.map(({ key }) => key)]).toEqual(['rods', ['fuel', 'water']]);
  });
  it('負荷を下げると、制御棒を動かさなくても、出力が付いていく', () => {
    const at = stage(sampleOf('load-drop-1'));
    const since = topicOf(at.goTo(1200), 'since');
    expect([since.lesson, since.differences.map(({ key }) => key)]).toEqual(['load', ['power', 'fuel', 'water']]);
  });
  it('負荷を下げても、2 次系の弁が熱を逃がしていて、出力が付いていっていなければ、見どころは書かない（1D-01）', () => {
    // フィードバックを無しにすると、熱出力は、負荷でなく制御棒で決まる
    const at = stage(sampleOf('steady-1', (json) => (Object.assign(json.core, { doppler: 0, moderator: 0 }), put('start.autoScram', false)(json))));
    at.control({ rod: 0.19 });
    at.step(1);
    at.control({ rod: 0.2 });
    at.step(1);
    at.control({ load: 0.9 });
    at.step(600);
    const since = topicOf(at.step(600), 'since');
    const { power, dump, turbine } = inspect(at.player.plant, at.player.record.state);
    expect([power / 3e9 > 1, dump > 1e8, turbine / 3e9]).toEqual([true, true, expect.closeTo(0.9, 3)]);
    expect([since.lesson, since.differences.some(({ key }) => key === 'power')]).toEqual([null, true]);
  });
  it('制御棒を動かして戻してから負荷を下げても、位置が始めと同じなら、出力と負荷が見合うことを書く', () => {
    const at = stage(sampleOf('steady-1'));
    at.control({ rod: 0.19 });
    at.step(60);
    at.control({ rod: 0.2 });
    at.step(60);
    at.control({ load: 0.9 });
    expect(topicOf(at.goTo(1800), 'since').lesson).toBe('load');
  });
  it('両方を動かすか、ポンプも変えたら、見どころは書かない。始めと同じなら、違いも書かない', () => {
    const both = stage(sampleOf('rod-out-1'));
    both.control({ load: 0.95 });
    expect(topicOf(both.goTo(1800), 'since').lesson).toBeNull();
    const pump = stage(sampleOf('rod-out-1'));
    pump.control({ pumpSpeed: 1.05 });
    expect(topicOf(pump.goTo(1800), 'since').lesson).toBeNull();
    expect(kindsOf(stage(sampleOf('steady-1')).step(60))).toEqual(['calm']);
  });
  it('操作と予定の操作の後は、10 秒を数え直す', () => {
    const at = stage(sampleOf('steady-1'));
    expect(kindsOf(at.step(1))).toEqual(['calm']);
    at.control({ autoScram: false });
    for (let second = 1; second <= 12; second += 1) expect([second, kindsOf(at.step(1))]).toEqual([second, [second < 10 ? 'power' : 'calm']]);
    const planned = stage(plantOf(changed(put('schedule', [{ at: 10, set: { autoScram: false } }]))));
    planned.goTo(10);
    for (let second = 1; second <= 12; second += 1) expect([second, kindsOf(planned.step(1)).includes('calm')]).toEqual([second, second >= 10]);
  });
});

describe('始まりと操作の記録（1B-12・Q11・STP-08）', () => {
  it('始まりには、次の予定の操作と、進め方を書く', () => {
    const { headline, topics } = stage(sampleOf('load-drop-1')).tell();
    expect(headline).toEqual({ kind: 'start', tick: 0 });
    expect(topics).toMatchObject([{ kind: 'calm' }, { kind: 'planned', next: { what: { tick: 2000, change: { load: 0.9 } }, before: { load: 1 } } }, { kind: 'guide' }]);
    expect(kindsOf(stage(sampleOf('steady-1')).tell())).toEqual(['calm', 'guide']);
  });
  it('操作の記録には、変えた値と、まだ変わっていないものだけを書く', () => {
    const at = stage(sampleOf('steady-1'));
    at.goTo(5);
    const WANTED: readonly (readonly [Change, object])[] = [
      [{ rod: 0.18 }, { kind: 'pending', what: ['rods'] }],
      [{ load: 0.8 }, { kind: 'pending', what: ['load'] }],
      [{ pumpSpeed: 0.9 }, { kind: 'pending', what: ['flow'] }],
      [{ pump: false }, { kind: 'pending', what: ['flow'] }],
      [{ autoScram: false }, { kind: 'auto-scram', isOn: false }],
      [{ autoScram: true }, { kind: 'auto-scram', isOn: true }],
    ];
    for (const [change, wanted] of WANTED) {
      const { headline, topics, others } = at.control(change);
      expect([headline, others]).toEqual([{ kind: 'control', tick: 1000 }, []]);
      expect(topics).toMatchObject([{ kind: 'changed', isIdle: false, changes: [{ what: { kind: 'control', change } }] }, wanted]);
    }
    expect(at.control({ scram: true }).topics).toMatchObject([{ kind: 'scram', reason: 'manual', isScheduled: false, value: null, dropped: 0 }, { kind: 'pending', what: ['rods'] }]);
    expect(at.control({ load: 0.5 }).topics).toMatchObject([{ kind: 'changed', isIdle: true }]);
  });
  it('スクラムの後に来た予定の操作は、入れなかったものも書く。予定のスクラムは、スクラムの段落に書く', () => {
    const at = stage(plantOf(changed(put('schedule', [{ at: 2, set: { scram: true } }, { at: 3, set: { rod: 10, load: 50 } }]))));
    at.goTo(2);
    const scrammed = at.step(1);
    expect(scrammed.topics).toMatchObject([{ kind: 'scram', reason: 'manual', isScheduled: true }, { kind: 'heat' }, { kind: 'cooling' }]);
    expect(topicOf(scrammed, 'scram').dropped).toBeCloseTo(0.2141, 4);
    expect(scrammed.others).toEqual([]);
    const skipped = topicOf(at.step(1), 'changed');
    expect([skipped.isIdle, skipped.changes.map(({ what }) => what)]).toMatchObject([true, [{ kind: 'scheduled', skipped: ['rod'] }]]);
  });
  it('範囲の端では、理由を初めに書く。戻れない古い記録では、上がった・落ち着いていると書かない', () => {
    const plant = sampleOf('load-drop-1', (json) => Object.assign(json, { start: { ...json.start, autoScram: false }, schedule: [{ at: 1, set: { load: 0, rod: 0, pump: false } }] }));
    const at = stage(plant);
    let story = at.tell();
    for (let count = 0; count < 100 && at.player.stop?.kind !== 'at-end'; count += 1) story = at.next();
    expect([story.topics[0]?.kind, topicOf(story, 'end').reason]).toEqual(['end', inspect(plant, at.player.record.state).end]);

    const player = createPlayer(sampleOf('rod-out-1'), { limit: 1 });
    player.setAnimated(false);
    const teller = createTeller(player);
    for (const seconds of [10, 11]) {
      while (player.record.state.tick < seconds * 200) {
        player.step();
        settle(player);
      }
      teller.advance(0);
      expect([teller.story.headline, kindsOf(teller.story)[0]]).toEqual([{ kind: 'oldest', tick: seconds * 200 }, 'standing']);
    }
  });
  it('共有 URL で開いた状態には、いまの値と、熱のたまる所だけを書く。止まった後なら、熱と冷やし方（STP-10）', () => {
    const from = stage(sampleOf('pump-stop-1'));
    from.goTo(11);
    const openedAt = (): Story => {
      const { plant, record } = from.player;
      const story = createTeller(createPlayer(plant, { opening: { state: record.state } })).story;
      expect(story.headline).toEqual({ kind: 'opened', tick: record.state.tick });
      readable(story);
      return story;
    };
    expect(kindsOf(openedAt())).toEqual(['standing', 'unsettled']);
    from.goTo(20);
    expect(kindsOf(openedAt())).toEqual(['heat', 'cooling']);
    const steady = stage(sampleOf('steady-1'));
    const { story } = createTeller(createPlayer(steady.player.plant, { opening: { state: steady.step(1) && steady.player.record.state } }));
    expect(kindsOf(story)).toEqual(['standing']);
  });
  it('長さは 3 段落まで。書けなかったできごとは、「できごと」の行に回す', () => {
    const at = stage(sampleOf('pump-stop-1'));
    at.next();
    const story = at.next();
    expect([kindsOf(story), story.others, story.omitted]).toEqual([['scram', 'changed', 'heat'], [], 0]);
  });
});

describe('続いた記録を、まとめて書く（設計書 5.9）', () => {
  /** できごとだけを差し替えた記録。並べ方だけを調べる */
  const joined = (changes: readonly Partial<HistoryRecord>[]): Story => {
    const { player } = stage(sampleOf('steady-1'));
    const first = player.record;
    const records = changes.map((change, i): HistoryRecord => ({ ...first, position: i + 1, cause: { kind: 'section' }, state: { ...first.state, tick: (i + 1) * 200 }, ...change }));
    return explain({ plant: player.plant, before: first, records: records as [HistoryRecord, ...HistoryRecord[]], digest: null });
  };
  it('変える前の値は、1 つ前の記録から取る。4 回以上なら、新しい 3 回を段落に、残りを「できごと」に書く', () => {
    const at = stage(sampleOf('steady-1'));
    const LOADS = [0.99, 0.98, 0.97, 0.96, 0.95, 0.94, 0.93, 0.92];
    for (const load of LOADS) at.control({ load });
    expect(topicOf(at.tell(), 'changed').changes[0]?.before.load).toBe(0.93);
    const all = LOADS.map((_, i) => at.player.recordAt(i + 1)) as [HistoryRecord, ...HistoryRecord[]];
    const { topics, others, omitted } = explain({ plant: at.player.plant, before: at.player.recordAt(0), records: all, digest: null });
    const loads = (list: readonly Happened[]): unknown[] => list.map(({ what, before }) => ['change' in what && what.change.load, before.load]);
    expect(topics[0]?.kind === 'changed' && loads(topics[0].changes)).toEqual([[0.94, 0.95], [0.93, 0.94], [0.92, 0.93]]);
    expect([loads(others), omitted]).toEqual([[[0.97, 0.98], [0.96, 0.97], [0.95, 0.96]], 2]);
    // ちょうど 3 件なら、省かない
    const six = explain({ plant: at.player.plant, before: at.player.recordAt(0), records: all.slice(0, 6) as [HistoryRecord], digest: null });
    expect([six.others.length, six.omitted]).toEqual([3, 0]);
  });
  it('見出しには、範囲の端・スクラム・弁が開いた、の順で 1 つを書く', () => {
    const EVENTS: readonly PlantEvent[] = [
      { kind: 'range-end', tick: 200, reason: 'boiling' },
      { kind: 'scram', tick: 300, reason: 'high-pressure' },
      { kind: 'relief-open', tick: 500 },
      { kind: 'relief-close', tick: 600 },
    ];
    const majorOf = (list: readonly PlantEvent[]): unknown => {
      const { headline } = joined(list.map((event) => ({ events: [event] })));
      return headline.kind === 'section' && (headline.major?.kind ?? null);
    };
    expect([majorOf(EVENTS), majorOf(EVENTS.slice(1)), majorOf(EVENTS.slice(2)), majorOf(EVENTS.slice(3))]).toEqual(['range-end', 'scram', 'relief-open', null]);
  });
  it('2 度目のスクラムの予定は、入れなかったと書く（STP-08）', () => {
    const at = stage(plantOf(changed(put('schedule', [{ at: 2, set: { scram: true } }]))));
    at.control({ scram: true });
    at.goTo(2);
    expect(at.step(1).topics[0]).toMatchObject({ kind: 'changed', isIdle: false, changes: [{ what: { kind: 'scheduled', skipped: ['scram'] } }] });
  });
});

describe('始めとの違いの選び方（1RB-07）', () => {
  it('書いた桁で違うものだけを書く。温度は、℃ に直してから丸める', () => {
    const { player } = stage(sampleOf('steady-1'));
    const { plant } = player;
    player.step();
    settle(player);
    const { record } = player;
    const sinceOf = (water: number, load = 1, rod = 0.2): Extract<Topic, { kind: 'since' }> | undefined => {
      const state: State = { ...record.state, water: record.state.water + water, controls: { ...record.state.controls, load, rod } };
      const { topics } = explain({ plant, before: player.recordAt(0), records: [{ ...record, state }], digest: player.digestOf(record) });
      return topics.find((topic) => topic.kind === 'since');
    };
    for (let step = -12; step <= 12; step += 1) {
      const water = step / 100;
      const [from, to] = [plant.start.water, record.state.water + water].map((kelvin) => celsius(kelvin, 1));
      expect([water, sinceOf(water)?.differences.map(({ key }) => key)]).toEqual([water, from === to ? undefined : ['water']]);
    }
    // 負荷を、書いた桁で分からないほど少しだけ変えても、「負荷が同じ」とは書かない
    expect([sinceOf(1, 1, 0.19)?.lesson, sinceOf(1, 0.9999, 0.19)?.lesson]).toEqual(['rods', null]);
  });
});

it('区間の長さは、5 通りとも試した', () => expect([...SECTION_LENGTHS]).toEqual([0.1, 1, 60, 600, 3600]));
