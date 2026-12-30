// 起動の原子炉の、外から来た状態と、直前の記録とのつながり（SHR-02・SHR-04・SHR-08。設計書 8.6、AD-37）
import { describe, expect, it } from 'vitest';
import { createSession, type HistoryRecord, initialState, inspect, type Plant, readStartup, restoreState, type State } from '../src/engine/pwr-only';
import { HOT_POWER } from '../src/engine/constants';
import { boilingMargin, stageOf } from '../src/engine/state';
import { acting, type Json, plantOf, put, startupJson, standard } from './helpers';
import { runTicks } from './run';

const plant = plantOf(startupJson());
const still = initialState(plant);
/** URL を通したのと同じく、文字にして読み戻した値 */
const sent = (state: State): Json => {
  const json: Json = JSON.parse(JSON.stringify(state));
  delete json.applied;
  return json;
};
const pass = (state: Json, of: Plant = plant): boolean => restoreState(of, state) !== null;
const isDropped = (of: Plant, before: State, state: State): boolean => createSession(of, { opening: { state, before } }).droppedBefore;

describe('外から来た状態（SHR-02）', () => {
  it('とても小さい出力も、ビットまで同じに受け渡せる。製品の記録は、直前の記録とつながる（SHR-01・SHR-04・SHR-08）', () => {
    const run = acting([[10, { rod: 42 }]]);
    const session = createSession(run);
    const records: HistoryRecord[] = [session.current];
    const step = (length: Parameters<typeof session.step>[0], times: number): void => {
      for (let i = 0; i < times; i += 1) {
        expect(session.step(length)).toBeNull();
        records.push(session.current as HistoryRecord);
      }
    };
    step(60, 3);
    session.control({ load: 0.01 });
    records.push(session.current as HistoryRecord);
    step(600, 5);
    session.control({ scram: true });
    records.push(session.current as HistoryRecord);
    step(1, 3);
    step(3600, 1);
    const stages = new Set<string | null>();
    for (const [i, { state, events, energy }] of records.entries()) {
      const read = restoreState(run, sent(state as State));
      expect(read).toStrictEqual(state);
      stages.add(stageOf(run, state as State));
      if (i === 0) continue;
      const opened = createSession(run, { opening: { state: read!, before: restoreState(run, sent(records[i - 1]!.state as State)) } });
      expect([opened.droppedBefore, opened.current.events, opened.current.energy]).toEqual([false, events, energy]);
    }
    expect([...stages].sort()).toEqual(['below', 'hot', 'rising']);
    expect(records.flatMap(({ events }) => events).map(({ kind }) => kind)).toEqual(['scheduled', 'critical', 'rod-arrived', 'scram']);
  });

  it('核分裂の出力は 1,000 倍、群は 100 倍まで。いままでの原子炉は、どちらも 10 倍までのまま', () => {
    const usual = plantOf(standard());
    const steady = initialState(usual);
    const groups = (state: State, level: number): Json => ({ ...sent(state), precursors: [level, ...state.precursors.slice(1)] });
    const decays = (state: State, level: number): Json => ({ ...sent(state), decay: [level, ...state.decay.slice(1)] });
    // 棒は臨界の位置に置く。深く入っていると、次の 1 刻みが計算できない
    const high = (neutron: number): Json => ({ ...sent(still), neutron, precursors: Array(6).fill(100), rod: 0.426 });
    expect([1000, 1001].map((neutron) => pass(high(neutron)))).toEqual([true, false]);
    expect([100, 101].flatMap((level) => [pass(groups(still, level)), pass(decays(still, level))])).toEqual([true, true, false, false]);
    expect([10, 10.1].map((neutron) => pass({ ...sent(steady), neutron }, usual))).toEqual([true, false]);
    expect([10, 10.1].flatMap((level) => [pass(groups(steady, level), usual), pass(decays(steady, level), usual)])).toEqual([true, true, false, false]);
  });

  it('自動スクラムを切り、ドップラーを 0 にして棒を全部抜くと、出力が定格の 100 倍を超え、沸騰の端を行き過ぎる。どの状態も受け渡せる', () => {
    const run = acting([[10, { rod: 0, autoScram: false }]], put('core.doppler', 0));
    let [top, last] = [still, still];
    runTicks(run, 200, (state) => {
      if (state.neutron > top.neutron) top = state;
      last = state;
    });
    expect([top.neutron > 100, inspect(run, last).end, inspect(run, last).boilingMargin < 0]).toEqual([true, 'boiling', true]);
    for (const state of [top, last]) expect(restoreState(run, sent(state))).toStrictEqual(state);
  });

  it('沸騰の端から行き過ぎてよいのは 10 K まで。いままでの原子炉は 2 K のまま', () => {
    // 圧力だけを下げて、沸点を、炉心の出口の温度より低くする
    const over = (of: Plant, kelvin: number): boolean => {
      const start = initialState(of);
      let [low, high] = [2e6, 15e6];
      for (let i = 0; i < 80; i += 1) {
        const pressure = (low + high) / 2;
        if (boilingMargin(of, { ...start, pressure }) < -kelvin) low = pressure;
        else high = pressure;
      }
      return pass({ ...sent(start), pressure: high, boilingPressure: high }, of);
    };
    expect([1.9, 9.9, 10.1].map((kelvin) => over(plant, kelvin))).toEqual([true, true, false]);
    const usual = plantOf(standard());
    expect([1.9, 2.1].map((kelvin) => over(usual, kelvin))).toEqual([true, false]);
  });

  it('負荷は 10% まで。起動の条件のスクラムは、起動の原子炉だけで受け付ける（STP-17・PHY-29）', () => {
    const loaded = (load: number, goal = load): Json => ({ ...sent(still), load, controls: { ...still.controls, load: goal } });
    expect([loaded(0.1), loaded(0.1001, 0.1), loaded(0.1, 0.1001), loaded(-0.01, 0)].map((state) => pass(state))).toEqual([true, false, false, false]);
    const tripped = (state: State, reason: string): Json => ({ ...sent(state), tick: 200, scram: { reason, tick: 100 } });
    for (const reason of ['startup-power', 'power', 'high-pressure', 'low-pressure', 'low-flow', 'manual']) expect(pass(tripped(still, reason)), reason).toBe(true);
    const usual = plantOf(standard());
    expect([pass(tripped(initialState(usual), 'startup-power'), usual), pass(tripped(initialState(usual), 'power'), usual)]).toEqual([false, true]);
    expect(pass({ ...sent(still), controls: { ...still.controls, boron: 800 } })).toBe(false);
  });

  it('極端に小さい出力も、読み出しが有限なら受け付ける（4B-01）', () => {
    const tiny = restoreState(plant, { ...sent(still), neutron: 5e-324 });
    expect(tiny && readStartup(plant, tiny)?.tenfold).toBeNull();
  });
});

