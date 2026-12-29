// 沸騰水型の解説（UI-05・UI-22・UI-23・GEN-04。設計書 7.9・7.12）
import { describe, expect, it } from 'vitest';
import { type EventOf, type GlanceOf, type HistoryRecord, initialState, inspect, type StateOf } from '../../src/engine';
import type { BwrPlant } from '../../src/engine/definition/bwr-compile';
import { createDigester, type Digest, explain, type VoidCause } from '../../src/explain';
import type { BwrSampleId } from '../../src/samples';
import { plantOf } from '../../src/share/experiment';
import { createPlayer } from '../../src/ui/model/player';
import { createTeller } from '../../src/ui/model/teller';
import { readable } from '../judge';
import { bwr } from './helpers';
import { kindsOf, linesOf, stage, type Story, topicOf } from './story-tools';

const sample = (id: BwrSampleId): BwrPlant => plantOf(id) as BwrPlant;

describe('弁を絞ると、圧力、泡、反応度、出力の順に書く（UI-22、3RB-01）', () => {
  const at = stage(sample('bwr-valve-1'));
  at.goTo(15);
  const told: Record<string, Story> = {};
  for (let from = 15; from < 18; from += 1) told[`${from}`] = at.step(1);
  const fine = stage(sample('bwr-valve-1'));
  for (const from of [17.8, 19.6]) {
    fine.goTo(from);
    told[`${from}`] = fine.step(0.1);
  }
  it.each(['15', '16', '17', '17.8', '19.6'])('%s 秒からの区間', (from) => {
    const story = told[from] as Story;
    expect(kindsOf(story).slice(0, 2)).toEqual(['voids', 'power']);
    const { pressure, bubbles } = topicOf(story, 'voids');
    expect([pressure!.to > pressure!.from, bubbles!.to < bubbles!.from, (bubbles!.reactivity as number) > 0, topicOf(story, 'power').leg.move]).toEqual([true, true, true, 1]);
  });
  it('いちばん動かしたものが、泡でなくても（16 → 17 秒はドップラー）', () => {
    expect(topicOf(told['16'] as Story, 'power').leg.mover?.part).toBe('doppler');
  });
  it('操作した区間は、操作、圧力と泡、熱出力。文は、値のとおり', () => {
    const story = stage(sample('bwr-valve-1'));
    story.goTo(10);
    const first = story.step(1);
    expect([linesOf(first), linesOf(first, 'en')]).toMatchInlineSnapshot(`
      [
        [
          "10 秒に予定の操作: 圧力の調整 入 → 切、タービンの弁 95%。",
          "炉心で出る蒸気が、弁から出ていく蒸気より多かったので、原子炉の圧力は 7.030 MPa から 7.031 MPa に上がりました。泡の割合は 35.45% から 35.41% に減りました。主に、圧力が上がったためです（丸めた内訳で −0.04 ポイント）。泡が減った分は、反応度を 3.4 pcm 増やしました。",
          "反応度が正（±0.0 → +3.2 pcm）なので、熱出力は 100.0% から 100.5% に上がりました。反応度を増やしたのは、主に泡（+3.4 pcm）です。",
        ],
        [
          "Scheduled operation: Pressure control on → off, Turbine valve 95%, at 10 s.",
          "The core made more steam than went out through the turbine valve, so the reactor pressure rose from 7.030 MPa to 7.031 MPa. The void fraction fell from 35.45% to 35.41%. This is mainly because the pressure rose (−0.04 points, rounded). Fewer voids raised reactivity by 3.4 pcm.",
          "Reactivity is positive (±0.0 → +3.2 pcm), so thermal power rose from 100.0% to 100.5%. What raised reactivity was mainly the voids (+3.4 pcm).",
        ],
      ]
    `);
  });
});

