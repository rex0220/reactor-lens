// 沸騰水型の区間・履歴・操作・収支（ENG-03・ENG-04・PHY-07・PHY-25・STP-02・STP-05・STP-08・STP-15・STP-16。設計書 7.5・7.6）
import { describe, expect, it } from 'vitest';
import { advance, createSession, initialState, inspect, isMajor, type State as AnyState, stateAt, withControls } from '../../src/engine';
import type { Energy, Glance } from '../../src/engine/bwr';
import { rangeEnd } from '../../src/engine/reactors';
import type { PlantEvent } from '../../src/engine/bwr/tick';
import { balancedVoid } from '../../src/engine/bwr/void';
import type { BwrChange, BwrPlant } from '../../src/engine/definition/bwr-compile';
import { isDeepFrozen, plantOf, standard as pwrJson } from '../helpers';
import { bwr, chooser, kindsOf, named, runTicks } from './helpers';

const plant = bwr();
const start = initialState(plant);
const scrammed = createSession(plant);
scrammed.step(1);
scrammed.control({ flow: 0.8 });
scrammed.control({ scram: true });

describe('操作（STP-07・STP-15・STP-16）', () => {
  it('範囲の中の値を受け付け、変わった項目だけを記録する', () => {
    const session = createSession(plant);
    expect(session.control({ rod: 0.145, flow: 1, valve: null })).toMatchObject({ kind: 'changed', change: { rod: 0.145 } });
    expect(session.current).toMatchObject({ position: 1, cause: { kind: 'control', change: { rod: 0.145 } }, events: [], energy: null });
    expect(session.control({ rod: 0.145, valve: null })).toEqual({ kind: 'unchanged' });
    expect(session.control({ valve: 0.95 }).kind).toBe('changed');
    expect(session.control({ valve: -0 }).kind).toBe('changed');
    expect(Object.is((session.current.state as typeof start).controls.valve, 0)).toBe(true); // -0 は 0 にそろえる
    expect(session.control({ valve: null })).toMatchObject({ kind: 'changed', change: { valve: null } });
    expect(session.current.state.tick).toBe(0);
  });

  it('範囲の外の値、知らない項目、加圧水型の操作、`scram` とほかの組は、例外', () => {
    const wrong: Record<string, unknown>[] = [
      { rod: -0.01 }, { rod: 1.01 }, { rod: null }, { flow: 0.59 }, { flow: 1.021 }, { flow: null }, { valve: -0.01 }, { valve: 1.11 }, { valve: '1' }, { valve: false },
      { autoScram: 1 }, { scram: false }, { load: 0.9 }, { pump: false }, { pumpSpeed: 1 }, { boron: 800 }, { type: 'bwr' }, { toString: 1 }, { scram: true, flow: 0.8 }, { scram: true, valve: null },
    ];
    for (const change of wrong) expect(() => withControls(plant, start, change as BwrChange), JSON.stringify(change)).toThrow(RangeError);
    for (const change of [{ rod: 0 }, { rod: 1 }, { flow: 0.6 }, { flow: 1.02 }, { valve: 0 }, { valve: 1.1 }]) expect(withControls(plant, start, change).kind).toBe('changed');
  });

  it('手動のスクラムは、棒の目標を 100%、弁を自動に書き換え、できごとを付ける（P49）', () => {
    const session = createSession(plant);
    session.control({ valve: 0.9, rod: 0.1, flow: 0.7 });
    session.control({ scram: true });
    expect(session.current).toMatchObject({
      cause: { kind: 'control', change: { scram: true } },
      events: [{ kind: 'scram', tick: 0, reason: 'manual' }],
      state: { rod: 0.15, scram: { reason: 'manual', tick: 0 }, controls: { rod: 1, flow: 0.7, valve: null, autoScram: true } },
    });
    expect(isDeepFrozen(session.current)).toBe(true);
    expect(session.control({ scram: true })).toEqual({ kind: 'unchanged' });
  });

  it('スクラムの後は、棒と、数の弁を断る。流量と自動スクラムは変えられる（STP-16）', () => {
    const { state } = scrammed.current;
    for (const change of [{ rod: 0.5 }, { rod: 1 }, { valve: 0.5 }, { valve: 0 }, { rod: 0.5, flow: 0.6 }, { valve: 0.9, flow: 0.6 }]) expect(withControls(plant, state as typeof start, change), JSON.stringify(change)).toEqual({ kind: 'refused', reason: 'scrammed' });
    expect(withControls(plant, state as typeof start, { valve: null })).toEqual({ kind: 'unchanged' });
    expect(withControls(plant, state as typeof start, { valve: null, flow: 0.6 })).toMatchObject({ kind: 'changed', change: { flow: 0.6 } });
    expect(withControls(plant, state as typeof start, { autoScram: false })).toMatchObject({ kind: 'changed', state: { controls: { rod: 1, flow: 0.8, valve: null, autoScram: false } } });
  });

  it('スクラムの後の予定の操作は、棒・数の弁・スクラムだけを飛ばし、そのことをできごとに書く', () => {
    const on = bwr(['schedule', [{ at: 1, set: { scram: true } }, { at: 2, set: { rod: 0, flow: 80 } }, { at: 3, set: { valve: 90, autoScram: false } }, { at: 4, set: { valve: null, flow: 90 } }, { at: 5, set: { scram: true } }]]);
    const session = createSession(on);
    const seen: PlantEvent[] = [];
    while (session.current.state.tick < 1400) {
      session.step(1);
      seen.push(...session.current.events);
    }
    const scheduled = seen.flatMap((event) => (event.kind === 'scheduled' ? [[event.tick, event.skipped]] : []));
    expect(scheduled).toEqual([[200, []], [400, ['rod']], [600, ['valve']], [800, []], [1000, ['scram']]]);
    expect(seen.filter(({ kind }) => kind === 'scram')).toEqual([{ kind: 'scram', tick: 200, reason: 'manual' }]);
    expect((session.current.state as typeof start).controls).toEqual({ rod: 1, flow: 0.9, valve: null, autoScram: false });
  });

  it('炉型の違う原子炉と状態を渡すと、例外（AD-39）', () => {
    const pwr = plantOf(pwrJson());
    expect(() => advance(plant as never, initialState(pwr) as never, 1)).toThrow(TypeError);
    expect(() => advance(pwr as never, start as never, 1)).toThrow(TypeError);
    expect(() => inspect(plant as never, initialState(pwr) as never)).toThrow(TypeError);
    expect(() => withControls(pwr, initialState(pwr), { flow: 0.8 } as never)).toThrow(RangeError);
  });
});

