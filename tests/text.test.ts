import { describe, expect, it } from 'vitest';
import { initialState, type PlantEvent, type RangeEnd, type ScramReason, type Stop } from '../src/engine/pwr-only';
import { SAMPLES } from '../src/samples';
import { changeText, eventText, isLanguage, languageFor, stopText, TEXTS } from '../src/text';
import { barPcm, celsius, clock, concentration, difference, fixed, knobPercent, megajoules, megawatts, percent, pressure, reactivity, shortClock, signed } from '../src/text/format';
import { plantOf, standard } from './helpers';
import type { Around } from './pwr';

// 数値の書き方と、できごとの文（UI-05・07、GEN-04。設計書 5.9・5.10）

describe('数値の書き方（UI-07）', () => {
  it('負の数は「−」で書き、書いた桁で 0 なら、符号を付けない', () => {
    expect([fixed(1234.56, 1), fixed(-1234.56, 1), fixed(-0.04, 1), fixed(-0, 0), fixed(0.05, 1)]).toEqual(['1,234.6', '−1,234.6', '0.0', '0', '0.1']);
    expect([signed(1.24, 1), signed(-1.24, 1), signed(0.04, 1), signed(-0.04, 1), signed(0, 1)]).toEqual(['+1.2', '−1.2', '±0.0', '±0.0', '±0.0']);
  });

  it('SI 単位から換算して、単位を付ける', () => {
    expect([megawatts(3e9), megawatts(203.4e6), celsius(581.15, 1), celsius(923.15, 0), difference(18.84, 1), pressure(15.5e6), reactivity(-0.03684), reactivity(0.0001), percent(1.0466, 1)]).toEqual(['3,000', '203', '308.0 ℃', '650 ℃', '18.8 ℃', '15.50 MPa', '−3,684.0 pcm', '+10.0 pcm', '104.7%']);
  });

  it('出入りした熱は、並べて書く中でいちばん大きいもので、桁をそろえる', () => {
    expect([[1.5e6, 1.5e6], [-3e8, 3e8], [2e6, 3e8], [1.8e12, 1.8e12], [-4e5, 1.8e12], [0, 1e6]].map(([joules, largest]) => megajoules(joules!, largest!))).toEqual(['+1.50 MJ', '−300.0 MJ', '+2.0 MJ', '+1,800,000 MJ', '±0 MJ', '±0.00 MJ']);
  });

  it('操作の値は、いらない小数を書かない', () => {
    expect([0.17, 0.175, 1, 1.1, 0, 0.29, 0.1234, 0.07 * 1.1].map(knobPercent)).toEqual(['17%', '17.5%', '100%', '110%', '0%', '29%', '12.34%', '7.7%']);
  });

  it('ホウ素の濃度は小数 1 桁までで、整数なら整数で書く。反応度の図の数は、10,000 pcm 以上なら小数を書かない（P39）', () => {
    expect([10, 799.96, 799.94, 1500, 800.04, 1.5].map(concentration)).toEqual(['10', '800', '799.9', '1,500', '800', '1.5']);
    expect([-0.0999994, 0.0999996, -0.1, -0.1592406, 0.0008, 0].map(barPcm)).toEqual(['−9,999.9', '+10,000', '−10,000', '−15,924', '+80.0', '±0.0']);
  });
});

