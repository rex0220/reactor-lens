// 制御棒の自動の調整の、画面の字（UI-30・UI-32。設計書 9.8）
import { describe, expect, it } from 'vitest';
import { type Change, type Controls, initialState, type Plant } from '../src/engine/pwr-only';
import { SAMPLES } from '../src/samples';
import { changesFrom, plantOf, type Settings, standardControls, standardOf } from '../src/share/experiment';
import { changeText, differenceText, eventText, rodRuleOf, settingText, TEXTS } from '../src/text';
import { AUTO_SAMPLE_IDS, FAST_SAMPLE_IDS } from './helpers';

const { ja, en } = TEXTS;
const plantFor = (settings: Partial<Settings> = {}): Plant => {
  const usual = plantOf('auto-step-1');
  return plantOf('auto-step-1', { ...standardOf(usual), ...settings }) as unknown as Plant;
};

describe('操作の文（UI-08・UI-32）', () => {
  const auto: Controls = { rod: null, load: 1, pump: true, pumpSpeed: 1, autoScram: true, boron: null };
  const manual: Controls = { ...auto, rod: 0.236 };
  const written = (change: Change, before: Controls, rodNow?: number): readonly string[] => [ja, en].map((text) => changeText('pwr', change, text, before, rodNow));

  it('手の操作は、入れた・切った・切って動かした、を書き分ける。切っただけかは、そのときの棒の位置と同じかで見る', () => {
    expect(written({ rod: null }, manual, 0.236)).toEqual(['自動の調整を入れた', 'Automatic rod control turned on']);
    expect(written({ rod: 0.2357891 }, auto, 0.2357891)).toEqual(['自動の調整を切った（制御棒は 23.6%）', 'Automatic rod control turned off (rods at 23.6%)']);
    expect(written({ rod: 0.3 }, auto, 0.2357891)).toEqual(['自動の調整を切り、制御棒を 30% へ', 'Automatic rod control turned off, rods to 30%']);
    // 近いだけでは、切っただけとしない。端で切ったときも、位置を書く
    expect(written({ rod: 0.236 }, auto, 0.2357891)[0]).toBe('自動の調整を切り、制御棒を 23.6% へ');
    expect(written({ rod: 0 }, auto, 0)[0]).toBe('自動の調整を切った（制御棒は 0.0%）');
  });

  it('入り切りの無い操作は、いままでの書き方。ほかの値を一緒に変えれば、並べる', () => {
    expect(written({ rod: 0.3 }, manual, 0.236)).toEqual(['制御棒 23.6% → 30%', 'Rods 23.6% → 30%']);
    expect(written({ load: 0.5 }, auto, 0.2)).toEqual(['負荷 100% → 50%', 'Load 100% → 50%']);
    expect(written({ rod: null, load: 0.5 }, manual, 0.236)[0]).toBe('自動の調整を入れた、負荷 100% → 50%');
  });

  it('予定の操作は、棒の位置を持たないので、「自動」と数を、矢印で結ぶ', () => {
    const plant = plantFor();
    const around = (before: Controls) => ({ plant, before, state: initialState(plant) });
    const said = (change: Change, before: Controls): readonly string[] => [ja, en].map((text) => eventText('pwr', { kind: 'scheduled', tick: 0, change: change as never, skipped: [] }, text, around(before)));
    expect(said({ rod: 0.3 }, auto)).toEqual([`予定の操作: 制御棒 自動 → 30%`, `Scheduled operation: Rods ${en.controls.rodAuto} → 30%`]);
    expect(said({ rod: null }, manual)[0]).toBe('予定の操作: 制御棒 23.6% → 自動');
    expect([eventText('pwr', { kind: 'rod-limit', tick: 0, end: 'out' }, ja), eventText('pwr', { kind: 'rod-limit', tick: 0, end: 'in' }, ja), eventText('pwr', { kind: 'rod-limit', tick: 0, end: 'out' }, en), eventText('pwr', { kind: 'rod-limit', tick: 0, end: 'in' }, en)]).toEqual([ja.events.rodLimit.out, ja.events.rodLimit.in, en.events.rodLimit.out, en.events.rodLimit.in]);
  });
});

