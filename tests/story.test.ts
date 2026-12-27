import { describe, expect, it } from 'vitest';
import { type ControlChange, initialState, inspect, type PlantEvent, type RangeEnd, type Readings, type ScramReason, type State } from '../src/engine';
import type { Destination, Drive, Happened, Headline, Leg, Mover, Pending, Reason, Story, Topic } from '../src/explain';
import { SAMPLES } from '../src/samples';
import { tellStory, type Text, TEXTS } from '../src/text';
import { plantOf } from './helpers';
import { readable } from './judge';

// 解説の文（UI-05・GEN-04・UI-07。設計書 5.9）。話題をじかに渡して、2 つの言語の文を比べる。
// 何を書くか（話題の選び方）は explain.test.ts で調べる。

const plant = plantOf(SAMPLES['rod-out-1']);
const start = initialState(plant);
const readings = inspect(plant, start);
const at = (change: Partial<State>): State => ({ ...start, ...change });
const section: Headline = { kind: 'section', from: 2000, to: 14_000, major: null };
const storyOf = (topics: readonly Topic[], headline: Headline = section, others: readonly Happened[] = [], omitted = 0): Story => ({ plant, headline, topics, others, omitted });
const happened = (what: Happened['what'], state = start): Happened => ({ what, before: start.controls, state });
const byHand = (tick: number, change: ControlChange): Happened => happened({ kind: 'control', tick, change });

const mover = (part: Mover['part'], change: number, from: number, to: number): Mover => ({ part, change, from, to });
const legOf = (reason: Reason, move: Leg['move'], power: Leg['power'], reactivity: Leg['reactivity'], moved: Mover | null = null): Leg => ({ reason, move, power, reactivity, mover: moved });
const alone = (leg: Leg): Topic => ({ kind: 'power', leg, extreme: null, half: null });
const RISE = legOf('sign', 1, [1, 1.0467], [0, 64.4e-5], mover('rods', 120e-5, 0.2, 0.17));
const FALL = legOf('still', -1, [1.0467, 1.01], [64.4e-5, 5.2e-5], mover('doppler', -40e-5, 923.15, 935.25));

const scram = (reason: ScramReason, value: number | null, dropped: number, isScheduled = false): Topic => ({ kind: 'scram', reason, isScheduled, value, dropped });
const cooling = (drive: Drive, flow: number, destinations: readonly Destination[], isFaint = false): Topic => ({ kind: 'cooling', drive, flow, destinations, isFaint });
const reactivity: Readings['reactivity'] = { ...readings.reactivity, total: 0, rods: 120.04e-5, doppler: -20e-5, moderator: -100e-5 };
const degrees = (celsius: number): number => celsius + 273.15;