describe('時刻の書き方（UI-01）', () => {
  const ja = TEXTS.ja.time;
  it('「10 分 0 秒」「1 時間 0 分 0 秒」の形。秒の小数は、要る桁だけ', () => {
    expect([0, 0.1, 11.13, 59.999, 60, 600, 3600, 5200.5, 1_202_399].map((seconds) => clock(seconds, ja))).toEqual(['0 秒', '0.1 秒', '11.13 秒', '1 分 0 秒', '1 分 0 秒', '10 分 0 秒', '1 時間 0 分 0 秒', '1 時間 26 分 40.5 秒', '333 時間 59 分 59 秒']);
    expect(clock(4000, TEXTS.en.time)).toBe('1 h 6 min 40 s');
  });
  it('動いている間は、桁をそろえて切り捨てる。先の時刻を書かない', () => {
    expect([clock(59.99, ja, 1), clock(12, ja, 1), clock(12.99, ja, 0), clock(0.3, ja, 1), clock(3600, ja, 0)]).toEqual(['59.9 秒', '12.0 秒', '12 秒', '0.3 秒', '1 時間 0 分 0 秒']);
    // 刻みから割り戻した時刻の端数で、1 つ前の桁にならない
    for (let tenth = 0; tenth < 6000; tenth += 1) expect(clock((tenth * 20) / 200, ja, 1).endsWith(`.${tenth % 10} 秒`)).toBe(true);
  });
  it('短い時刻', () => {
    expect([0, 59, 60, 3599, 3600, 5200].map(shortClock)).toEqual(['0:00', '0:59', '1:00', '59:59', '1:00:00', '1:26:40']);
  });
  it('短い時刻の端数は切り上げる。残っていない記録の時刻を書かない（1E-06）', () => {
    expect([0.005, 0.1, 59, 59.005, 59.9, 3599.5, 11.13].map(shortClock)).toEqual(['0:01', '0:01', '0:59', '1:00', '1:00', '1:00:00', '0:12']);
    // 刻みを秒に直した丸めでは、1 秒増えない
    for (let tick = 0; tick < 2_000_000; tick += 200 * 37) expect(shortClock(tick * (1 / 200))).toBe(shortClock(tick / 200));
  });
});

