// 起動の 2 つの実験（要件 13.5、設計書 8.7）。標準の値での結果
import { describe, expect, it } from 'vitest';
import { advance, type Change, initialState, inspect, type Plant, type PlantEvent, readStartup, type State, withControls } from '../src/engine/pwr-only';
import { STARTUP_SAMPLES, type StartupSampleId } from '../src/samples';
import { every } from './checks/report';
import { checkStartupOutcomes, distinct, forecastFrom, observeStartup, STARTUP_CASES, type StartupCaseName, startupCaseJson } from './checks/startup-outcomes';
import { COMBINATIONS, plantOf, put, startupJson } from './helpers';
import { named, runTicks } from './run';

const IDS = Object.keys(STARTUP_SAMPLES) as StartupSampleId[];
const critical = plantOf(STARTUP_SAMPLES['startup-critical-1']);
/** 予定の操作だけで、1 時間おいた「臨界を越える」 */
const hour = runTicks(critical, 3600);
/** `from` に操作を入れて、`seconds` 秒進める。範囲の端に着いたら例外にする */
function operate(from: State, change: Change, seconds: number, plant: Plant = critical): { state: State; events: string[] } {
  const result = withControls(plant, from, change);
  if (result.kind !== 'changed') throw new Error(result.kind);
  let { state } = result;
  const events: string[] = [];
  const end = state.tick + seconds * plant.ticksPerSecond;
  while (state.tick < end) {
    const next = advance(plant, state, 60);
    if (next.kind !== 'advanced') throw new Error(next.kind);
    ({ state } = next);
    events.push(...named(plant, next.events));
  }
  return { state, events };
}
/** 熱出力（%） */
const heat = (state: State, plant: Plant = critical): number => (inspect(plant, state).power / plant.rated.power) * 100;
/** 2 次系の弁が逃がす熱（%） */
const dumped = (state: State): number => (inspect(critical, state).dump / critical.rated.power) * 100;