describe('ボイド係数の向き（UI-22・UI-23、3B-02）', () => {
  /** 圧力の調整を切って弁を絞り、圧力だけで泡をつぶす */
  const squeeze = (coefficient: number): Story => {
    const at = stage(bwr(['core.void', coefficient], ['start.autoScram', false]));
    at.control({ valve: 0.95 });
    return at.step(1);
  };
  it('泡がつぶれると、負なら反応度が上がり、正なら下がり、0 なら変わらない', () => {
    const told = [-100, 100, 0].map((coefficient) => topicOf(squeeze(coefficient), 'voids').bubbles!);
    for (const { from, to } of told) expect(to).toBeLessThan(from);
    expect(told.map(({ reactivity }) => (typeof reactivity === 'number' ? Math.sign(reactivity) : reactivity))).toEqual([1, -1, 'none']);
    const effects = [-100, 100, 0].map((coefficient) => linesOf(squeeze(coefficient)).find((line) => line.includes('泡の割合は'))!);
    expect(effects.map((line) => /(増やし|減らし)ました。$|影響しません。$/.exec(line)?.[0])).toEqual(['増やしました。', '減らしました。', '影響しません。']);
  });

  it('係数 0 で流量を下げても、「流量で、熱出力が変わった」と書かない（3B-03）', () => {
    const at = stage(bwr(['core.void', 0]));
    at.control({ flow: 0.6 });
    // 流量を動かしている間は、反応度も熱の出入りも動かないが、「落ち着いている」とは書かない
    const kinds = Array.from({ length: 60 }, () => kindsOf(at.step(1))[0]);
    expect([kinds.indexOf('calm') > 45, kinds.at(-1)]).toEqual([true, 'calm']);
    const story = at.step(60);
    expect(topicOf(story, 'since')).toMatchObject({ lesson: null, differences: [{ key: 'void' }] });
    expect(linesOf(story).join('')).not.toContain('流量で');
  });

  it('正にした原子炉では、始まりに、仮の原子炉の断りと、しくみを書く（UI-23）', () => {
    const [positive, negative] = [stage(sample('bwr-void-1')).tell(), stage(sample('bwr-flow-1')).tell()];
    expect([kindsOf(positive), kindsOf(negative)]).toEqual([['positive', 'calm', 'planned'], ['calm', 'planned', 'guide']]);
    const [ja, en] = [linesOf(positive)[0]!, linesOf(positive, 'en')[0]!];
    expect([ja.includes('仮の原子炉'), ja.includes('吸われる分が減り'), en.includes('negative')]).toEqual([true, true, true]);
  });
});

describe('見どころ（UI-22、3B-03）', () => {
  /** 操作してから、落ち着いたと書くまで、1 分ずつ進める */
  const settled = (plant: BwrPlant, ...changes: readonly Parameters<ReturnType<typeof stage>['control']>[0][]): Story => {
    const at = stage(plant);
    for (const change of changes) {
      at.control(change);
      for (let count = 0; count < 30 && at.player.record.cause.kind !== 'initial'; count += 1) if (kindsOf(at.step(60))[0] === 'calm') break;
    }
    return at.tell();
  };
  const free = bwr(['start.autoScram', false]);
  const lessonOf = (story: Story) => topicOf(story, 'since').lesson;

  it('流量だけなら、流量。棒だけなら、棒。両方と、弁を手で決めたときは、書かない', () => {
    const told = [settled(free, { flow: 0.6 }), settled(free, { rod: 0.145 }), settled(free, { flow: 0.95, rod: 0.145 }), settled(free, { valve: 0.97 }), settled(free, { flow: 0.95 }, { flow: 1, rod: 0.145 }), settled(bwr(['core.void', -10], ['start.autoScram', false]), { valve: 1 }, { flow: 0.95 })];
    expect(told.map(lessonOf)).toEqual(['flow', 'rods', null, null, 'rods', null]);
    expect(linesOf(told[0]!)[1]).toMatch(/^制御棒は始めと同じ位置のまま、再循環の流量で、熱出力が変わりました。泡が減らした反応度を、燃料が冷えて打ち消しています。/);
    expect(linesOf(told[1]!)[1]).toMatch(/^始めと違うのは、制御棒の位置だけです。加圧水型と違い、/);
    told.forEach(readable);
  });

  it('熱出力が、書いた桁で始めと同じなら、書かない。燃料の係数が 0 で、打ち消し合いが無いときも、書かない', () => {
    const little = settled(free, { rod: 0.1498 });
    const alone = settled(bwr(['core.doppler', 0], ['start.autoScram', false]), { flow: 0.95 });
    expect([topicOf(little, 'since').differences.map(({ key }) => key), lessonOf(little)]).toEqual([['fuel', 'void'], null]);
    expect([topicOf(alone, 'since').differences[0]!.key, lessonOf(alone)]).toEqual(['power', null]);
  });

  it('係数が正なら、流量を下げると出力が上がり、燃料は温まって打ち消す', () => {
    const story = settled(bwr(['core.void', 100], ['start.autoScram', false]), { flow: 0.95 });
    expect([lessonOf(story), topicOf(story, 'since').differences[0]!.to > 1]).toEqual(['flow', true]);
    expect(linesOf(story)[1]).toContain('泡が増やした反応度を、燃料が温まって打ち消しています。');
  });

  it('逃がし弁が開いたまま落ち着いたら、出ていく熱に、逃がし弁の分も書く', () => {
    const story = settled(free, { valve: 0.97 });
    const { readings } = topicOf(story, 'calm');
    expect(readings.relief).toBeGreaterThan(100e6);
    expect(linesOf(story)[0]).toContain('出る熱の 3,348 MW と、出ていく熱（タービン 3,200 MW、逃がし弁 148 MW）が、釣り合っています。タービンに入った熱のうち、1,067 MW が電気に、2,133 MW が捨てる熱になります。');
    expect(linesOf(story, 'en')[0]).toContain('Of the heat going to the turbine, 1,067 MW becomes electricity and 2,133 MW is waste heat.');
    readable(story);
  });
});