/** すべての話題を、書き方の分かれ目ごとに並べたもの。右は、日本語の文 */
const TOPICS: readonly (readonly [Topic, string])[] = [
  ...(
    [
      ['prompt', '反応度が、即発臨界の 650 pcm に届きました。その先の出力の跳ね上がりは、炉心を 1 点とみなすこの計算では見せられないので、ここで終わります。'],
      ['boiling', '炉心の出口の水が、沸点の 344.8 ℃ に届きました。1 次系は水だけとして計算しているので、沸いた後は計算できず、ここで終わります。'],
      ['fuel', '燃料の平均の温度が、上限に決めた 1,500 ℃ に届きました。その先の燃料の様子は計算しないので、ここで終わります。'],
      ['pressure', '1 次系の圧力が、加圧器の安全弁が開く 15.50 MPa に届きました。安全弁の働きは計算していないので、ここで終わります。'],
      ['full', '加圧器の蒸気が、残り 21.4 m³ まで減りました。その先の圧力は、この計算では求められないので、ここで終わります。'],
      ['empty', '加圧器の水が、残り 24.6 m³ まで減りました。その先の圧力は、この計算では求められないので、ここで終わります。'],
    ] as const satisfies readonly (readonly [RangeEnd, string])[]
  ).map(([reason, text]) => [{ kind: 'end', reason, readings }, text] as const),
  [scram('manual', null, 0), '手動でスクラムしました。全部の制御棒が落ち始めたところです。'],
  [scram('manual', null, 0.2141, true), '予定の操作で、スクラムしました。制御棒は、反応度の効き目で 21.4% まで入りました。'],
  [scram('power', 1.1812, 1), '核分裂の出力（118.1%）が 118.0% を超えたので、自動スクラムが働きました。全部の制御棒が落ち切りました。'],
  [scram('low-flow', 0.8999, 0), '1 次系の流量が 90.0% を下回ったので、自動スクラムが働きました。全部の制御棒が落ち始めたところです。'],
  [scram('high-pressure', 16.56e6, 0.9996), '1 次系の圧力（16.56 MPa）が 16.55 MPa を超えたので、自動スクラムが働きました。全部の制御棒が落ち切りました。'],
  [scram('low-pressure', 12.958e6, 0.5), '1 次系の圧力が 12.96 MPa を下回ったので、自動スクラムが働きました。制御棒は、反応度の効き目で 50.0% まで入りました。'],
  [{ kind: 'relief', opened: 1, closed: 0, isOpen: true }, '1 次系の圧力が 16.20 MPa に届いて、逃がし弁が開きました。蒸気を逃がして圧力を下げ、16.06 MPa で閉じます。'],
  [{ kind: 'relief', opened: 0, closed: 1, isOpen: false }, '1 次系の圧力が 16.06 MPa まで下がって、逃がし弁が閉じました。'],
  [{ kind: 'relief', opened: 1, closed: 1, isOpen: false }, '1 次系の圧力が 16.20 MPa に届いて逃がし弁が開き、16.06 MPa まで下がって閉じました。'],
  [{ kind: 'relief', opened: 1, closed: 1, isOpen: true }, '逃がし弁は 16.06 MPa で閉じましたが、圧力がまた 16.20 MPa に届いて開きました。'],
  [{ kind: 'relief', opened: 4, closed: 3, isOpen: true }, '逃がし弁が 4 回開きました。圧力が 16.20 MPa に届くと開き、16.06 MPa まで下がると閉じます。いまは開いています。'],
  [{ kind: 'relief', opened: 1, closed: 2, isOpen: false }, '逃がし弁が 1 回開きました。圧力が 16.20 MPa に届くと開き、16.06 MPa まで下がると閉じます。いまは閉じています。'],
  [{ kind: 'changed', changes: [byHand(2000, { rod: 0.17 }), happened({ kind: 'scheduled', tick: 2500, change: { load: 0.9, rod: 0.1 }, skipped: ['rod'] })], isIdle: true }, '10 秒に操作: 制御棒 20% → 17%、12.5 秒に予定の操作: 制御棒 10%、負荷 100% → 90%（スクラムの後なので、制御棒は入れていません）。スクラムの後はタービンが止まっているので、負荷は効きません。'],
  [{ kind: 'pending', what: ['rods'] }, '時間は進んでいないので、棒の位置と反応度は、まだ変わっていません。'],
  [{ kind: 'pending', what: ['load', 'flow'] }, '時間は進んでいないので、タービンの負荷と、1 次系の流量は、まだ変わっていません。'],
  [{ kind: 'auto-scram', isOn: true }, '条件を超えたら、自動でスクラムします。'],
  [{ kind: 'auto-scram', isOn: false }, '条件を超えても、自動ではスクラムしません。'],
  [{ kind: 'heat', power: 236e6, share: 0.0787, fission: 58e6, decay: 178e6 }, '熱出力は 236 MW（定格の 7.9%）です。内訳は、核分裂が 58 MW、崩壊熱が 178 MW です。'],
  [{ kind: 'heat', power: 40e6, share: 0.0133, fission: null, decay: 39e6 }, '核分裂はほぼ止まっていますが、崩壊熱が 39 MW（定格の 1.3%）出続けています。'],
  [{ kind: 'heat', power: 58e6, share: 0.0193, fission: 58e6, decay: null }, '熱出力は 58 MW（定格の 1.9%）で、すべて核分裂の熱です。崩壊熱は、無しにしてあります。'],
  [{ kind: 'heat', power: 0, share: 0, fission: null, decay: null }, '核分裂はほぼ止まり、熱出力は 0 MW です。崩壊熱は、無しにしてあります。'],
  [cooling('pump', 1, [{ place: 'dump', heat: 150e6 }, { place: 'fuel', heat: -90e6 }, { place: 'turbine', heat: 60e6 }]), 'ポンプが、水を回し続けています（流量 100.0%）。いまの熱の行き先は、2 次系の弁 150 MW、タービン 60 MW です。燃料にたまっていた熱が 90 MW 出ています。'],
  [cooling('coasting', 0.3, [{ place: 'steamSide', heat: 80e6 }, { place: 'water', heat: 20e6 }, { place: 'fuel', heat: 5e6 }]), 'ポンプは止まりましたが、水はまだ勢いで流れています（流量 30.0%）。いまの熱の行き先は、2 次側にたまる 80 MW、1 次系の水にたまる 20 MW、燃料にたまる 5 MW です。'],
  [cooling('natural', 0.031, [{ place: 'water', heat: -0.44e6 }], true), 'ポンプは止まったままです。温まった水が浮く力で、定格の 3.1% の流れが続いています（自然循環）。1 次系の水にたまっていた熱が 0.4 MW 出ています。'],
  [cooling('faint', 0.0001, [], true), 'ポンプは止まったままで、水はほとんど流れていません（流量 0.1% 未満）。熱の動きは、ごくわずか（0.1 MW 未満）です。'],
  [alone(RISE), '反応度が正（±0.0 → +64.4 pcm）なので、熱出力は 100.0% から 104.7% に上がりました。反応度を増やしたのは、主に制御棒（+120.0 pcm）です。制御棒が 20.0% から 17.0% に動きました。'],
  [alone(legOf('sign', -1, [1.01, 1], [-3e-5, -3.01e-5], mover('moderator', -0.4e-5, degrees(308), degrees(308.02)))), '反応度が負（−3.0 pcm）なので、熱出力は 101.0% から 100.0% に下がりました。反応度を減らしたのは、主に減速材（−0.4 pcm）です。'],
  [alone(FALL), '反応度はまだ正ですが、+64.4 から +5.2 pcm に減ったので、熱出力は 104.7% から 101.0% に下がりました。反応度を減らしたのは、主にドップラー（−40.0 pcm）です。燃料が 650.0 ℃ から 662.1 ℃ に温まりました。'],
  [alone(legOf('still', 1, [0.9, 0.91], [-20e-5, -3e-5], mover('doppler', 9e-5, degrees(650), degrees(640)))), '反応度はまだ負ですが、−20.0 から −3.0 pcm に増えたので、熱出力は 90.0% から 91.0% に上がりました。反応度を増やしたのは、主にドップラー（+9.0 pcm）です。燃料が 650.0 ℃ から 640.0 ℃ に冷えました。'],
  [alone(legOf('through', 1, [0.9, 0.95], [-5e-5, 5e-5], mover('moderator', 9e-5, degrees(310), degrees(308)))), '反応度が −5.0 から +5.0 pcm に増えたので、熱出力は 90.0% から 95.0% に上がりました。反応度を増やしたのは、主に減速材（+9.0 pcm）です。1 次系の水が 310.0 ℃ から 308.0 ℃ に冷えました。'],
  [alone(legOf('through', -1, [0.95, 0.9], [5e-5, -5e-5], mover('moderator', -9e-5, degrees(308), degrees(310)))), '反応度が +5.0 から −5.0 pcm に減ったので、熱出力は 95.0% から 90.0% に下がりました。反応度を減らしたのは、主に減速材（−9.0 pcm）です。1 次系の水が 308.0 ℃ から 310.0 ℃ に温まりました。'],
  [alone(legOf('same', 0, [1, 1.0001], [0, -0.3e-5])), '熱出力は 100.0% のままです。反応度は ±0.0 → −0.3 pcm です。'],
  [alone(legOf('facts', 1, [1, 1.02], [3e-5, 3e-5])), '熱出力は、初めが 100.0%、終わりが 102.0% です。反応度は +3.0 pcm です。'],
  [{ kind: 'power', leg: RISE, extreme: { kind: 'peak', tick: 3140, power: 1.0467 }, half: 'before' }, '途中（15.7 秒）で、熱出力は最大の 104.7% になりました。そこまでは、反応度が正（±0.0 → +64.4 pcm）なので、熱出力は 100.0% から 104.7% に上がりました。反応度を増やしたのは、主に制御棒（+120.0 pcm）です。制御棒が 20.0% から 17.0% に動きました。'],
  [{ kind: 'power', leg: legOf('facts', 0, [0.9, 0.9], [0, 0]), extreme: { kind: 'trough', tick: 12_100, power: 0.9 }, half: 'before' }, '途中（1 分 0.5 秒）で、熱出力は最小の 90.0% になりました。そこまでは、熱出力は、初めが 90.0%、終わりが 90.0% です。反応度は ±0.0 pcm です。'],
  [{ kind: 'power', leg: legOf('same', 0, [1, 1], [0, 0]), extreme: { kind: 'peak', tick: 3140, power: 1.0467 }, half: 'after' }, 'その後は、熱出力は 100.0% のままです。反応度は ±0.0 pcm です。'],
  [{ kind: 'calm', readings, share: 1 }, '落ち着いています。熱出力は 100.0%、反応度は ±0.0 pcm です。出る熱の 3,000 MW と、タービンが使う熱の 3,000 MW が、釣り合っています。そのうち 1,000 MW が電気に、2,000 MW が捨てる熱になります。'],
  [{ kind: 'calm', readings: { ...readings, power: 2000e6, turbine: 1500e6, dump: 500e6, electric: 500e6 }, share: 2 / 3 }, '落ち着いています。熱出力は 66.7%、反応度は ±0.0 pcm です。出る熱の 2,000 MW と、出ていく熱（タービン 1,500 MW、2 次系の弁 500 MW）が、釣り合っています。そのうち 500 MW が電気に、1,500 MW が捨てる熱になります。'],
  [{ kind: 'since', differences: [{ key: 'fuel', from: degrees(650), to: degrees(655) }, { key: 'water', from: degrees(308), to: degrees(313.2) }], power: 1, reactivity, lesson: 'rods' }, '制御棒を動かしましたが、負荷が同じなので、熱出力は始めと同じ 100.0% です。変わったのは温度です。始めと比べて、燃料は 650.0 ℃ から 655.0 ℃、1 次系の水は 308.0 ℃ から 313.2 ℃ に変わりました。反応度は、制御棒 +120.0、ドップラー −20.0、減速材 −100.0 pcm が打ち消し合っています。'],
  [{ kind: 'since', differences: [{ key: 'power', from: 1, to: 0.9 }], power: 0.9, reactivity: { ...reactivity, rods: 0, doppler: 0, moderator: 0 }, lesson: 'load' }, '制御棒の位置は始めと同じですが、熱出力は、負荷に見合う大きさに変わりました。始めと比べて、熱出力は 100.0% から 90.0% に変わりました。'],
  [{ kind: 'since', differences: [{ key: 'power', from: 1, to: 0.9 }], power: 0.9, reactivity: { ...reactivity, rods: 0, doppler: 0, moderator: 0 }, lesson: null }, '始めと比べて、熱出力は 100.0% から 90.0% に変わりました。'],
  [{ kind: 'unsettled', place: 'steamSide', rate: 18.23e6 }, 'まだ落ち着いていません。2 次側に、毎秒 18.2 MJ の熱がたまっています。'],
  [{ kind: 'unsettled', place: 'fuel', rate: -0.6e6 }, 'まだ落ち着いていません。燃料にたまっていた熱が、毎秒 0.6 MJ ずつ減っています。'],
  [{ kind: 'unsettled', place: 'water', rate: 1e6 }, 'まだ落ち着いていません。1 次系の水に、毎秒 1.0 MJ の熱がたまっています。'],
  [{ kind: 'standing', power: 1.0467, reactivity: -0.04e-5 }, '熱出力は 104.7%、反応度は ±0.0 pcm です。'],
  [{ kind: 'planned', next: happened({ kind: 'scheduled', tick: 2000, change: { load: 0.9 }, skipped: [] }) }, '10 秒に、予定の操作が入ります（負荷 100% → 90%）。'],
  [{ kind: 'guide' }, '「Step ▶」で 1 区間ずつ、「▶ Run」で続けて進みます。'],
];

