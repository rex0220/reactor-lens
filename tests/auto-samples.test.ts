// 制御棒の自動の調整の 2 つの実験（要件 14.5、設計書 9.7）。標準の値での結果
import { describe, expect, it } from 'vitest';
import { advance, initialState, inspect, type Plant, type PlantEvent, readRodControl, type State } from '../src/engine/pwr-only';
import { compilePlant } from '../src/engine/definition/compile';
import { heatFlows } from '../src/engine/thermal';
import { SAMPLES } from '../src/samples';
import { AUTO_CASE_NAMES, AUTO_CASES, type AutoCaseName, autoCaseJson, checkAutoOutcomes, distinctAuto, goalFor, isShort, misses, observeAuto, shortageOf } from './checks/auto-outcomes';
import { every } from './checks/report';
import { COARSE } from './checks/slow-outcomes';
import { AUTO_SAMPLE_IDS, autoJson, autoSlowJson, COMBINATIONS, flat, type Json, plantOf, put } from './helpers';
import { named, runTicks } from './run';

const HOUR = 3600;
const { 'auto-step-1': step, 'auto-night-1': night } = SAMPLES;
const manual = put('start.rodAuto', false);
const changed = (json: Json, ...changes: ((json: Json) => void)[]): Json => {
  const copy = structuredClone(json);
  for (const change of changes) change(copy);
  return copy;
};
const celsius = (kelvin: number): string => (kelvin - 273.15).toFixed(1);
/** 熱出力（%）、水の温度（℃）、制御棒（%） */
function row(plant: Plant, state: State): string[] {
  return [((inspect(plant, state).power / plant.rated.power) * 100).toFixed(1), celsius(state.water), (state.rod * 100).toFixed(1)];
}
/** 反応度の内訳（pcm） */
const parts = (plant: Plant, state: State, ...keys: ('rods' | 'doppler' | 'moderator' | 'xenon' | 'boron')[]): string[] => {
  const { reactivity } = inspect(plant, state);
  return keys.map((key) => (reactivity[key] * 1e5).toFixed(1));
};

describe('2 つの実験の定義', () => {
  it('標準の値の、自動の調整の定義と違うのは、名前と予定の操作だけ。自動の調整を入れて始める', () => {
    const all = AUTO_SAMPLE_IDS.map((id) => {
      const { name, schedule, ...rest } = SAMPLES[id];
      const { name: _, schedule: __, ...values } = JSON.parse(JSON.stringify(id === 'auto-step-1' ? autoJson() : autoSlowJson()));
      expect(rest).toEqual(values);
      expect(initialState(plantOf(SAMPLES[id])).controls.rod).toBeNull();
      return [id, name, schedule];
    });
    expect(all).toEqual([
      ['auto-step-1', '自動で温度を合わせる', [{ at: 10, set: { load: 90 } }]],
      ['auto-night-1', '夜に下げて、朝に戻す', [{ at: 10, set: { load: 50 } }, { at: 28_800, set: { load: 100 } }]],
    ]);
  });

  it.each([['auto-step-1', step], ['auto-night-1', night]] as const)('%s: 1 刻みずつ進めるテストの道具は、advance() と同じ状態とできごとになる', (_, json) => {
    const plant = plantOf(json);
    let state: State = initialState(plant);
    const events: PlantEvent[] = [];
    while (state.tick < 660 * 200) {
      const result = advance(plant, state, 60);
      if (result.kind !== 'advanced') throw new Error(result.kind);
      ({ state } = result);
      events.push(...result.events);
    }
    const ticks = runTicks(plant, state.tick / 200);
    expect(ticks.state).toStrictEqual(state);
    expect(ticks.events).toStrictEqual(events);
  });
});

