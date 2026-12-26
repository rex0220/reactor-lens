import { describe, expect, it } from 'vitest';
import { advance, initialState, inspect, type PlantEvent, type State } from '../src/engine';
import { thermalPower } from '../src/engine/kinetics';
import { type SampleId, SAMPLE_IDS, SAMPLES } from '../src/samples';
import { plantOf, put, standard } from './helpers';
import { named, runTicks } from './run';

/** 実験を動かし、`marks` の時刻（秒）の値と、途中の最大を集める */
function observe(id: SampleId, seconds: number, marks: readonly number[] = [], ...changes: [path: string, value: unknown][]) {
  const json = structuredClone(SAMPLES[id]);
  for (const [path, value] of changes) put(path, value)(json);
  const plant = plantOf(json);
  const highest = { neutron: 0, power: 0, at: 0 };
  const states = new Map<number, ReturnType<typeof inspect>>();
  const { state, events } = runTicks(plant, seconds, (now) => {
    const time = now.tick / plant.ticksPerSecond;
    if (now.neutron > highest.neutron) [highest.neutron, highest.at] = [now.neutron, time];
    highest.power = Math.max(highest.power, thermalPower(plant.kinetics, now.neutron, now.decay));
    if (marks.includes(time)) states.set(time, inspect(plant, now));
  });
  const at = (mark: number) => states.get(mark) as ReturnType<typeof inspect>;
  return { plant, state, at, highest, end: inspect(plant, state), events: named(plant, events) };
}
const celsius = (kelvin: number): number => kelvin - 273.15;
const pcm = ({ reactivity }: ReturnType<typeof inspect>): number[] => [reactivity.rods, reactivity.doppler, reactivity.moderator].map((part) => Number((part * 1e5).toFixed(1)));

describe('4 つの実験（要件 7.1、設計書 3.8。標準の値）', () => {
  it('どれも標準の値で始まり、違うのは、名前と予定の操作だけ', () => {
    expect(SAMPLE_IDS).toEqual(['steady-1', 'rod-out-1', 'load-drop-1', 'pump-stop-1']);
    expect(SAMPLES['rod-out-1']).toEqual(standard());
    for (const id of SAMPLE_IDS) {
      const { name, schedule, ...rest } = SAMPLES[id];
      const { name: _, schedule: __, ...expected } = standard();
      expect(rest).toEqual(expected);
      expect([typeof name, schedule.length]).toEqual(['string', id === 'steady-1' ? 0 : 1]);
      if (schedule[0]) expect(schedule[0].at).toBe(10);
    }
  });

  it('定格運転: 600 秒後も、何も変わらない（TST-02）', () => {
    const { state, plant, end, events } = observe('steady-1', 600);
    const start = initialState(plant);
    expect(events).toEqual([]);
    for (const key of ['neutron', 'fuel', 'water', 'steamSide', 'flow', 'pressure'] as const) expect(Math.abs(state[key] / start[key] - 1), key).toBeLessThan(1e-6);
    for (const part of Object.values(end.reactivity)) expect(Math.abs(part)).toBeLessThan(1e-8); // 0.001 pcm
    // 熱の 3 分の 1 が電気に、3 分の 2 が排熱になる
    expect(end.electric / end.power).toBeCloseTo(1 / 3, 9);
  });

  it('制御棒を少し抜く: 出力はいったん上がるが、100% へ戻る。変わるのは温度', () => {
    const { highest, end, events } = observe('rod-out-1', 910);
    expect(events).toEqual(['rod-arrived 15.700']);
    expect(highest.neutron * 100).toBeCloseTo(109.2, 1);
    expect(highest.power * 100).toBeCloseTo(108.6, 1);
    expect(highest.at).toBeCloseTo(15.7, 1);
    expect(end.power / 3e9).toBeCloseTo(1, 4);
    expect(celsius(end.water)).toBeCloseTo(311.2, 1);
    expect(pcm(end)).toEqual([72.4, -8, -64.4]);
  });

  it('負荷を急に減らす: 制御棒を動かさないのに、出力が 90% まで下がる', () => {
    const { highest, at, end, events } = observe('load-drop-1', 910, [130]);
    expect(events).toEqual([]); // 逃がし弁も開かない
    expect(highest.power).toBeLessThan(1.0001);
    expect(at(130).power / 3e9).toBeCloseTo(0.9, 2); // 約 2 分で
    expect(end.power / 3e9).toBeCloseTo(0.9, 4);
    expect(celsius(end.water)).toBeCloseTo(311.8, 1);
    const [rods, doppler, moderator] = pcm(end) as [number, number, number];
    expect(rods).toBe(0);
    expect(doppler).toBeCloseTo(76, 0);
    expect(moderator).toBeCloseTo(-76, 0);
  });

  it('ポンプが止まる: 流量低でスクラムし、崩壊熱が、1 時間後もまだ約 40 MW 残る', () => {
    const { at, end, events } = observe('pump-stop-1', 3610, [70, 610, 3610]);
    expect(events).toEqual(['scram low-flow 11.126']);
    expect([70, 610, 3610].map((seconds) => Number((at(seconds).power / 3e7).toFixed(1)))).toEqual([4.7, 2.1, 1.3]);
    expect(end.power / 1e6).toBeGreaterThan(39);
    expect(end.power / 1e6).toBeLessThan(41);
    expect(end.decayPower / end.power).toBeGreaterThan(0.999);
    expect(end.flow * 100).toBeCloseTo(5.3, 1);
  });

  it('2 つの係数を 0 にすると、出力は戻らず、出力高でスクラムする。切ってあれば、範囲の端まで上がる', () => {
    const none = [['core.doppler', 0], ['core.moderator', 0]] as [string, unknown][];
    expect(observe('rod-out-1', 60, [], ...none).events).toEqual(['scram power 14.941']);
    const { highest, events } = observe('rod-out-1', 60, [], ...none, ['start.autoScram', false]);
    expect(events.at(-1)).toBe('range-end pressure 37.605');
    expect(highest.neutron * 100).toBeCloseTo(172, 0);
  });

  it.each(SAMPLE_IDS)('%s: 1 刻みずつ進めるテストの道具は、advance() と同じ状態とできごとになる', (id) => {
    const plant = plantOf(SAMPLES[id]);
    let state: State = initialState(plant);
    const events: PlantEvent[] = [];
    while (state.tick < 120 * 200) {
      const result = advance(plant, state, 60);
      if (result.kind !== 'advanced') throw new Error(result.kind);
      ({ state } = result);
      events.push(...result.events.filter(({ kind }) => kind !== 'scheduled'));
    }
    const ticks = runTicks(plant, 120);
    expect(ticks.state).toStrictEqual(state);
    expect(ticks.events).toStrictEqual(events);
  });
});
