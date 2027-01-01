// 沸騰水型の、できごと・操作・標準と違う値の文（UI-05・07・08・10・23、GEN-04・07。設計書 7.8）
import { describe, expect, it } from 'vitest';
import { type ChangeOf, type EventOf, initialState, inspect, type RangeEndOf, type StateOf, type Stop } from '../../src/engine';
import type { ScramReason } from '../../src/engine/bwr/state';
import { SAMPLES } from '../../src/samples';
import { changesFrom, plantOf, settingsOf, standardControls } from '../../src/share/experiment';
import { changeText, controlName, differenceText, eventText, type Language, stopText, TEXTS } from '../../src/text';
import { pressure } from '../../src/text/format';
import { COEFFICIENT_UNITS, rangeOf, readNumber, settingText, writeNumber } from '../../src/text/settings';
import { bwr } from './helpers';

type State = StateOf<'bwr'>;
const { ja, en } = TEXTS;
const steady = plantOf('bwr-steady-1');
const start = initialState(steady) as State;
const before = start.controls;

describe('操作の文（UI-08・UI-21）', () => {
  const written = (change: ChangeOf<'bwr'>, from: Partial<State['controls']> = before, text = ja): string => changeText('bwr', change, text, from);
  it('制御棒と流量は、「前 → 後」', () => {
    expect(written({ rod: 0.145, flow: 0.6, autoScram: false })).toBe('制御棒 15% → 14.5%、再循環の流量 100% → 60%、自動スクラム 入 → 切');
    expect(written({ flow: 0.6 }, before, en)).toBe('Recirculation flow 100% → 60%');
    expect([written({ scram: true }), written({ flow: 0.6 }, {})]).toEqual(['スクラム', '再循環の流量 60%']);
  });

  it('圧力の調整を切ったら、入り切りと、止めた開き。切れている間の弁は、弁だけ。入れたら、入り切りだけ', () => {
    expect(written({ valve: 0.987654 })).toBe('圧力の調整 入 → 切、タービンの弁 98.77%');
    expect(written({ valve: 0.9 }, { ...before, valve: 1 })).toBe('タービンの弁 100% → 90%');
    expect(written({ valve: null }, { ...before, valve: 0.9 })).toBe('圧力の調整 切 → 入');
    expect(written({ valve: 0.9 }, {})).toBe('圧力の調整 切、タービンの弁 90%');
    expect(written({ valve: null })).toBe('圧力の調整 入');
    expect(written({ valve: 0.9 }, before, en)).toBe('Pressure control on → off, Turbine valve 90%');
  });

  it('操作の名前は、炉型から選ぶ', () => {
    expect((['rod', 'flow', 'valve', 'autoScram', 'scram'] as const).map((key) => controlName('bwr', key, ja))).toEqual(['制御棒', '再循環の流量', 'タービンの弁', '自動スクラム', 'スクラム']);
  });
});