describe('ボイド係数が正で、ずれが育っていくとき（3D-01・3F-01、P69）', () => {
  type Move = Parameters<ReturnType<typeof stage>['control']>[0];
  /** `moves` を 0.1 秒おきに行い、1 秒ずつ進めて、「落ち着いている」と書いた時刻と、そのときからの熱出力の動きを集める。書いたかは `end` 秒まで、熱出力の動きは、その 60 秒後まで見る（3S-02） */
  const follow = (coefficient: number, moves: readonly Move[], end: number) => {
    const at = stage(bwr(['core.void', coefficient]));
    for (const [i, move] of moves.entries()) {
      if (i > 0) at.step(0.1);
      at.control(move);
    }
    const power = (): number => inspect(at.player.plant as BwrPlant, at.player.record.state as StateOf<'bwr'>).power / 3e7;
    const calms: { readonly at: number; readonly power: number }[] = [];
    let drift = 0;
    while (at.seconds() < end + 60 && at.player.record.state.scram === null) {
      const story = at.step(1);
      for (const calm of calms) if (at.seconds() - calm.at <= 60) drift = Math.max(drift, Math.abs(power() - calm.power));
      if (at.seconds() <= end && kindsOf(story).includes('calm')) calms.push({ at: at.seconds(), power: power() });
    }
    return { times: calms.map((calm) => calm.at), drift, scram: at.player.record.state.scram };
  };
  const FLOW = [{ flow: 0.8 }, { flow: 1 }] as const;
  it.each([80, 90, 100])('係数 +%d では、スクラムまで、一度も「落ち着いている」と書かない', (coefficient) => {
    for (const [nudge, back] of [FLOW, [{ rod: 0.145 }, { rod: 0.15 }]] as const) {
      const { times, scram } = follow(coefficient, [nudge, back], 200);
      expect([times, scram?.reason]).toEqual([[], 'power']);
    }
  });
  it('係数 +60 では、弁が全開になって落ち着いた後だけ。+10 では、すぐに書く', () => {
    const [late, soon] = [follow(60, FLOW, 520), follow(10, FLOW, 60)];
    expect([late.times[0]! > 440, late.drift < 0.05, late.scram]).toEqual([true, true, null]);
    expect([soon.times[0]! < 20, soon.times.length > 40, soon.drift < 0.05]).toEqual([true, true, true]);
  });
  // 往復させると、10 秒後のずれは 0.003 pcm より小さい。それでも、育っていく
  it.each([
    ['弁', [{ valve: 1.01 }, { valve: 1 }, { valve: 0.99 }, { valve: 1 }, { valve: null }]],
    ['流量', [{ flow: 1.01 }, { flow: 1 }, { flow: 0.99 }, { flow: 1 }]],
  ] as const)('%s を、0.1 秒ごとに 1%% ずつ往復させた、小さいずれから育つときも、途中で書かない（3F-01）', (_, moves) => {
    for (const coefficient of [40, 60, 80, 100]) {
      const { times, drift, scram } = follow(coefficient, moves, 200);
      expect([coefficient, times.length > 0, drift < 0.05]).toEqual([coefficient, coefficient < 80, true]);
      if (coefficient === 100) expect(scram?.reason ?? null).toBe(moves.length === 5 ? 'power' : null);
    }
  });
  it('いまの反応度か、いまの増え方が 60 秒続いたときの反応度が、0.05 pcm 以上なら、数え直す。係数が 0 以下なら、数え直さない', () => {
    const since = (coefficient: number, offsets: readonly number[]): number | null => {
      const on = bwr(['core.void', coefficient]);
      const state = initialState(on);
      const readings = inspect(on, state);
      const digester = createDigester<'bwr'>(on, state, null);
      digester.tick({ ...readings, tick: 0, heat: 1 } as unknown as GlanceOf<'bwr'>);
      offsets.forEach((pcm, i) => digester.mark({ ...state, tick: i * 20 }, { ...readings, reactivity: { ...readings.reactivity, total: pcm / 1e5 } }));
      return digester.end()!.calm;
    };
    // いまの大きさ。減っていても、0.05 pcm より下がるまでは、数え始めない
    expect([since(10, [0.0499, 0.04, 0.03]), since(10, [0.06, 0.0501, 0.0499]), since(10, [-0.06, -0.0501, -0.0499]), since(10, [0.04, 0.0501]), since(10, [0.0501]), since(10, [0.0499])]).toEqual([0, 40, 40, null, null, 0]);
    // 増え方。0.1 秒で 1% 増えると、60 秒で 391 倍（1.01 の 600 乗）になる
    const limit = 0.05 / 1.01 ** 600;
    expect([since(10, [limit / 1.02, (limit / 1.02) * 1.01]), since(10, [limit * 1.02, limit * 1.02 * 1.01]), since(10, [limit * 1.02, limit * 1.02 * 1.01, limit]), since(10, [-limit * 1.02, -limit * 1.02 * 1.01, -limit])]).toEqual([0, null, 40, 40]);
    // 丸めの差くらいのずれは、増え方を見ない。0 から動き出したときは、見る
    expect([since(10, [1e-12, 9e-11]), since(10, [0, 1.1e-10]), since(10, [0, 0])]).toEqual([0, null, 0]);
    expect([since(0, [0.02, 0.01, 0.0101, 0.09]), since(-100, [0.001, 0.09])]).toEqual([0, 0]);
  });
});