describe('標準と違う値（UI-10、設計書 9.8 の 4 通り）', () => {
  /** 始めの入り切りと、いまの棒の操作から、出すものを、名前・いまの値・標準の値で並べる */
  const listed = (rodAuto: boolean, rod: number | null, more: Partial<Controls> = {}): readonly string[] => {
    const plant = plantFor({ rodAuto });
    const controls: Controls = { ...standardControls(plant), rod, ...more };
    return changesFrom(plant, controls).map((each) => `${each.kind} ${Object.values(differenceText(each, ja, plant, controls)).join('・')}`);
  };

  it('自動で始めて自動なら、出さない。手動なら、位置によらず「制御棒 手動」。手動で始めて自動なら、始めの値', () => {
    expect(listed(true, null)).toEqual([]);
    for (const isAuto of [true, false]) for (const rod of [0.2, 0.3, 0]) expect([isAuto, rod, listed(isAuto, rod)]).toEqual([isAuto, rod, ['control 制御棒・手動・自動']]);
    expect(listed(false, null)).toEqual(['setting 自動の調整の始めの値・切・入']);
    // ほかの値と並ぶときの順。引き継ぐ値は、終わりに
    expect(listed(false, null, { load: 0.9, pumpSpeed: 0.9 })).toEqual(['control 負荷・90%・100%', 'control ポンプの回転・90%・100%', 'setting 自動の調整の始めの値・切・入']);
    expect(listed(false, 0.2, { autoScram: false })).toEqual(['control 制御棒・手動・自動', 'control 自動スクラム・切・入']);
  });

  it('英語でも、同じ所に出る。いままでの実験では、棒の位置を書く', () => {
    const plant = plantFor({ rodAuto: false });
    const controls: Controls = { ...standardControls(plant), rod: 0.3 };
    expect(differenceText({ kind: 'control', key: 'rod' }, en, plant, controls)).toEqual({ name: 'Rods', value: 'manual', standard: en.controls.rodAuto });
    expect(differenceText({ kind: 'setting', key: 'rodAuto' }, en, plant, controls)).toEqual({ name: 'Starting value of rod control', value: 'off', standard: 'on' });
    expect([settingText('rodAuto', { ...standardOf(plant), rodAuto: false }, ja), settingText('rodAuto', standardOf(plant), ja)]).toEqual(['切', '入']);
    for (const id of FAST_SAMPLE_IDS) expect(differenceText({ kind: 'control', key: 'rod' }, ja, plantOf(id), { ...standardControls(plantOf(id)), rod: 0.3 })).toEqual({ name: '制御棒', value: '30%', standard: '20%' });
  });
});

describe('自動の調整の決まりの文（UI-30、出典は NRC の教材。設計書 9.3）', () => {
  it('数は、定義の値から求める。1 分に動かす量は、228 歩を 100% として、歩の速さから', () => {
    for (const id of AUTO_SAMPLE_IDS) {
      const { start, stop, slowTo, fastFrom, slowest, fastest } = SAMPLES[id].rodControl;
      const pace = (steps: number): string => ((steps / 228) * 100).toFixed(1);
      const words = { start: `${start.toFixed(2)} ℃`, stop: `${stop.toFixed(2)} ℃`, slowTo: `${slowTo.toFixed(2)} ℃`, slow: pace(slowest), fastFrom: `${fastFrom.toFixed(2)} ℃`, fast: pace(fastest) };
      expect(rodRuleOf(plantOf(id) as unknown as Plant)).toEqual(words);
      for (const text of [ja, en]) for (const word of Object.values(words)) expect(text.values.rodControl.rule(words)).toContain(word);
    }
    expect(FAST_SAMPLE_IDS.map((id) => rodRuleOf(plantOf(id) as unknown as Plant))).toEqual(FAST_SAMPLE_IDS.map(() => null));
  });
});