describe('2 つの言語（UI-05、GEN-04）', () => {
  it('ブラウザーの言語から、初めの言語を決める', () => {
    expect(['ja', 'ja-JP', 'JA', 'en-US', 'fr', 'jam', ''].map(languageFor)).toEqual(['ja', 'ja', 'ja', 'en', 'en', 'en', 'en']);
    expect([isLanguage('ja'), isLanguage('fr'), isLanguage(null), isLanguage('toString')]).toEqual([true, false, false, false]);
  });

  /** 文を、すべて集める。関数には、目印の文字を渡す */
  const texts = (value: unknown, at = ''): (readonly [string, string])[] => {
    if (typeof value === 'string') return [[at, value]];
    if (typeof value === 'function') return [[at, (value as (...marks: string[]) => string)('〈1〉', '〈2〉', '〈3〉')]];
    return Object.entries(value as object).flatMap(([key, inner]) => texts(inner, `${at}.${key}`));
  };
  it('同じ場所に、空でない文がある。英語の文に日本語が残らず、渡した値を捨てない', () => {
    // 解説の文は、値の組や並びを受け取るので、story.test.ts と bwr/tell.test.ts と startup-tell.test.ts と auto-tell.test.ts で調べる。文の間（gap）は、日本語では空でよい
    const [ja, en] = [TEXTS.ja, TEXTS.en].map((all) => texts({ ...all, story: {}, rodStory: {}, bwr: { ...all.bwr, story: {} }, startup: { ...all.startup, story: {} }, gap: '-' })) as [ReturnType<typeof texts>, ReturnType<typeof texts>];
    expect(en.map(([at]) => at)).toEqual(ja.map(([at]) => at));
    ja.forEach(([at, text], i) => {
      const [, other] = en[i]!;
      for (const written of [text, other]) expect(written.trim(), at).not.toBe('');
      expect(other, at).not.toMatch(/[ぁ-んァ-ヶ一-龠。、]/);
      const marks = (written: string): string => (written.match(/〈\d〉/g) ?? []).sort().join();
      expect(marks(other), at).toBe(marks(text));
    });
  });

  const EVENTS: readonly PlantEvent[] = [
    { kind: 'scheduled', tick: 0, change: { rod: 0.175, load: 0.9, pump: false, pumpSpeed: 0.95, autoScram: true }, skipped: [] },
    { kind: 'scheduled', tick: 0, change: { rod: 0.17, load: 0.5 }, skipped: ['rod'] },
    { kind: 'rod-arrived', tick: 0 },
    { kind: 'relief-open', tick: 0 },
    { kind: 'relief-close', tick: 0 },
    { kind: 'scram', tick: 0, reason: 'low-flow' },
    { kind: 'range-end', tick: 0, reason: 'boiling' },
  ];
  it('できごとの文', () => {
    expect(EVENTS.map((event) => eventText('pwr', event, TEXTS.ja))).toEqual([
      '予定の操作: 制御棒 17.5%、負荷 90%、ポンプ 切、ポンプの回転 95%、自動スクラム 入',
      '予定の操作: 制御棒 17%、負荷 50%（スクラムの後なので、制御棒の操作は、行っていません）',
      '制御棒が目標に着いた',
      '逃がし弁が開いた',
      '逃がし弁が閉じた',
      'スクラム: 流量が低すぎる',
      '計算の範囲の端: 炉心の出口の水が、沸点に届いた',
    ]);
    expect(eventText('pwr', EVENTS[1]!, TEXTS.en)).toBe('Scheduled operation: Rods 17%, Load 50% (not applied after the scram: Rods)');
  });

  it('前の値があれば、「前 → 後」の形で書く。変わらない値には、矢印を書かない（UI-08、Q11）', () => {
    const before = { rod: 0.2, load: 1, pump: true, pumpSpeed: 1, autoScram: true };
    const change = { rod: 0.17, load: 1, pump: false, pumpSpeed: 0.95, autoScram: false } as const;
    expect(changeText('pwr', change, TEXTS.ja, before)).toBe('制御棒 20% → 17%、負荷 100%、ポンプ 入 → 切、ポンプの回転 100% → 95%、自動スクラム 入 → 切');
    expect(changeText('pwr', change, TEXTS.en, before)).toBe('Rods 20% → 17%, Load 100%, Pump on → off, Pump speed 100% → 95%, Auto scram on → off');
    expect(changeText('pwr', { scram: true }, TEXTS.ja, before)).toBe('スクラム');
  });

  it('できごとに、そのときの値を添える。入れなかった操作は、変わったように書かない', () => {
    const plant = plantOf(standard());
    const state = { ...initialState(plant), neutron: 1.18, flow: 0.9, pressure: 16.5e6 };
    const around: Around = { plant, before: { ...state.controls, load: 0.9 }, state };
    const scram = (reason: ScramReason): string => eventText('pwr', { kind: 'scram', tick: 0, reason }, TEXTS.ja, around);
    expect((['power', 'high-pressure', 'low-pressure', 'low-flow', 'manual'] as const).map(scram)).toEqual(['スクラム: 核分裂の出力が高すぎる（核分裂 118.0%）', 'スクラム: 圧力が高すぎる（16.50 MPa）', 'スクラム: 圧力が低すぎる（16.50 MPa）', 'スクラム: 流量が低すぎる（流量 90.0%）', 'スクラム: 手動']);
    expect(EVENTS.slice(1).map((event) => eventText('pwr', event, TEXTS.ja, around))).toEqual([
      '予定の操作: 制御棒 17%、負荷 90% → 50%（スクラムの後なので、制御棒の操作は、行っていません）',
      '制御棒が目標に着いた（20%）',
      '逃がし弁が開いた（16.50 MPa）',
      '逃がし弁が閉じた（16.06 MPa）',
      'スクラム: 流量が低すぎる（流量 90.0%）',
      '計算の範囲の端: 炉心の出口の水が、沸点に届いた',
    ]);
  });

  it('止まったわけの文。大きなできごとなら、できごとの一覧に任せる', () => {
    const stops: readonly Stop[] = [
      { kind: 'event' },
      { kind: 'scheduled' },
      { kind: 'mark' },
      { kind: 'latest' },
      { kind: 'interrupted' },
      ...(['prompt', 'boiling', 'fuel', 'pressure', 'full', 'empty'] satisfies RangeEnd[]).map((reason) => ({ kind: 'at-end', reason }) as const),
      { kind: 'cannot-compute', reason: 'neutron' },
      { kind: 'cannot-compute', reason: 'not-finite' },
    ];
    for (const text of [TEXTS.ja, TEXTS.en]) {
      const written = stops.map((stop) => stopText(stop, text, { type: 'pwr', slow: null }));
      expect(written[0]).toBeNull();
      expect(new Set(written).size).toBe(stops.length);
      // 計算する実験では、目盛りの間隔だけが違う（P31）
      const slow = stops.map((stop) => stopText(stop, text, plantOf(SAMPLES['xenon-pit-1'])));
      expect(slow.filter((each, i) => each !== written[i])).toEqual([text.stops.slowMark]);
      expect([written[2], slow[2]].map((each) => each!.includes('24'))).toEqual([false, true]);
      const reasons = (['power', 'high-pressure', 'low-pressure', 'low-flow', 'manual'] satisfies ScramReason[]).map((reason) => eventText('pwr', { kind: 'scram', tick: 0, reason }, text));
      expect(new Set(reasons).size).toBe(5);
    }
  });
});
