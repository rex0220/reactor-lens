import { describe, expect, it } from 'vitest';
import { advance, initialState, inspect, type PlantEvent, type State } from '../src/engine';
import { thermalPower } from '../src/engine/kinetics';
import { type SampleId, SAMPLE_IDS, SAMPLES, SLOW_SAMPLE_IDS, SLOW_SAMPLES, type SlowSampleId } from '../src/samples';
import { observeSlow } from './checks/slow-outcomes';
import { plantOf, put, slowItems, standard } from './helpers';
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

describe('キセノンとホウ素の 3 つの実験（要件 11.5、設計書 6.7。標準の値）', () => {
  /** 実験を最後まで動かし、`hours` の時刻の値を集める。40 時間の 2 つは、0.1 秒の刻み（TST-08） */
  function seen(id: SlowSampleId, ...hours: number[]) {
    const marks = new Map<number, ReturnType<typeof inspect>>();
    const outs: number[] = [];
    const result = observeSlow(id, SLOW_SAMPLES[id], undefined, undefined, (plant, now) => {
      const time = now.tick / plant.ticksPerSecond / 3600;
      if (time <= 2 && now.tick % (plant.ticksPerSecond * 60) === 0) outs.push(inspect(plant, now).rodsOut * 1e5);
      if (hours.includes(time)) marks.set(time, inspect(plant, now));
    });
    return { ...result, outs, water: hours.map((hour) => Number(celsius(marks.get(hour)!.water).toFixed(1))), at: (hour: number) => marks.get(hour)! };
  }

  it('標準の値に、キセノンとホウ素の項目だけを足してある。違うのは、名前、始めの濃度、予定の操作', () => {
    expect(SLOW_SAMPLE_IDS).toEqual(['xenon-pit-1', 'xenon-day-1', 'boron-dilute-1']);
    const { name: _, schedule: __, ...values } = standard();
    const all = SLOW_SAMPLE_IDS.map((id) => {
      const { name, schedule, ...rest } = SLOW_SAMPLES[id];
      expect(rest).toEqual({ ...values, ...slowItems(rest.boron.start) });
      expect(plantOf(SLOW_SAMPLES[id]).slow).not.toBeNull();
      return [name, rest.boron.start, schedule];
    });
    expect(all).toEqual([
      ['止めた後のキセノン', 10, [{ at: 10, set: { scram: true } }]],
      ['負荷を下げて 1 日おく', 800, [{ at: 10, set: { load: 90 } }]],
      ['ホウ素を薄める', 800, [{ at: 10, set: { boron: 790 } }]],
    ]);
    // 選べる実験の一覧には、画面ができてから入れる（6.13 の 3）
    expect(SAMPLE_IDS.filter((id) => (SLOW_SAMPLE_IDS as readonly string[]).includes(id))).toEqual([]);
  });

  it('止めた後のキセノン: 2.83 時間後から 15.73 時間後まで、棒を全部抜いても臨界に届かない', () => {
    const { kinds, values, outs, at } = seen('xenon-pit-1', 40);
    expect(kinds).toEqual(['rods-out -', 'rods-out +']);
    expect(Object.values(values)).toEqual([2.83, 8.1, -753, 15.73].map((value, i) => expect.closeTo(value, i === 2 ? -1 : 1) as number));
    // 始めは +195 pcm。冷えたぶんで、いったん上がる
    const plant = plantOf(SLOW_SAMPLES['xenon-pit-1']);
    expect(inspect(plant, initialState(plant)).rodsOut * 1e5).toBeCloseTo(195, -1);
    expect(Math.max(...outs)).toBeCloseTo(1324, -1);
    expect(at(40).rodsOut * 1e5).toBeCloseTo(3115, -1);
  });

  it('負荷を下げて 1 日おく: 核分裂の出力は 90% のまま、水の温度が下がってから上がる', () => {
    const { kinds, water, at, state } = seen('xenon-day-1', 1 / 6, 4, 5, 40);
    expect(kinds).toEqual([]);
    expect(water).toEqual([311.4, 306.8, 306.8, 314.7]);
    expect(state.neutron).toBeCloseTo(0.9, 2);
    for (const hour of [4, 40]) expect(at(hour).power / 3e9).toBeCloseTo(0.9, 2);
  });

  it('ホウ素を薄める: 6.3 分後に 790 ppm に着き、出力は 100% へ戻って、水が温まる', () => {
    const { kinds, values, at, water } = seen('boron-dilute-1', 1 / 6, 0.5);
    expect(kinds).toEqual(['boron-arrived']);
    expect(values['核分裂の出力の最大 %']).toBeCloseTo(100.7, 1);
    expect(at(1 / 6).power / 3e9).toBeCloseTo(1, 3);
    expect([at(1 / 6).slow!.boron, at(1 / 6).reactivity.boron * 1e5]).toEqual([790, expect.closeTo(80, 9)]);
    expect(water[0]).toBe(311.6);
  });
});