describe('自動で温度を合わせる', () => {
  it('制御棒が 23.6% まで入り、水は 306.7 ℃ で、目標の近くに落ち着く。熱出力は 90.0%', () => {
    const plant = plantOf(step);
    const bottom = { neutron: 1, at: 0 };
    const hottest = { water: 0, at: 0 };
    const { state, events } = runTicks(plant, 600, ({ tick, neutron, water }) => {
      if (neutron < bottom.neutron) [bottom.neutron, bottom.at] = [neutron, tick / 200];
      if (water > hottest.water) [hottest.water, hottest.at] = [water, tick / 200];
    });
    expect(named(plant, events)).toEqual(['scheduled 10.000']);
    expect(row(plant, state)).toEqual(['90.0', '306.7', '23.6']);
    expect(celsius(goalFor(state.load))).toBe('306.4');
    expect([(bottom.neutron * 100).toFixed(1), bottom.at.toFixed(0), (hottest.water - 273.15).toFixed(2), hottest.at.toFixed(0)]).toEqual(['88.3', '53', '308.05', '14']);
    expect(parts(plant, state, 'rods', 'doppler', 'moderator')).toEqual(['-115.5', '88.8', '26.7']);
  });

  it('自動の調整を切ると、熱出力は同じ 90.0% で、水だけが違う（P115）', () => {
    const plant = plantOf(changed(step, manual));
    const { state } = runTicks(plant, 600);
    expect(row(plant, state)).toEqual(['90.0', '311.8', '20.0']);
    expect(parts(plant, state, 'rods', 'doppler', 'moderator')).toEqual(['0.0', '76.0', '-76.0']);
  });

  it('係数をどちらも 0 にすると、自動の調整が、90% の近くにとどめる。切れば、熱出力は下がらない（P102）', () => {
    const name = '自動で温度を合わせる、係数がどちらも 0';
    const { kinds, values } = observeAuto(name, autoCaseJson(name, null));
    expect([kinds, values['向きを変えた 回']]).toEqual(['scheduled', 45]);
    expect(['底', '山'].map((side) => values[`10 分後からの、核分裂の出力の${side} %`]!.toFixed(1))).toEqual(['87.5', '92.2']);
    const plant = plantOf(changed(step, flat, manual));
    expect(row(plant, runTicks(plant, 600).state)).toEqual(['100.0', '325.8', '20.0']);
  });
});

/** 熱が足りない時間（分）と、いちばん足りない大きさ（ポイント）、水の温度の底と山（℃）、抜けたままの時間（分） */
function lookAt(plant: Plant, seconds: number, marks: readonly number[] = []) {
  let [ticks, most, low, high, out] = [0, 0, Infinity, 0, 0];
  const rows: string[][] = [];
  const { state, events } = runTicks(plant, seconds, (now) => {
    const { lack } = readRodControl(plant, now)!;
    if (lack > 0) ticks += 1;
    if (now.rod === 0) out += 1;
    [most, low, high] = [Math.max(most, lack), Math.min(low, now.water), Math.max(high, now.water)];
    if (marks.includes(now.tick / plant.ticksPerSecond)) rows.push(row(plant, now));
  });
  const minutes = (count: number): string => (count / plant.ticksPerSecond / 60).toFixed(1);
  return { state, rows, events: named(plant, events), lack: [minutes(ticks), (most * 100).toFixed(1)], water: [celsius(low), celsius(high)], out: minutes(out) };
}