describe('スクラムの棒（3D-02）', () => {
  it('動き始めるまで、入っている途中、入り切った後を、丸める前の値で書き分ける', () => {
    const at = stage(bwr());
    const rods = (story: Story): unknown[] => {
      const { rod, stage: phase } = topicOf(story, 'scram');
      return [phase, rod === 0.15, linesOf(story)[0]!.split('。')[1]];
    };
    expect(rods(at.control({ scram: true }))).toEqual(['waiting', true, 'これから、全部の制御棒が、下から入ります']);
    // 予定のスクラムを、いろいろな長さの区間で見る
    const seen = (length: 0.1 | 1 | 60, at = 1): unknown[] => {
      const one = stage(bwr(['schedule', [{ at, set: { scram: true } }]]));
      one.goTo(at);
      return rods(one.step(length));
    };
    expect([seen(0.1), seen(1), seen(60)]).toEqual([['waiting', true, 'これから、全部の制御棒が、下から入ります'], ['entering', false, '全部の制御棒が、下から入っている途中です'], ['entered', false, '全部の制御棒が、下から入り切りました']]);
    // 2.4 秒後は、挿入 96.5%。入り切るまで、途中と書く
    expect(seen(60, 57.6)).toEqual(['entering', false, '全部の制御棒が、下から入っている途中です']);
  });
});

describe('操作だけの記録', () => {
  const lines = (...changes: readonly Parameters<ReturnType<typeof stage>['control']>[0][]): readonly string[] => {
    const at = stage(bwr());
    let story = at.tell();
    for (const change of changes) story = at.control(change);
    readable(story);
    return linesOf(story);
  };
  it('まだ変わっていないものを書く。圧力の調整を切ったときは、いまの開きで止めたことを書く', () => {
    expect([lines({ flow: 0.6 }), lines({ valve: 1 }), lines({ valve: 1 }, { valve: 0.9 }), lines({ scram: true }), lines({ autoScram: false })]).toMatchInlineSnapshot(`
      [
        [
          "操作: 再循環の流量 100% → 60%。",
          "時間は進んでいないので、再循環の流量は、まだ変わっていません。",
        ],
        [
          "操作: 圧力の調整 入 → 切、タービンの弁 100%。",
          "タービンの弁を、いまの開き（100%）で止めました。",
        ],
        [
          "操作: タービンの弁 100% → 90%。",
          "時間は進んでいないので、タービンの弁の開きは、まだ変わっていません。",
        ],
        [
          "手動でスクラムしました。これから、全部の制御棒が、下から入ります。いまの位置は、挿入 15.0% です。",
          "時間は進んでいないので、棒の位置と反応度は、まだ変わっていません。",
        ],
        [
          "操作: 自動スクラム 入 → 切。",
          "条件を超えても、自動ではスクラムしません。",
        ],
      ]
    `);
  });
});