const HEADLINES: readonly (readonly [Headline, ja: string, en: string])[] = [
  [{ kind: 'start', tick: 0 }, '始まり（0 秒）', 'Start (0 s)'],
  [{ kind: 'opened', tick: 14_000 }, '共有 URL で開いた状態（1 分 10 秒）', 'Opened from a shared URL (1 min 10 s)'],
  [{ kind: 'oldest', tick: 2000 }, '残っている、いちばん古い記録（10 秒）', 'Oldest record kept (10 s)'],
  [{ kind: 'control', tick: 2000 }, '10 秒で操作', 'Operation at 10 s'],
  [section, '10 秒 → 1 分 10 秒', '10 s → 1 min 10 s'],
  [{ ...section, major: { kind: 'relief-open', tick: 3000 } }, '逃がし弁が開いた（10 秒 → 1 分 10 秒）', 'The relief valve opened (10 s → 1 min 10 s)'],
];

const OTHERS: readonly PlantEvent[] = [
  { kind: 'rod-arrived', tick: 2570 },
  { kind: 'relief-open', tick: 2600 },
  { kind: 'scram', tick: 2700, reason: 'low-flow' },
];

describe('解説の文（UI-05、設計書 5.9）', () => {
  it.each(TOPICS.map(([topic, text]) => [`${topic.kind}: ${text.slice(0, 24)}`, topic, text] as const))('%s', (_, topic, text) => {
    const story = storyOf([topic]);
    expect(tellStory(story, TEXTS.ja).topics).toEqual([text]);
    readable(story);
  });

  it('見出し', () => {
    for (const [headline, ja, en] of HEADLINES) {
      const story = storyOf([], headline);
      expect([tellStory(story, TEXTS.ja).headline, tellStory(story, TEXTS.en).headline]).toEqual([ja, en]);
      readable(story);
    }
  });

  it('操作だけの記録では、時刻を見出しにだけ書く', () => {
    const story = storyOf([{ kind: 'changed', changes: [byHand(2000, { pump: false })], isIdle: false }], { kind: 'control', tick: 2000 });
    expect(tellStory(story, TEXTS.ja).topics).toEqual(['操作: ポンプ 入 → 切。']);
    readable(story);
  });

  it('できごとの行には、時刻とそのときの値を書き、並べ切れなかった数を添える', () => {
    const others = OTHERS.map((what) => happened(what, at({ flow: 0.88, pressure: 16.21e6 })));
    const few = storyOf([], section, others.slice(0, 1));
    expect([tellStory(storyOf([]), TEXTS.ja).events, tellStory(few, TEXTS.ja).events]).toEqual([null, 'できごと: 12.85 秒に制御棒が目標に着いた（20%）']);
    const many = storyOf([], section, others, 1234);
    expect(tellStory(many, TEXTS.ja).events).toBe('できごと: 12.85 秒に制御棒が目標に着いた（20%）、13 秒に逃がし弁が開いた（16.21 MPa）、13.5 秒にスクラム: 流量が低すぎる（流量 88.0%）、その前に 1,234 件');
    for (const story of [few, many]) readable(story);
  });
});