describe('夜に下げて、朝に戻す', () => {
  it('キセノンに合わせて抜けていき、朝に抜ききる。水が 292.5 ℃ まで下がり、46 分の間、タービンの熱が負荷に届かない', () => {
    const plant = plantOf(night);
    const hours = [1 / 6, 3, 6, 8, 8.15, 9, 10, 16, 24];
    const { rows, events, lack, water, out } = lookAt(plant, 24 * HOUR, hours.map((hour) => hour * HOUR));
    expect(events).toEqual(['scheduled 10.000', 'scheduled 28800.000', 'rod-limit 29016.606']);
    expect(rows.map(([heat, warm, rod], i) => [hours[i]!.toFixed(2), heat, warm, rod])).toEqual([
      ['0.17', '50.4', '300.7', '33.1'],
      ['3.00', '49.9', '299.2', '20.9'],
      ['6.00', '50.0', '299.5', '16.2'],
      ['8.00', '50.0', '300.5', '18.0'],
      ['8.15', '91.3', '292.5', '0.0'],
      ['9.00', '100.3', '303.1', '0.0'],
      ['10.00', '99.7', '308.6', '18.6'],
      ['16.00', '100.0', '308.6', '29.1'],
      ['24.00', '100.0', '307.3', '26.3'],
    ]);
    expect([lack, water[0], out]).toEqual([['45.6', '8.6'], '292.5', '81.1']);
  });

  it('3 時間後に、ホウ素を 740 ppm に薄めると、抜ききらず、水は目標から 1.1 ℃ しか離れず、タービンの熱も足りる', () => {
    const name = '夜に下げて、朝に戻す、3 時間後に 740 ppm';
    const { kinds, values } = observeAuto(name, autoCaseJson(name, null));
    expect(kinds).toBe('scheduled・scheduled・boron-arrived・scheduled');
    expect([values['棒の底 %']!.toFixed(1), values['10 分後からの、差の大きさ K']!.toFixed(1), values['熱が足りない 分']]).toEqual(['14.2', '1.1', 0]);
  });

  it('自動の調整を切っておくと、水は 285〜324 ℃ の間を動き、足りない時間も長い', () => {
    const { rows, events, lack, water } = lookAt(compilePlant(plantOf(changed(night, manual)).definition, COARSE), 24 * HOUR, [24 * HOUR]);
    expect(events).toEqual(['scheduled 10.000', 'scheduled 28800.000']);
    expect([water, lack, rows[0]![2]]).toEqual([['285.2', '323.9'], ['100.4', '15.0'], '20.0']);
  });
});