describe('組み立てた入力で、話題の選び方と順を調べる（3RB-03）', () => {
  const plant = sample('bwr-steady-1');
  const start = initialState<'bwr'>(plant) as StateOf<'bwr'>;
  const base = inspect<'bwr'>(plant, start);
  interface Given {
    /** 熱出力（定格の %）、圧力（MPa）、泡の割合（%）、水に伝わる熱と流量（定格の %） */
    readonly power?: number;
    readonly pressure?: number;
    readonly bubbles?: number;
    readonly heat?: number;
    readonly flow?: number;
    /** 反応度の内訳（pcm） */
    readonly rods?: number;
    readonly doppler?: number;
    readonly voids?: number;
  }
  const glance = (tick: number, { power = 100, pressure = 7.03, bubbles = 35, heat = 100, flow = 100, rods = 0, doppler = 0, voids = 0 }: Given): GlanceOf<'bwr'> => {
    const parts = { rods: rods * 1e-5, doppler: doppler * 1e-5, void: voids * 1e-5 };
    return { tick, power: power * 3e7, neutron: power / 100, reactivity: { ...parts, total: parts.rods + parts.doppler + parts.void }, fuel: 900, rod: 0.15, void: bubbles / 100, heat: heat / 100, flow: flow / 100, pressure: pressure * 1e6 };
  };
  const digestOf = (list: readonly Given[], isQuiet = false): Digest<'bwr'> => {
    const digester = createDigester<'bwr'>(plant, start, null);
    list.forEach((given, i) => {
      const tick = i * 2000;
      digester.tick(glance(tick, given));
      digester.mark({ ...start, tick }, isQuiet ? base : { ...base, fuelToWater: base.fuelToWater - 9e6 });
    });
    return digester.end() as Digest<'bwr'>;
  };
  interface Around {
    readonly events?: readonly EventOf<'bwr'>[];
    readonly before?: Partial<StateOf<'bwr'>>;
    readonly after?: Partial<StateOf<'bwr'>>;
    /** 炉心で出る蒸気から、出ていく蒸気を引いた熱（J） */
    readonly gain?: number;
    readonly relief?: number;
  }
  const FREED: Partial<StateOf<'bwr'>> = { controls: { ...start.controls, valve: 0.95 } };
  function tell(list: readonly Given[], { events = [], before = {}, after = before, gain = 0, relief = 0 }: Around = {}, isQuiet = false): Story {
    const energy = { fission: 1e10 + 5e7 + gain, decay: 0, turbine: 1e10 - relief, bypass: 0, relief, fuel: 5e7, steam: gain, water: 0, residual: 0 }; // 燃料が温まる分は、蒸気にならない
    const record = (position: number, state: Partial<StateOf<'bwr'>>, own: readonly EventOf<'bwr'>[]): HistoryRecord<'bwr'> => ({ position, cause: { kind: 'section' }, state: { ...start, ...state }, events: own, energy });
    const story = explain<'bwr'>({ plant, before: record(1, before, []), records: [record(2, { tick: (list.length - 1) * 2000, ...after }, events)], digest: digestOf(list, isQuiet) });
    readable(story);
    return story;
  }
  const scheduled: EventOf<'bwr'> = { kind: 'scheduled', tick: 0, change: { flow: 0.6 }, skipped: [] };
  const opened: EventOf<'bwr'> = { kind: 'relief-open', tick: 5 };
  const scram: EventOf<'bwr'> = { kind: 'scram', tick: 6, reason: 'high-pressure' };
  const end: EventOf<'bwr'> = { kind: 'range-end', tick: 7, reason: 'pressure' };
  const MOVED: readonly Given[] = [{}, { power: 101, bubbles: 34, voids: 5, pressure: 7.1, heat: 101 }];
  const scrammed: Partial<StateOf<'bwr'>> = { scram: { reason: 'high-pressure', tick: 6 }, controls: { ...start.controls, rod: 1 } };
  const over: Partial<StateOf<'bwr'>> = { pressure: 8.7e6 };

  it('先に書くものが 0 〜 4 つ。1 つまでなら「圧力と泡」と熱出力が両方入り、2 つなら「圧力と泡」、3 つからは先に書くものだけ', () => {
    expect([
      kindsOf(tell(MOVED)),
      kindsOf(tell(MOVED, { events: [scheduled] })),
      kindsOf(tell(MOVED, { events: [scheduled, opened] })),
      kindsOf(tell(MOVED, { events: [scheduled, opened, end], after: over })),
      kindsOf(tell(MOVED, { events: [scheduled, opened, scram, end], after: { ...scrammed, ...over } })),
    ]).toEqual([
      ['voids', 'power'],
      ['changed', 'voids', 'power'],
      ['relief', 'changed', 'voids'],
      ['end', 'relief', 'changed'],
      ['end', 'scram', 'relief'],
    ]);
  });

  it('まだ熱がたまるか減っていれば、終わりに書く。0.5 MW から', () => {
    // 燃料が 1 ℃ 熱いと、水に伝わる熱が、出る熱より多い
    const rate = (fuel: number): number => inspect<'bwr'>(plant, { ...start, fuel: start.fuel + fuel }).fuelToWater - base.power;
    const at = (megawatts: number): Story => tell([{}, {}], { after: { fuel: start.fuel + (megawatts * 1e6) / rate(1) } });
    expect([kindsOf(at(0.49)), kindsOf(at(0.51)), kindsOf(at(-0.51))]).toEqual([['power'], ['power', 'unsettled'], ['power', 'unsettled']]);
    expect(topicOf(at(3), 'unsettled').place).toBe('fuel');
  });

  it('入らなかったできごとは、「できごと」の行に出す', () => {
    const { others, omitted } = tell(MOVED, { events: [scheduled, opened, scram, end], after: { ...scrammed, ...over } });
    expect([others.map(({ what }) => what.kind), omitted]).toEqual([['scheduled'], 0]);
  });

  it('先に書くものが 2 つでも、圧力と泡に書くことが無ければ、熱出力', () => {
    expect(kindsOf(tell([{}, { power: 101, doppler: 5 }], { events: [scheduled, opened] }))).toEqual(['relief', 'changed', 'power']);
  });
  it('先に書くものが 2 つなら、反応度をいちばん動かしたのが泡でなくても、「圧力と泡」', () => {
    const list = [{}, { power: 101, rods: 5, bubbles: 36, voids: -1 }];
    expect([kindsOf(tell(list, { events: [scheduled] })), kindsOf(tell(list, { events: [scheduled, opened] }))]).toEqual([['changed', 'power', 'voids'], ['relief', 'changed', 'voids']]);
  });

  it('調整が働いている間に、圧力だけが動いたら、「圧力と泡」は出さない。切れていれば、出す', () => {
    const list = [{}, { pressure: 7.1 }];
    expect([kindsOf(tell(list)), kindsOf(tell(list, { before: FREED }))]).toEqual([['power'], ['power', 'voids']]);
  });

  it('切れていたのが、区間の途中までか、途中からでも、圧力を書く。初めに戻したなら、書かない', () => {
    const list = [{}, { pressure: 7.1 }];
    const has = (around: Around): boolean => kindsOf(tell(list, around)).includes('voids');
    const set = (valve: number | null, skipped: readonly 'valve'[] = []): EventOf<'bwr'> => ({ kind: 'scheduled', tick: 0, change: { valve }, skipped });
    expect([
      has({ before: FREED, after: scrammed, events: [scram] }), // スクラムで、調整に戻った
      has({ events: [set(0.95)], after: FREED }),
      has({ before: FREED, events: [set(null)], after: {} }),
      has({ before: scrammed, events: [set(0.95, ['valve'])], after: scrammed }), // スクラムの後なので、入れなかった
    ]).toEqual([true, true, false, false]);
  });

  it('手の操作で、調整へ戻してからの区間を、まとめて書くときも、書かない', () => {
    const at = stage(sample('bwr-valve-1'));
    at.goTo(20);
    const before = at.player.record;
    at.control({ valve: null });
    const control = at.player.record;
    at.step(1);
    const { player } = at;
    const told = (records: readonly [HistoryRecord<'bwr'>, ...HistoryRecord<'bwr'>[]], from: HistoryRecord<'bwr'>) => topicOf(explain<'bwr'>({ plant: player.plant, before: from, records, digest: player.digestOf(player.record) }), 'voids');
    expect([told([player.record], control).pressure, told([control, player.record], before).pressure]).toEqual([null, null]);
  });

  it('圧力のわけは、蒸気の出入りの差の向きが、圧力の向きと合うときだけ書く', () => {
    const pressureOf = (to: number, gain: number, relief = 0) => topicOf(tell([{}, { pressure: to }], { before: FREED, gain, relief }), 'voids').pressure;
    expect([pressureOf(7.1, 1e6)?.isGaining, pressureOf(7.1, -1e6)?.isGaining, pressureOf(6.9, -1e6)?.isGaining, pressureOf(6.9, 1e6)?.isGaining, pressureOf(6.9, -1e6, 1e3)?.isRelieving]).toEqual([true, null, false, null, true]);
    expect(linesOf(tell([{}, { pressure: 6.9 }], { before: FREED, gain: -1e6, relief: 1e3 }))[1]).toBe('炉心で出る蒸気が、弁と逃がし弁から出ていく蒸気より少なかったので、原子炉の圧力は 7.030 MPa から 6.900 MPa に下がりました。');
    expect(linesOf(tell([{}, { pressure: 7.1 }], { before: FREED, gain: -1e6 }))[1]).toBe('原子炉の圧力は 7.030 MPa から 7.100 MPa に上がりました。');
  });

  it('書いた桁で動いたかで決める（圧力は 0.001 MPa、泡は 0.01 ポイント、反応度は 0.1 pcm）', () => {
    const at = (to: Given) => tell([{ bubbles: 35.001 }, { bubbles: 35.001, ...to }], { before: FREED }).topics.find((topic) => topic.kind === 'voids');
    const bubbles = (to: Given) => at(to)?.bubbles?.reactivity;
    expect([at({ pressure: 7.0304 }), at({ pressure: 7.0306 })?.pressure !== null, at({ bubbles: 35.004 }), at({ bubbles: 35.006 })?.bubbles !== null]).toEqual([undefined, true, undefined, true]);
    expect([bubbles({ bubbles: 34, voids: 0.04 }), bubbles({ bubbles: 34, voids: 0.06 })]).toEqual([null, expect.closeTo(0.06e-5, 12)]);
  });

  it('圧力が泡を動かし、泡が熱出力を動かしたときだけ、泡がいちばんでなくても、「圧力と泡」を先にする', () => {
    const first = (to: Given): string | undefined => kindsOf(tell([{}, to], { before: FREED }))[0];
    const led = { power: 101, pressure: 7.1, bubbles: 34, voids: 5, doppler: -9 };
    expect([
      first(led), // 反応度は下がった。いちばん動かしたのはドップラー
      first({ ...led, bubbles: 36, voids: -5, doppler: 9 }), // 泡が圧力と同じ向き
      first({ ...led, bubbles: 36 }), // 係数が正で、泡が圧力と同じ向き
      first({ ...led, voids: -5, doppler: 9 }), // 泡の反応度が、熱出力と逆の向き
      first({ ...led, power: 100 }), // 熱出力が動いていない
      first({ ...led, pressure: 7.03 }), // 圧力が動いていない
      first({ power: 99, pressure: 6.9, bubbles: 36, voids: -5, doppler: 9 }), // 弁を開けたとき
    ]).toEqual(['voids', 'power', 'power', 'power', 'power', 'power', 'voids']);
  });

  it('山や谷があるとき、段落が 2 つ残れば 2 つに分け、1 つなら 1 つにまとめる', () => {
    const PEAK: readonly Given[] = [{}, { power: 105, rods: 3 }, { power: 102, rods: 1 }];
    const bent = PEAK.map((given, i) => ({ ...given, bubbles: 35 + i }));
    expect([kindsOf(tell(PEAK)), kindsOf(tell(PEAK, { events: [scheduled] })), kindsOf(tell(bent)), kindsOf(tell(bent, { events: [scheduled] })), kindsOf(tell(PEAK, { events: [scheduled, opened] }))]).toEqual([
      ['power', 'power'],
      ['changed', 'power', 'power'],
      ['power', 'power', 'voids'],
      ['changed', 'bend', 'voids'],
      ['relief', 'changed', 'bend'],
    ]);
    expect(linesOf(tell(bent, { events: [scheduled] }))[1]).toBe('途中（10 秒）で、熱出力は最大の 105.0% になりました。熱出力は、初めが 100.0%、終わりが 102.0% です。反応度は ±0.0 → +1.0 pcm です。');
  });

  it('スクラムした区間と、その後は、圧力と泡、止まった後の熱、蒸気の行き先。山があっても、分けない', () => {
    const PEAK: readonly Given[] = [{}, { power: 118, bubbles: 34 }, { power: 20, bubbles: 30 }];
    expect([kindsOf(tell(PEAK, { events: [scram], after: scrammed })), kindsOf(tell(PEAK, { before: scrammed })), kindsOf(tell([{}, {}], { before: scrammed }))]).toEqual([['scram', 'voids', 'heat'], ['voids', 'heat', 'steam'], ['heat', 'steam']]);
  });

  it('落ち着いていれば、それを先に書き、圧力と泡、始めとの違いを続ける', () => {
    expect([kindsOf(tell([{}, {}], {}, true)), kindsOf(tell([{}, { bubbles: 35.02 }], {}, true))]).toEqual([['calm'], ['calm', 'voids']]);
  });

  it('棒・流量・手で決めた弁の、どれか 1 つでも目標に着いていなければ、「落ち着いている」としない（3B-03）', () => {
    const isCounted = (state: Partial<StateOf<'bwr'>>): boolean => {
      const digester = createDigester<'bwr'>(plant, start, null);
      digester.tick(glance(0, {}));
      digester.mark({ ...start, ...state }, base);
      return digester.end()?.calm !== null;
    };
    const { controls } = start;
    expect([{}, { rod: 0.151 }, { flow: 0.999 }, { valve: 0.999, controls: { ...controls, valve: 1 } }, { valve: 0.999 }, { valve: 0.95, controls: { ...controls, valve: 0.95 } }].map(isCounted)).toEqual([true, false, false, false, true, true]);
  });

  /** 熱・流量・圧力だけを動かし、泡は、内訳の合計のとおりに動いたことにする */
  const long = (to: Given): readonly Given[] => Array.from({ length: 1400 }, () => to); // 遅れ（0.7 秒）の 10 倍
  const reasonsOf = (from: Given, to: Given) => topicOf(tell([{ bubbles: 35.45, ...from }, ...long({ ...from, ...to })]), 'voids').bubbles!.reasons.map(({ cause, way }): readonly [VoidCause, number] => [cause, way]);
  it('わけは、泡と同じ向きの、いちばん大きいもの。逆向きも 1 つ添える', () => {
    expect([reasonsOf({}, { flow: 60, bubbles: 44 }), reasonsOf({}, { flow: 60, heat: 90, bubbles: 42 }), reasonsOf({}, { heat: 110, pressure: 7.2, bubbles: 37 })]).toEqual([
      [['flow', -1]],
      [['flow', -1], ['heat', -1]],
      [['heat', 1], ['pressure', 1]],
    ]);
  });
  it('わけになった量が、書いた桁で動いていなければ、向きを書かない', () => {
    const [[cause, way]] = reasonsOf({ heat: 99.96 }, { heat: 100.04, bubbles: 35.47 }) as [readonly [VoidCause, number]];
    expect([cause, way]).toEqual(['heat', 0]);
  });
  it('遅れて出た分がいちばんなら、同じ向きの、残りのいちばん大きいものも添える', () => {
    const topics = tell([{ bubbles: 30 }, ...long({ bubbles: 35.45, heat: 101 })]);
    const { reasons } = topicOf(topics, 'voids').bubbles!;
    expect(reasons.map(({ cause }) => cause)).toEqual(['late', 'heat']);
    expect(linesOf(topics).join('')).toContain('少し前');
  });
});