describe('できごとの文（UI-08）', () => {
  const state: State = { ...start, neutron: 1.182, pressure: 7.2904e6, controls: { rod: 0.145, flow: 0.6, valve: 0.9, autoScram: true } };
  const around = { plant: steady, before, state };
  const events: readonly EventOf<'bwr'>[] = [
    { kind: 'scheduled', tick: 0, change: { flow: 0.6 }, skipped: [] },
    { kind: 'scheduled', tick: 0, change: { rod: 0.1, valve: 0.9, flow: 0.6 }, skipped: ['rod', 'valve'] },
    { kind: 'rod-arrived', tick: 0 },
    { kind: 'flow-arrived', tick: 0 },
    { kind: 'valve-arrived', tick: 0 },
    { kind: 'relief-open', tick: 0 },
    { kind: 'relief-close', tick: 0 },
    ...(['power', 'high-pressure', 'manual'] satisfies ScramReason[]).map((reason) => ({ kind: 'scram', tick: 0, reason }) as const),
    { kind: 'range-end', tick: 0, reason: 'depressurized' },
  ];
  it('できごとに、そのときの値を添える。圧力は 3 桁で書く', () => {
    expect(events.map((event) => eventText('bwr', event, ja, around))).toEqual([
      '予定の操作: 再循環の流量 100% → 60%',
      '予定の操作: 制御棒 10%、再循環の流量 100% → 60%、圧力の調整 切、タービンの弁 90%（スクラムの後なので、制御棒、タービンの弁の操作は、行っていません）',
      '制御棒が目標に着いた（14.5%）',
      '再循環の流量が目標に着いた（60%）',
      'タービンの弁が目標に着いた（90%）',
      '逃がし弁が開いた（7.720 MPa）',
      '逃がし弁が閉じた（7.720 MPa）',
      'スクラム: 核分裂の出力が高すぎる（核分裂 118.2%）',
      'スクラム: 圧力が高すぎる（7.290 MPa）',
      'スクラム: 手動',
      '計算の範囲の端: 原子炉の圧力が、下限に届いた',
    ]);
  });

  it('同じ区間でスクラムして、着いた目標が残っていなければ、値を書かない', () => {
    const scrammed = { ...around, state: { ...state, scram: { tick: 0, reason: 'manual', rod: 0.145 }, controls: { ...state.controls, rod: 1, valve: null } } as State };
    expect((['rod-arrived', 'valve-arrived', 'flow-arrived'] as const).map((kind) => eventText('bwr', { kind, tick: 0 }, ja, scrammed))).toEqual(['制御棒が目標に着いた', 'タービンの弁が目標に着いた', '再循環の流量が目標に着いた（60%）']);
  });

  it('どのできごとと、どの止まったわけも、2 つの言語で、ほかと違う文になる', () => {
    const ends = (['prompt', 'fuel', 'pressure', 'depressurized'] satisfies RangeEndOf<'bwr'>[]).map((reason): Stop => ({ kind: 'at-end', reason }));
    for (const text of [ja, en]) {
      const all = [...events.map((event) => eventText('bwr', event, text, around)), ...ends.map((stop) => stopText(stop, text, steady))];
      expect(new Set(all).size).toBe(events.length + 4);
      for (const each of all) expect(each).not.toMatch(/undefined|null|NaN|\[object/);
    }
    for (const each of events.map((event) => eventText('bwr', event, en, around))) expect(each).not.toMatch(/[ぁ-んァ-ヶ一-龠。、]/);
  });

  it('圧力は、丸めた 3 桁。加圧水型は、いままでどおり 2 桁', () => {
    expect([pressure(7.03e6, 3), pressure(7.2895e6, 3), pressure(15.5e6)]).toEqual(['7.030 MPa', '7.290 MPa', '15.50 MPa']);
  });
});

describe('組み替えと、標準と違う値（UI-10・UI-23）', () => {
  it('ボイド係数は、割合 1% あたり。−150〜+100 を読む', () => {
    expect([COEFFICIENT_UNITS.void, rangeOf('void')]).toEqual(['pcm/%', ['−150', '100']]);
    expect(['−100', '+100', '100', '-150', '−150.1', '100.1', '0', '１０', 'abc'].map((written) => readNumber('void', written))).toEqual([-100, null, 100, -150, null, null, 0, 10, null]);
    for (const value of [-100, 0.1 + 0.2, -149.99999999999997, 1e-7]) expect(readNumber('void', writeNumber(value))).toBe(value);
  });

  it('組み替えた値と、いまの操作の値。弁の標準は、「圧力の調整にまかせる」', () => {
    const plant = plantOf('bwr-steady-1', { ...settingsOf(steady), void: 50, doppler: -2, decay: false, auto: false });
    const controls = { ...standardControls(plant), rod: 0.1, flow: 0.8, valve: 0.912345, autoScram: false };
    const list = (text: (typeof TEXTS)[Language]) => changesFrom(plant, controls).map((each) => differenceText(each, text, plant, controls));
    expect(list(ja)).toEqual([
      { name: ja.settings.names.doppler, value: '−2 pcm/K', standard: '−1.8 pcm/K' },
      { name: ja.settings.names.void, value: '50 pcm/%', standard: '−100 pcm/%' },
      { name: ja.settings.names.decay, value: ja.settings.decay.off, standard: ja.settings.decay.on },
      { name: '制御棒', value: '10%', standard: '15%' },
      { name: '再循環の流量', value: '80%', standard: '100%' },
      { name: 'タービンの弁', value: '91.23%', standard: '圧力の調整にまかせる' },
      { name: '自動スクラム', value: '切', standard: '入' },
    ]);
    expect(list(en).map(({ name }) => name)).toEqual([en.settings.names.doppler, en.settings.names.void, en.settings.names.decay, 'Rods', 'Recirculation flow', 'Turbine valve', 'Auto scram']);
    expect(settingText('void', settingsOf(plant), ja)).toBe('50 pcm/%');
  });

  it('共有 URL から入った、標準とわずかに違う流量は、丸めずに書く', () => {
    const controls = { ...before, flow: 0.99999999 };
    expect(changesFrom(steady, controls).map((each) => differenceText(each, ja, steady, controls))).toEqual([{ name: '再循環の流量', value: '99.999999%', standard: '100%' }]);
  });
});

describe('使わない言葉（REL-05・GEN-07）', () => {
  const all = (value: unknown): string[] => (typeof value === 'string' ? [value] : typeof value === 'function' ? [(value as (...marks: string[]) => string)('1', '2', '3')] : Object.values(value as object).flatMap(all));
  it('画面の文に、「モデル」「見本」「初めて」「唯一」と、実在の炉型の名前を書かない', () => {
    // 解説の文は、値を入れて書いたものを、judge.ts の `readable` で調べる
    for (const { story: _, rodStory: _rods, bwr: { story: _bwr, ...bwr }, startup: { story: _startup, ...startup }, ...text } of [ja, en]) for (const each of all({ ...text, bwr, startup })) expect(each).not.toMatch(/モデル|見本|初めて|唯一|\bmodel|ABWR|ESBWR|Mark I|first ever|the only/i);
    for (const id of ['bwr-steady-1', 'bwr-flow-1', 'bwr-valve-1', 'bwr-void-1'] as const) expect(JSON.stringify(SAMPLES[id])).not.toMatch(/モデル|見本|ABWR|ESBWR/);
  });

  it('ボイド係数を正にした断りは、2 つの言語とも、ふつうは負だと書く', () => {
    expect([ja.bwr.positive.includes('仮の原子炉'), ja.bwr.positive.includes('負'), en.bwr.positive.includes('negative')]).toEqual([true, true, true]);
  });
});

it('計測の値は、読み出しと同じ。泡の割合の定格は 35.4%', () => {
  const now = inspect(bwr(), start);
  expect([now.void.toFixed(3), now.flow, now.valve]).toEqual(['0.354', 1, 1]);
});