describe('結末を調べる道具（TST-22）', () => {
  it('係数が 0 の場合は、係数の桁だけが違う組を 1 つにする。ほかの場合は、4,096 通りの全部', () => {
    const all = every(1, COMBINATIONS);
    expect((Object.keys(AUTO_CASES) as AutoCaseName[]).map((name) => distinctAuto(name, all).length)).toEqual([4096, 1024, 4096, 4096]);
    const name = '自動で温度を合わせる、係数がどちらも 0';
    const texts = (indexes: readonly number[]): Set<string> => new Set(indexes.map((index) => JSON.stringify(autoCaseJson(name, index))));
    expect([texts(distinctAuto(name, all)).size, texts(all).size]).toEqual([1024, 1024]);
  });

  it('できごと、終わり方、値が違えば、知らせる', () => {
    /** 実験の定義を書き換えて調べたときの、知らせ。値は書かない */
    const told = (name: AutoCaseName, ...changes: ((json: Json) => void)[]): string[] =>
      checkAutoOutcomes(name, [7], (index) => changed(autoCaseJson(name, index), ...changes)).failures.map((failure) => failure.replace(/ (NaN|Infinity|[-\d.e]+)$/, ''));
    expect(told('自動で温度を合わせる')).toEqual([]);
    expect(told('自動で温度を合わせる', manual)).toEqual(['7: 終わりの差 K', '7: 終わりの棒 %']);
    expect(told('自動で温度を合わせる、係数がどちらも 0', put('core.doppler', -2.5))).toEqual(['7: 向きを変えた 回']);
    // 負荷を下げなければ、朝に戻す話にならない
    const flatNight = put('schedule', [{ at: 10, set: { load: 100 } }]);
    expect(told('夜に下げて、朝に戻す', flatNight)).toEqual(['7: できごと scheduled', '7: 戻して 10 分後の棒 %', '7: 戻してからの、差の底 K', '7: 戻してからの、熱が足りない 分', '7: 戻してからの、足りない最大 ポイント', '7: 熱が足りない 分', '7: 足りない最大 ポイント']);
    // 薄めすぎると、入れきって、沸騰の端に着く
    const over = told('夜に下げて、朝に戻す、3 時間後に 740 ppm', put('schedule', [{ at: 10, set: { boron: 1 } }]));
    expect(over.slice(0, 2)).toEqual(['7: できごと scheduled・rod-limit in・range-end boiling', '7: 最後まで進まない']);
  });

  it('熱が足りないのが、朝に戻し始めるより前だけなら、通さない（付録 B.27 の 5F-01）', () => {
    const name = '夜に下げて、朝に戻す';
    // 2 時間早く戻すと、足りない間は、8 時間より前に終わる
    const early = changed(autoCaseJson(name, null), put('schedule', [{ at: 10, set: { load: 50 } }, { at: 6 * HOUR, set: { load: 100 } }]));
    const seen = observeAuto(name, early);
    const { '熱が足りない 分': whole, '戻してからの、熱が足りない 分': after, '戻してからの、足りない最大 ポイント': most } = seen.values;
    expect([whole! > 30 && whole! < 65, after, most]).toEqual([true, 0, 0]);
    const told = misses(name, seen, AUTO_CASES[name].ticksPerSecond);
    expect(told).toEqual(expect.arrayContaining(['戻してからの、熱が足りない 分 0', '戻してからの、足りない最大 ポイント 0']));
    expect(told.filter((what) => /^(?:熱が足りない|足りない最大)/.test(what))).toEqual([]);
    // 標準の値では、足りないのは、朝に戻した後だけ
    const { values } = observeAuto(name, autoCaseJson(name, null));
    expect([values['戻してからの、熱が足りない 分'], values['戻してからの、足りない最大 ポイント']]).toEqual([values['熱が足りない 分'], values['足りない最大 ポイント']]);
  });

  it('「より小さい」と書いた温度の差は、境ちょうどを通さない。ほかの幅は、両端を通す（付録 B.26 の 5C-02）', () => {
    for (const name of AUTO_CASE_NAMES) {
      const { kinds: [kinds], rules, seconds } = AUTO_CASES[name];
      const state = { tick: seconds * 10 };
      const middle = Object.fromEntries(Object.entries(rules).map(([key, [low, high]]) => [key, high === Infinity ? low + 1 : (low + high) / 2]));
      const isTold = (key: string, value: number): boolean => misses(name, { kinds, state, values: { ...middle, [key]: value } }, 10).length > 0;
      expect(misses(name, { kinds, state, values: middle }, 10)).toEqual([]);
      for (const [key, [low, high, ends]] of Object.entries(rules) as [string, readonly [number, number, 'open'?]][]) {
        const near = 1e-9 * Math.max(1, Math.abs(low));
        expect([key, isTold(key, low - near), isTold(key, low), isTold(key, low + near)]).toEqual([key, true, ends === 'open', low === high]);
        if (high < Infinity) expect([key, isTold(key, high - near), isTold(key, high), isTold(key, high + near)]).toEqual([key, low === high, ends === 'open', true]);
      }
    }
    const open = AUTO_CASE_NAMES.flatMap((name) => Object.entries(AUTO_CASES[name].rules).flatMap(([key, [, , ends]]: readonly [string, readonly [number, number, 'open'?]]) => (ends === 'open' ? [`${name}: ${key}`] : [])));
    expect(open).toEqual(['自動で温度を合わせる: 終わりの差 K', '自動で温度を合わせる、係数がどちらも 0: 10 分後からの、差の大きさ K', '夜に下げて、朝に戻す: 終わりの差 K']);
  });

  it('熱の不足は、足りていれば、丸めても、ちょうど 0。足りなければ、どんなに小さくても 0 より大きい（付録 B.26 の 5C-01）', () => {
    const plant = plantOf(SAMPLES['auto-night-1']);
    const state = initialState(plant);
    const at = (load: number): number => shortageOf(plant, { ...state, load });
    const loads = Array.from({ length: 86 }, (_, i) => 0.15 + i / 100);
    expect(loads.map(at)).toEqual(loads.map(() => 0));
    // 弁を全開にしたときに、タービンが使える熱（定格を 1 とする）の、すぐ手前と、すぐ先
    const most = heatFlows(plant, state, 99).turbine / plant.rated.power;
    expect([most > 1, at(most - 1e-10), at(most + 1e-10) > 0, at(most + 1e-10) < 1e-9]).toEqual([true, 0, true, true]);
    expect([most - 1e-10, most, most + 1e-10].map((load) => isShort(plant, { ...state, load }))).toEqual([false, false, true]);
  });
});