describe('2 つの実験の定義', () => {
  it('標準の値の起動の定義と違うのは、名前と予定の操作だけ', () => {
    const { name: _, schedule: __, ...values } = startupJson();
    const all = IDS.map((id) => {
      const { name, schedule, ...rest } = STARTUP_SAMPLES[id];
      expect(rest).toEqual(values);
      return [id, name, schedule];
    });
    expect(all).toEqual([
      ['startup-approach-1', '臨界に近づける', [{ at: 10, set: { rod: 60 } }, { at: 310, set: { rod: 54 } }, { at: 610, set: { rod: 50 } }]],
      ['startup-critical-1', '臨界を越える', [{ at: 10, set: { rod: 42 } }]],
    ]);
  });

  it.each(IDS)('%s: 1 刻みずつ進めるテストの道具は、advance() と同じ状態とできごとになる', (id) => {
    const plant = plantOf(STARTUP_SAMPLES[id]);
    let state: State = initialState(plant);
    const events: PlantEvent[] = [];
    while (state.tick < 330 * 200) {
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

describe('臨界に近づける', () => {
  it('抜くたびに増えて、また落ち着く。臨界の見込みは、近づくほど当たる', () => {
    const plant = plantOf(STARTUP_SAMPLES['startup-approach-1']);
    const { state, events } = runTicks(plant, 910);
    expect(named(plant, events)).toEqual(['scheduled 10.000', 'rod-arrived 86.000', 'scheduled 310.000', 'rod-arrived 321.400', 'scheduled 610.000', 'rod-arrived 617.600']);
    // 熱は出ていない
    expect(state.neutron * 100).toBeLessThan(1e-6);
    const { values } = observeStartup('臨界に近づける', startupCaseJson('臨界に近づける', null));
    expect([1, 2, 3].map((n) => values[`倍率 ${n}`]!.toFixed(2))).toEqual(['1.90', '2.87', '4.44']);
    const points = [[100, 1], ...[1, 2, 3].map((n) => [values[`棒 ${n}`]!, values[`釣り合う倍率 ${n}`]!])] as [number, number][];
    expect(points.map(([rod]) => rod)).toEqual([100, 60, 54, 50]);
    expect(points.slice(1).map((point, i) => forecastFrom(points[i]!, point).toFixed(1))).toEqual(['15.8', '42.2', '42.7']);
  });
});

describe('臨界を越える', () => {
  it('119 秒に臨界に届き、増え続け、約 20 分後に熱が出始めて、1 時間後に 2.2% で落ち着く', () => {
    expect(named(critical, hour.events)).toEqual(['scheduled 10.000', 'critical 119.060', 'rod-arrived 120.200']);
    const { neutron, reactivity, fuel, water, power, dump, turbine } = inspect(critical, hour.state);
    expect([(neutron * 100).toFixed(1), (reactivity.total * 1e5).toFixed(1), (fuel - critical.start.fuel).toFixed(1), (water - critical.start.water).toFixed(1)]).toEqual(['2.2', '0.1', '8.6', '1.2']);
    expect(readStartup(critical, hour.state)!.times / 2.8e7).toBeCloseTo(1, 1);
    // 熱は、すべて 2 次系の弁が逃がしている
    expect([turbine, Math.abs(dump / power - 1) < 1e-3]).toEqual([0, true]);
    // 20 分で 0.006%、40 分で 1.4%
    expect([1200, 2400].map((seconds) => heat(runTicks(critical, seconds).state).toFixed(seconds === 1200 ? 4 : 1))).toEqual(['0.0060', '1.4']);
  });

  it('棒はそのままで、負荷が、落ち着く出力を決める。10% でも同じ（STP-17、P77）', () => {
    const five = operate(hour.state, { load: 0.05 }, 1800);
    const ten = operate(five.state, { load: 0.1 }, 1800);
    expect([five.events, ten.events]).toEqual([[], []]);
    expect([five.state, ten.state].map((state) => [state.rod, heat(state).toFixed(1)])).toEqual([[0.42, '5.0'], [0.42, '10.0']]);
    expect((ten.state.water - critical.start.water).toFixed(1)).toBe('-1.8');
    expect(dumped(ten.state)).toBe(0);
  });

  it('負荷が 1% や 2% なら、足りない分は、2 次系の弁が逃がす。3% では、弁は閉じている（P86）', () => {
    const seen = [0.01, 0.02, 0.03].map((load) => operate(hour.state, { load }, 1800)).map(({ state, events }) => [heat(state).toFixed(2), dumped(state).toFixed(2), events.length]);
    expect(seen).toEqual([['2.27', '1.27', 0], ['2.37', '0.37', 0], ['3.00', '0.00', 0]]);
  });

  it('温度の係数をどちらも 0 にすると、止まらずに増え続け、約 41 分で 25% に届いてスクラムする（PHY-29）', () => {
    const name = '臨界を越える、係数がどちらも 0';
    const { kinds, values } = observeStartup(name, startupCaseJson(name, null));
    expect([kinds, values['スクラムした時刻 分']! * 60]).toEqual(['scheduled・critical・rod-arrived・scram startup-power', expect.closeTo(2479.8, 1)]);
  });
});

describe('結末を調べる道具（TST-17）', () => {
  it('係数が 0 の場合は、係数の桁だけが違う組を 1 つにする。ほかの場合は、4,096 通りの全部', () => {
    const all = every(1, COMBINATIONS);
    const [approach, cross, flat] = (['臨界に近づける', '臨界を越える', '臨界を越える、係数がどちらも 0'] as const).map((name) => distinct(name, all));
    expect([approach!.length, cross!.length, flat!.length]).toEqual([4096, 4096, 1024]);
    const texts = (indexes: readonly number[]): Set<string> => new Set(indexes.map((index) => JSON.stringify(startupCaseJson('臨界を越える、係数がどちらも 0', index))));
    expect([texts(flat!).size, texts(all).size]).toEqual([1024, 1024]);
  });

  it('できごと、終わり方、値が違えば、知らせる', () => {
    /** 実験の定義を書き換えて調べたときの、知らせ。値は書かない */
    const told = (name: StartupCaseName, path: string, value: unknown): string[] => {
      const { failures } = checkStartupOutcomes(name, [7], (index) => {
        const json = startupCaseJson(name, index);
        put(path, value)(json);
        return json;
      });
      return failures.map((failure) => failure.replace(/ (NaN|Infinity|[-\d.e]+)$/, ''));
    };
    expect(checkStartupOutcomes('臨界に近づける', [7])).toMatchObject({ checked: 1, failures: [] });
    expect(told('臨界に近づける', 'schedule[1].set.rod', 58)).toEqual(['7: 倍率 2']);
    // 棒を抜かずに負荷をかけると、冷えて、加圧器の水が無くなる。自動スクラムを切っておかないと、この組では、先に圧力低でスクラムする
    const cooled = told('臨界に近づける', 'schedule', [{ at: 1, set: { load: 10, autoScram: false } }]);
    expect(cooled.slice(0, 3)).toEqual(['7: できごと scheduled・range-end empty', '7: 最後まで進まない', '7: 倍率 1']);
    expect(cooled).toHaveLength(2 + Object.keys(STARTUP_CASES['臨界に近づける'].rules).length);
    expect(told('臨界を越える、係数がどちらも 0', 'core.doppler', -2.5)).toEqual(['7: できごと scheduled・critical・rod-arrived', '7: スクラムした時刻 分']);
  });
});