describe('炉型の違う状態（3C-04）', () => {
  it('履歴の始まりにも、直前の記録にも、同じ時刻の状態としても、受け取らない', () => {
    const pwr = plantOf(pwrJson());
    const pairs = [[plant, start, initialState(pwr)], [pwr, initialState(pwr), start]] as unknown as readonly (readonly [BwrPlant, typeof start, typeof start])[];
    for (const [on, own, other] of pairs) {
      const calls = [() => createSession(on, { opening: { state: other } }), () => createSession(on, { opening: { state: own, before: other } }), () => stateAt(on, other, 0), () => stateAt(on, other, 20), () => rangeEnd(on, other), () => inspect(on, other), () => advance(on, other, 1)];
      for (const call of calls) expect(call).toThrow(TypeError);
      expect(createSession(on, { opening: { state: own } }).current.state).toBe(own);
      expect(stateAt(on, own, 0)).toBe(own);
    }
  });
});

describe('区間（ENG-04・STP-02）', () => {
  it('大きなできごとは、スクラム・逃がし弁が開いた・範囲の端の 3 つ。着いたことでは終わらない', () => {
    const kinds = ['scheduled', 'rod-arrived', 'flow-arrived', 'valve-arrived', 'relief-open', 'relief-close', 'scram', 'range-end'] as const;
    expect(kinds.filter((kind) => isMajor({ kind } as PlantEvent))).toEqual(['relief-open', 'scram', 'range-end']);
  });

  it.each([
    ['流量を下げる', bwr(['schedule', [{ at: 10, set: { flow: 60 } }]])],
    ['弁を絞ってスクラム', bwr(['schedule', [{ at: 10, set: { valve: 95 } }]])],
    ['逃がし弁が開いて閉じる', bwr(['start.autoScram', false], ['schedule', [{ at: 10, set: { valve: 60 } }, { at: 70, set: { valve: null } }]])],
  ])('%s: 1 時間の区間は、短い区間の繰り返しと、ビットまで同じ', (_, on) => {
    const walk = (length: 1 | 60 | 3600) => {
      const session = createSession(on);
      const events: PlantEvent[] = [];
      while (session.current.state.tick < 720_000 && !session.step(length)) events.push(...session.current.events);
      return { state: session.current.state, events };
    };
    const long = walk(3600);
    expect(long.state.tick).toBe(720_000);
    for (const length of [1, 60] as const) expect(walk(length), String(length)).toStrictEqual(long);
  });

  it('「次のできごとまで」は、予定の操作の直前、スクラム、1 時間の目盛りで止まる', () => {
    const session = createSession(bwr(['schedule', [{ at: 10, set: { valve: 95 } }]]));
    expect(session.nextEvent()).toEqual({ kind: 'scheduled' });
    expect(session.current.state.tick).toBe(2000);
    expect(session.nextEvent()).toEqual({ kind: 'event' });
    expect(kindsOf(session.current.events)).toEqual(['scheduled', 'valve-arrived', 'scram high-pressure']);
    expect(session.nextEvent()).toEqual({ kind: 'mark' });
    expect(session.current.state.tick).toBe(720_000);
  });

  it('範囲の端に着いたら、先へ進まず、戻れる', () => {
    const session = createSession(plant);
    session.control({ valve: 1.1 });
    while (!session.step(60));
    expect(session.step(60)).toEqual({ kind: 'at-end', reason: 'depressurized' });
    expect(named(session.current.events as PlantEvent[])).toEqual(['valve-arrived 40.000', 'range-end depressurized 51.915']);
    expect([session.stepBack(), session.current.state.tick]).toEqual([true, 0]);
  });
});