describe('`Run` の間に、まとめて書く解説（5.9）', () => {
  it.each([1, 10, 100] as const)('%d 倍で、弁を絞ってからスクラムの後まで', (speed) => {
    const player = createPlayer<'bwr'>(sample('bwr-valve-1'));
    const teller = createTeller<'bwr'>(player);
    const act = (change: () => void): void => {
      change();
      teller.advance(0);
    };
    act(() => player.setSpeed(speed));
    act(() => player.setStopsAtEvents(false));
    act(() => player.run());
    const stories = new Set<Story>();
    while (player.record.state.tick < 50 * 200) {
      player.advance(1 / 60, () => true);
      teller.advance(1 / 60);
      stories.add(teller.story);
    }
    const all = [...stories];
    all.forEach(readable);
    // スクラムした区間は、スクラムと、圧力と泡、止まった後の熱。書いた区間は、つながっている
    const scrams = all.filter((story) => kindsOf(story).includes('scram'));
    expect(scrams.map((story) => kindsOf(story).filter((kind) => kind !== 'changed'))).toEqual([['scram', 'voids', ...(kindsOf(scrams[0]!).includes('changed') ? [] : ['heat'])]]);
    const sections = all.flatMap(({ headline }) => (headline.kind === 'section' ? [headline] : []));
    sections.slice(1).forEach(({ from }, i) => expect(from).toBe(sections[i]!.to));
  });
});

describe('共有 URL で開いた状態と、残っているいちばん古い記録', () => {
  it('前が分からないので、いまの値と、熱のたまる所だけを書く', () => {
    const at = stage(sample('bwr-flow-1'));
    at.goTo(20);
    const { state } = at.player.record;
    const story = stage(sample('bwr-flow-1'), state).tell();
    expect([story.headline.kind, kindsOf(story)]).toEqual(['opened', ['standing', 'unsettled']]);
    readable(story);
  });
  it('スクラムの後なら、止まった後の熱と、蒸気の行き先', () => {
    const at = stage(sample('bwr-valve-1'));
    at.goTo(60);
    const story = stage(sample('bwr-valve-1'), at.player.record.state).tell();
    expect(kindsOf(story)).toEqual(['heat', 'steam']);
    readable(story);
  });
});