describe('段の境をまたいだ記録は、つながらない（AD-37、設計書 8.6）', () => {
  const rho = (state: State): number => inspect(plant, state).reactivity.total;
  const second = (state: State): State => {
    const session = createSession(plant, { opening: { state } });
    expect(session.step(0.1)).toBeNull();
    return session.current.state;
  };
  /** `of` が大きくなるほど `value` が増えるとき、0.1 秒後の `value` が `goal` になる、直前の状態。上と下の両側を返す */
  function around(make: (x: number) => State, value: (state: State) => number, goal: number, from: number, to: number): readonly [low: State, high: State] {
    let [low, high] = [from, to];
    for (let i = 0; i < 200; i += 1) {
      const middle = (low + high) / 2;
      if (middle === low || middle === high) break;
      if (value(second(make(middle))) < goal) low = middle;
      else high = middle;
    }
    return [make(low), make(high)];
  }
  const warm = (rod: number, neutron: number, water = still.water): State => ({ ...still, tick: 2000, neutron, precursors: Array<number>(6).fill(neutron), rod, water, controls: { ...still.controls, rod } });
  /** 2 つの直前の状態から進めた記録の、段と、もう一方の側へずらしたときにつながるか */
  const check = (pair: readonly State[], shift: (state: State, side: number) => State): readonly unknown[] =>
    pair.map((before, i) => {
      const state = second(before);
      const shifted = shift(state, i === 0 ? 1 : -1);
      return [stageOf(plant, state), isDropped(plant, before, state), stageOf(plant, shifted), isDropped(plant, before, shifted)];
    });
  /** 水の温度を、許す差（1 億分の 1 K）の中でずらす。冷えると反応度が上がる */
  const cool = (state: State, side: number): State => ({ ...state, water: state.water - side * 5e-9 });
  const scale = (state: State, side: number): State => ({ ...state, neutron: state.neutron * (1 + side * 5e-10) });

  it('反応度の符号（`below` と `rising`）。どちら向きにも、つながらない', () => {
    const pair = around((x) => warm(0.42, 1e-6, still.water + 5 - x), rho, 0, 0, 5);
    expect(pair.map((before) => Math.abs(rho(second(before))) < 1e-13)).toEqual([true, true]);
    expect(check(pair, cool)).toEqual([['below', false, 'rising', true], ['rising', false, 'below', true]]);
  });

  it.each([[0.43, 'below'], [0.42, 'rising']] as const)('核分裂の出力 0.01%%（棒 %d。`%s` と `hot`）。どちら向きにも、つながらない', (rod, stage) => {
    const pair = around((x) => warm(rod, x), ({ neutron }) => neutron, HOT_POWER, 0.5e-4, 2e-4);
    expect(check(pair, scale)).toEqual([[stage, false, 'hot', true], ['hot', false, stage, true]]);
  });

  it('熱が出ている間は、反応度の符号が違っても、つながる。落ち着いた原子炉の反応度は、0 のごく近くなので', () => {
    const pair = around((x) => warm(0.42, 1e-3, still.water + 5 - x), rho, 0, 0, 5);
    const signs = pair.map((before, i) => [rho(second(before)) < 0, rho(cool(second(before), i === 0 ? 1 : -1)) < 0]);
    expect(signs).toEqual([[true, false], [false, true]]);
    expect(check(pair, cool)).toEqual([['hot', false, 'hot', false], ['hot', false, 'hot', false]]);
  });
});