describe('エネルギーの収支（PHY-07・PHY-25）', () => {
  it('出た熱は、出ていった熱とたまった熱に等しい。逃がし弁が開いている間も、スクラムの後も', () => {
    const cases: [BwrPlant, BwrChange, readonly (keyof Energy)[]][] = [
      [plant, { flow: 0.6 }, ['turbine']],
      [bwr(['start.autoScram', false]), { valve: 0.3 }, ['turbine', 'relief']],
      [plant, { scram: true }, ['turbine', 'bypass']],
      [bwr(['core.decayHeat', false]), { scram: true }, ['turbine', 'bypass']],
    ];
    for (const [on, change, used] of cases) {
      const session = createSession(on);
      session.control(change);
      const total: Record<string, number> = {};
      while (session.current.state.tick < 600 * 200) {
        if (session.step(60)) break;
        const energy = session.current.energy as Energy;
        const { fission, decay, turbine, bypass, relief, fuel, steam, water, residual } = energy;
        expect(Math.abs(fission + decay - turbine - bypass - relief - fuel - steam - water - residual)).toBeLessThan(1e-3);
        expect(Math.abs(residual)).toBeLessThan(3e9 * 60 * 1e-9); // 定格の 1 分ぶんの熱の、10 億分の 1
        for (const [name, value] of Object.entries(energy)) total[name] = (total[name] ?? 0) + value;
      }
      for (const name of ['turbine', 'bypass', 'relief'] as const) expect((total[name] as number) > 0, `${JSON.stringify(change)} ${name}`).toBe(used.includes(name));
      expect((total.decay as number) > 0).toBe(on.definition.core.decayHeat);
    }
  });

  it('区間の収支は、刻みごとの読み出しを足したものと合う', () => {
    const on = bwr(['start.autoScram', false], ['schedule', [{ at: 0.1, set: { valve: 30 } }]]);
    const names = ['decayPower', 'turbine', 'relief'] as const;
    const sums = { decayPower: 0, turbine: 0, relief: 0 };
    runTicks(on, 60, (state, before) => {
      const [from, to] = [inspect(on, before), inspect(on, state)];
      for (const name of names) sums[name] += ((from[name] + to[name]) / 2) * 0.005;
    });
    const session = createSession(on);
    const made = { decayPower: 0, turbine: 0, relief: 0 };
    while (session.current.state.tick < 12_000) {
      session.step(60);
      const { decay, turbine, relief } = session.current.energy as Energy;
      made.decayPower += decay;
      made.turbine += turbine;
      made.relief += relief;
    }
    for (const name of names) expect(Math.abs(made[name] / sums[name] - 1), name).toBeLessThan(1e-5);
  });
});

describe('読み出しと、1 刻みごとに見る値（PHY-18）', () => {
  it('2 つは同じ値で、内訳の合計も合う', () => {
    const { pick, random } = chooser(3);
    const session = createSession(bwr(['start.autoScram', false]));
    for (let i = 0; i < 30; i += 1) {
      session.control(pick<BwrChange>([{ rod: random() * 0.3 }, { flow: 0.6 + 0.42 * random() }, { valve: null }, { valve: 0.8 + 0.3 * random() }, { autoScram: false }]));
      let glance: Glance | null = null;
      session.startStep(1, { onTick: (now) => { glance = now; } }).next();
      const seen = glance as unknown as Glance;
      const { state } = session.current;
      const readings = inspect(session.plant, state);
      const { rods, doppler, void: bubbles, total } = readings.reactivity;
      expect(total).toBeCloseTo(rods + doppler + bubbles, 15);
      expect(seen).toEqual({ tick: state.tick, power: readings.power, neutron: state.neutron, reactivity: readings.reactivity, fuel: state.fuel, rod: state.rod, void: state.void, heat: readings.fuelToWater / 3e9, flow: state.flow, pressure: state.pressure });
      expect(readings.balancedVoid).toBe(balancedVoid(session.plant.bubbles, seen.heat, seen.flow, seen.pressure));
      expect(readings.exitQuality).toBeCloseTo((0.129 * seen.heat) / seen.flow, 12);
      expect(readings.decayPower).toBeLessThan(readings.power);
      expect(readings.steamToWater).toBeCloseTo(2458.4 * (state.pressure - state.boilingPressure), 0);
    }
  });

  it('読み出しは凍結してあり、有限で、炉型の名前を持つ', () => {
    const readings = inspect(plant, start);
    expect(isDeepFrozen(readings)).toBe(true);
    expect(readings.type).toBe('bwr');
    const { type } = readings as { type: AnyState['type'] };
    expect(type).toBe('bwr');
  });
});