describe('解説の辞書（UI-05・GEN-04）', () => {
  /** 使った文の場所を覚える、辞書の写し */
  const watched = (value: unknown, seen: Set<string>, where = 'story'): unknown => {
    if (typeof value === 'function') return (...values: unknown[]): unknown => (seen.add(where), (value as (...all: unknown[]) => unknown)(...values));
    if (typeof value !== 'object' || value === null) return value;
    return Object.defineProperties({}, Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, { enumerable: true, get: () => (typeof inner === 'string' && seen.add(`${where}.${key}`), watched(inner, seen, `${where}.${key}`)) }])));
  };
  const placesOf = (value: unknown, where = 'story'): string[] => (typeof value === 'object' && value !== null ? Object.entries(value).flatMap(([key, inner]) => placesOf(inner, `${where}.${key}`)) : [where]);

  it.each(Object.entries(TEXTS))('%s: 上の例で、どの文も 1 度は使う。使わない文は無い', (_, text) => {
    const seen = new Set(['story.title', 'story.working']); // 欄の名前と、計算中の表示は、画面が使う
    const spy: Text = { ...text, story: watched(text.story, seen) as Text['story'] };
    const stories = [...TOPICS.map(([topic]) => storyOf([topic])), ...HEADLINES.map(([headline]) => storyOf([], headline)), storyOf([], section, OTHERS.map((what) => happened(what)))];
    for (const story of stories) expect(tellStory(story, spy)).toEqual(tellStory(story, text));
    expect([...seen].sort()).toEqual(placesOf(text.story).sort());
  });

  it('値の書き方の分かれ目（操作の後に変わっていないもの）', () => {
    const wordsOf = (what: readonly Pending[]): readonly string[] => tellStory(storyOf([{ kind: 'pending', what }]), TEXTS.en).topics;
    expect([wordsOf(['rods']), wordsOf(['load']), wordsOf(['load', 'flow'])]).toEqual([
      ['No time has passed, so the rod position and the reactivity have not changed yet.'],
      ['No time has passed, so the turbine load has not changed yet.'],
      ['No time has passed, so the turbine load and the primary flow have not changed yet.'],
    ]);
  });
});
