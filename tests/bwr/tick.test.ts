// 沸騰水型の 1 刻み（PHY-17〜25・STP-15・STP-16・ENG-07、TST-14。設計書 7.4・7.5）
import { describe, expect, it } from 'vitest';
import { initialState, inspect } from '../../src/engine';
import { travelIn } from '../../src/engine/bwr/rods';
import { applyChange, currentReactivity, rangeEnd, type State } from '../../src/engine/bwr/state';
import { advanceTick, type PlantEvent } from '../../src/engine/bwr/tick';
import { balancedVoid } from '../../src/engine/bwr/void';
import { type BwrPlant, compileBwr } from '../../src/engine/definition/bwr-compile';
import type { BwrDefinition } from '../../src/engine/definition/bwr-types';
import { bwr, bwrJson, kindsOf, named, runTicks, tick } from './helpers';

const plant = bwr();
const start = initialState(plant);
const MPA = 1e6;
/** 操作の値を変えた状態 */
const control = (state: State, change: Partial<State['controls']>): State => ({ ...state, controls: { ...state.controls, ...change } });
const free = control(start, { autoScram: false });

describe('決まった速さで動くもの（PHY-21・STP-16）', () => {
  it.each([
    ['rod', { rod: 0.145 }, 0.95, 'rod-arrived'],
    ['flow', { flow: 0.6 }, 40, 'flow-arrived'],
    ['flow', { flow: 1.02 }, 2, 'flow-arrived'],
    ['valve', { valve: 0.95 }, 20, 'valve-arrived'],
  ] as const)('%s を %j へ。%d 秒で着き、できごとは 1 つだけ', (name, change, seconds, kind) => {
    let state = control(free, change);
    const from = state[name];
    const goal = Object.values(change)[0] as number;
    const seen: PlantEvent[] = [];
    const ticks = Math.round(seconds * 200);
    for (let i = 1; i <= ticks + 100; i += 1) {
      const next = tick(plant, state);
      ({ state } = next);
      seen.push(...next.events);
      if (i < ticks) expect(Math.abs(state[name] - (from + ((goal - from) * i) / ticks))).toBeLessThan(1e-10);
      if (i === ticks - 1) expect(seen).toEqual([]);
    }
    expect(state[name]).toBe(goal);
    expect(kindsOf(seen)).toEqual([kind]);
    expect(Math.abs((seen[0]?.tick as number) - ticks)).toBeLessThan(1e-5);
  });

  it('いまの開きのまま、圧力の調整だけを切っても、何も動かない', () => {
    const { state, events } = runTicks(plant, 60, () => {}, control(free, { valve: start.valve }));
    expect(events).toEqual([]);
    expect(Math.abs(state.neutron - 1)).toBeLessThan(1e-9);
  });

  it('調整に戻すと、弁は 0.3 秒の遅れで、目標へ動く', () => {
    let state: State = { ...free, valve: 0.7, pressure: 7.03 * MPA };
    for (let i = 0; i < 20; i += 1) ({ state } = tick(plant, state)); // 0.1 秒
    // 目標は 1 のあたり。残りは e^(−1/3) 倍。圧力が少し上がる分だけ、先に進む
    expect(state.valve).toBeGreaterThan(1 - 0.3 * Math.exp(-1 / 3));
    expect(state.valve).toBeLessThan(1 - 0.3 * Math.exp(-1 / 3) + 0.03);
  });

  it('刻みの途中で着いたら、その時刻を付け、早い順に並べる', () => {
    const state: State = { ...control(free, { rod: 0.5, flow: 0.8, valve: 0.5 }), rod: 0.5 + (0.005 / 190) * 0.9, flow: 0.8 + 5e-5 * 0.2, valve: 0.5 + 1.25e-5 * 0.6 };
    const { state: next, events } = tick(plant, state);
    expect([next.rod, next.flow, next.valve]).toEqual([0.5, 0.8, 0.5]);
    expect(events).toEqual([{ kind: 'flow-arrived', tick: expect.closeTo(0.2, 9) }, { kind: 'valve-arrived', tick: expect.closeTo(0.6, 9) }, { kind: 'rod-arrived', tick: expect.closeTo(0.9, 9) }]);
  });

  it('流量が動いている間、泡は、刻みの半ばの流量で釣り合う値を追いかける', () => {
    // 釣り合っているので、ほかの値はまだ動かない。流量は 1 秒に 1%、半ばでは 0.0025% 下がっている
    const { state } = tick(plant, control(free, { flow: 0.6 }));
    const goal = balancedVoid(plant.bubbles, 1, 1 - 2.5e-5, start.pressure);
    expect(goal).toBeGreaterThan(start.void);
    expect((state.void - start.void) / (((goal - start.void) / 0.7) * 0.005)).toBeCloseTo(1, 6);
  });

  it('同じ時刻に重なったできごとは、棒、流量、弁、範囲の端の順に並べる', () => {
    // 残りを、1 刻みで動ける量より、丸めとみなす分だけ大きくすると、どれも刻みの終わりちょうどに着く
    const late = 1 + 5e-7;
    const state: State = { ...control(free, { rod: 0.5, flow: 0.8, valve: 0.5 }), rod: 0.5 + (0.005 / 190) * late, flow: 0.8 + 5e-5 * late, valve: 0.5 + 1.25e-5 * late, pressure: 8.5799999 * MPA, boilingPressure: 8.5799999 * MPA, fuel: 1200 };
    const { events } = tick(plant, state);
    expect(events).toEqual([{ kind: 'rod-arrived', tick: 1 }, { kind: 'flow-arrived', tick: 1 }, { kind: 'valve-arrived', tick: 1 }, { kind: 'range-end', tick: 1, reason: 'pressure' }]);
  });
});

describe('自動スクラム（PHY-22・PHY-23・P49）', () => {
  const near = (change: Partial<State>, controls: Partial<State['controls']> = {}): State => ({ ...control(start, controls), ...change });

  it('出力 118%。すぐ手前では働かず、越えた刻みで働く。時刻は、刻みの中でまっすぐ補う', () => {
    const calm = tick(plant, near({ neutron: 1.17 }));
    expect(calm.state.scram).toBeNull();
    // 棒を多く抜いてあるので、出力が上がり続ける
    const rising = (neutron: number): State => near({ neutron, rod: 0.05, controls: { ...start.controls, rod: 0.05 } });
    let state = rising(1.1);
    let before = state;
    while (!state.scram) {
      before = state;
      ({ state } = tick(plant, state));
    }
    expect(before.neutron).toBeLessThanOrEqual(1.18);
    expect(state.neutron).toBeGreaterThan(1.18);
    expect(state.scram.reason).toBe('power');
    expect(state.scram.tick).toBeCloseTo(before.tick + (1.18 - before.neutron) / (state.neutron - before.neutron), 9);
  });

  it('圧力 7.29 MPa。2 つが同じ刻みで越えたら、早いほうをわけにする', () => {
    const high = near({ pressure: 7.2899 * MPA, boilingPressure: 7.2899 * MPA, valve: 0.2 }, { valve: 0.2 });
    const alone = tick(plant, high);
    expect(kindsOf(alone.events)).toEqual(['scram high-pressure']);
    expect(alone.events[0]?.tick).toBeCloseTo((7.29 * MPA - high.pressure) / (alone.state.pressure - high.pressure), 9);
    // 初めから出力が高ければ、刻みの初めに、出力高で働く
    const both = tick(plant, { ...high, neutron: 1.3 });
    expect(both.events).toEqual([{ kind: 'scram', tick: 0, reason: 'power' }]);
  });

  it('自動スクラムを切っておけば働かず、入れ直すと、その刻みの初めに働く', () => {
    const high = near({ neutron: 1.3, precursors: start.precursors.map(() => 1.3) }, { autoScram: false });
    const passed = tick(plant, high).state;
    expect(passed.scram).toBeNull();
    const again = tick(plant, control(passed, { autoScram: true }));
    expect(again.state.scram).toEqual({ reason: 'power', tick: 1 });
  });

  it('越えたまま自動スクラムを入れ直すと、わけのほかは、手でスクラムしたのと、ビットまで同じ（3C-01）', () => {
    // 弁を手で絞り、棒も動いている途中で、出力高・圧力高のそれぞれを越えている
    const moving = { rod: 0.1, flow: 0.7, valve: 0.6, autoScram: false } as const;
    const cases = [['power', { neutron: 1.3, precursors: start.precursors.map(() => 1.3), valve: 0.8 }], ['high-pressure', { pressure: 7.5 * MPA, boilingPressure: 7.4 * MPA, valve: 0.8 }]] as const;
    for (const [reason, change] of cases) {
      const high = tick(plant, near(change, moving)).state;
      expect(reason === 'power' ? high.neutron > 1.18 : high.pressure > 7.29 * MPA).toBe(true);
      const run = (from: State): { state: State; heats: unknown; events: PlantEvent[] } => {
        const first = tick(plant, from);
        const { state, events } = runTicks(plant, 5, () => {}, first.state);
        return { state, heats: first.heats, events: [...first.events, ...events] };
      };
      const auto = run(control(high, { autoScram: true }));
      const manual = run({ ...applyChange(high, { scram: true }), controls: { ...applyChange(high, { scram: true }).controls, autoScram: true } });
      expect(auto.events[0]).toEqual({ kind: 'scram', tick: high.tick, reason });
      expect(auto.events.slice(1)).toEqual(manual.events);
      expect(auto.heats).toStrictEqual(manual.heats);
      expect({ ...auto.state, scram: null }).toStrictEqual({ ...manual.state, scram: null });
      expect([auto.state.scram, manual.state.scram]).toEqual([{ reason, tick: high.tick }, { reason: 'manual', tick: high.tick }]);
    }
    // 弁を通る蒸気が 25% より少なければ、その刻みの熱も、復水器への弁へ数える
    const low = tick(plant, control(near({ neutron: 1.3, valve: 0.1 }, moving), { autoScram: true }));
    expect([low.heats.turbine, low.heats.bypass > 0]).toEqual([0, true]);
  });

  it('越えたまま自動スクラムを入れ直した刻みに、ちょうど逃がし弁も開けば、逃がし弁を先に並べる（3F-02）', () => {
    // 圧力が、開く値とちょうど同じ。弁を絞っているので、この刻みで超える
    const at = { ...start, tick: 2000, pressure: 7.72 * MPA, boilingPressure: 7.72 * MPA, valve: 0.6 };
    for (const [reason, neutron] of [['high-pressure', 1], ['power', 1.3]] as const) {
      const { events } = tick(plant, control({ ...at, neutron }, { valve: 0.6 }));
      expect(events).toEqual([{ kind: 'relief-open', tick: 2000 }, { kind: 'scram', tick: 2000, reason }]);
    }
    // 開くのが少しでも後なら、スクラムが先
    const { events } = tick(plant, control({ ...at, pressure: 7.7199 * MPA }, { valve: 0.6 }));
    expect([events.map(({ kind }) => kind), events[0]!.tick, events[1]!.tick > 2000]).toEqual([['scram', 'relief-open'], 2000, true]);
  });

  it('スクラムした刻みで、棒は止まり、弁は残りの時間だけ自動で動き、操作の値が書き換わる', () => {
    const state = near({ pressure: 7.2875 * MPA, boilingPressure: 7.2875 * MPA, valve: 0.2 }, { valve: 0.1, rod: 0.1, flow: 0.7 });
    const { state: next, events } = tick(plant, state);
    const at = events[0]?.tick as number;
    expect([at > 0.05, at < 0.95]).toEqual([true, true]);
    expect(next.rod).toBeCloseTo(0.15 - (0.005 / 190) * at, 14);
    // 手で動く分（1 秒に 0.25%）の後、目標 110% へ、0.3 秒の遅れで
    const moved = 0.2 - 1.25e-5 * at;
    expect(next.valve).toBeCloseTo(moved + ((1.1 - moved) / 0.3) * (1 - at) * 0.005, 12);
    expect(next.controls).toEqual({ rod: 1, flow: 0.7, valve: null, autoScram: true });
    expect(next.flow).toBeCloseTo(1 - 5e-5, 14); // 流量は、変わらず動き続ける
  });

  it('スクラムの後、棒は表の速さで入り、着いたことはできごとにしない。流量が着いたことは、できごとにする', () => {
    const scram = { reason: 'manual', tick: -0.37 } as const;
    let state: State = { ...start, rod: 0.02, scram, controls: { rod: 1, flow: 0.99, valve: null, autoScram: true } };
    const seen: PlantEvent[] = [];
    while (state.tick < 800) {
      const next = tick(plant, state);
      ({ state } = next);
      seen.push(...next.events);
      const seconds = (state.tick + 0.37) / 200;
      expect(Math.abs(state.rod - (seconds >= 3.08 ? 1 : Math.min(0.02 + travelIn(seconds), 1)))).toBeLessThan(1e-12);
      if (seconds >= 3.08) expect(state.rod).toBe(1);
    }
    expect(named(seen)).toEqual(['flow-arrived 1.000']);
  });

  it('蒸気が定格の 25% を下回った刻みから、復水器への弁に替わり、発電が 0 になる（P59）', () => {
    let state: State = { ...start, scram: { reason: 'manual', tick: 0 }, controls: { ...start.controls, rod: 1 } };
    let changes = 0;
    let wasOn = true;
    for (let i = 0; i < 6000; i += 1) {
      const { state: next, heats } = tick(plant, state);
      const isOn = heats.turbine > 0;
      expect([heats.turbine, heats.bypass].filter((heat) => heat === 0)).toHaveLength(1);
      expect(heats.turbine + heats.bypass >= 0.25 * 3e9 * 0.005).toBe(isOn);
      if (isOn !== wasOn) changes += 1;
      wasOn = isOn;
      state = next;
      const readings = inspect(plant, state);
      expect(readings.electric > 0).toBe(readings.turbine > 0);
      expect([readings.turbine, readings.bypass].filter((heat) => heat === 0)).toHaveLength(1);
      expect((readings.turbine + readings.bypass) / ((3e9 * state.valve * state.pressure) / (7.03 * MPA))).toBeCloseTo(1, 12);
      expect(readings.electric).toBeCloseTo(readings.turbine / 3, 3);
    }
    expect([changes, wasOn]).toEqual([1, false]);
    // 止まる前なら、同じ蒸気の量でも、タービンへ行く
    expect(inspect(plant, { ...start, valve: 0.1 }).turbine).toBeCloseTo(3e8, 0);
  });

  it('いったん 0 になった発電も、圧力の調整で弁が開いて、蒸気が 25% を超えれば戻る（P68）', () => {
    const low = runTicks(plant, 600, () => {}, control(start, { flow: 0.6, rod: 0.4 })).state;
    const turns: string[] = [];
    let wasOn = true;
    runTicks(plant, 660, (state) => {
      const { electric } = inspect(plant, state);
      if (electric > 0 !== wasOn) turns.push(`${electric > 0 ? '戻る' : '0'} ${(state.tick / 200).toFixed(2)}`);
      wasOn = electric > 0;
    }, control(low, { valve: 0 }));
    expect(turns).toMatchInlineSnapshot(`
      [
        "0 635.49",
        "戻る 635.55",
        "0 639.13",
      ]
    `);
  });
});

describe('逃がし弁と範囲の端（PHY-24・PHY-25）', () => {
  it('弁を閉め続けると、7.72 MPa で逃がし弁が開く。戻すと閉じる。時刻は、またいだ所', () => {
    const watched: State[] = [];
    const { events } = runTicks(plant, 200, (state) => { watched.push(state); }, control(free, { valve: 0.7 }));
    const open = events.find(({ kind }) => kind === 'relief-open') as PlantEvent;
    const [before, after] = [watched[Math.floor(open.tick) - 1], watched[Math.floor(open.tick)]] as [State, State];
    expect([before.pressure <= 7.72 * MPA, after.pressure > 7.72 * MPA]).toEqual([true, true]);
    expect(open.tick).toBeCloseTo(before.tick + (7.72 * MPA - before.pressure) / (after.pressure - before.pressure), 9);
    const back = runTicks(plant, 400, () => {}, control(watched.at(-1) as State, { valve: null }));
    expect(kindsOf(back.events)).toContain('relief-close');
    expect(back.state.pressure).toBeLessThan(7.72 * MPA);
  });

  /** 範囲の端に着く組。1 刻み前には、着いていない */
  const ENDS = {
    prompt: [bwr(['core.void', 100], ['core.doppler', 0], ['start.power', 10], ['start.autoScram', false]), { rod: 0 }],
    pressure: [bwr(['start.autoScram', false]), { valve: 0 }],
    depressurized: [plant, { valve: 1.1 }],
    fuel: [bwr(['core.void', 0], ['core.doppler', 0], ['start.autoScram', false], ['core.fuelTemperature', 782.8]), { rod: 0 }],
  } as const;
  it.each(Object.entries(ENDS))('%s: 着いた刻みで終わり、わけを返す', (reason, [on, change]) => {
    let last: State | null = null;
    const { state, events } = runTicks(on as BwrPlant, 1800, (_, before) => { last = before; }, control(initialState(on as BwrPlant), change));
    expect(events.at(-1)).toEqual({ kind: 'range-end', tick: state.tick, reason });
    expect([rangeEnd(on as BwrPlant, state), rangeEnd(on as BwrPlant, last as unknown as State)]).toEqual([reason, null]);
    expect(inspect(on as BwrPlant, state).end).toBe(reason);
  });

  it('端の値ちょうどは、着いたとする', () => {
    expect(rangeEnd(plant, { ...start, pressure: 8.58 * MPA })).toBe('pressure');
    expect(rangeEnd(plant, { ...start, pressure: 8.5799 * MPA })).toBeNull();
    expect(rangeEnd(plant, { ...start, pressure: 6 * MPA })).toBe('depressurized');
    expect(rangeEnd(plant, { ...start, pressure: 6.0001 * MPA })).toBeNull();
    expect([rangeEnd(plant, { ...start, fuel: 1773.15 }), rangeEnd(plant, { ...start, fuel: 1773 })]).toEqual(['fuel', null]);
    // 泡が 6.5% 減ると、+650 pcm
    expect([0.0651, 0.0649].map((less) => rangeEnd(plant, { ...start, void: start.void - less }))).toEqual(['prompt', null]);
  });
});

describe('刻みの間に出た熱（PHY-07）', () => {
  it('崩壊熱は、刻みの初めと終わりの平均で数える', () => {
    // 出力が急に 5 倍になり、崩壊熱が増えていく刻み
    const from: State = { ...free, neutron: 5 };
    const { state, heats } = tick(plant, from);
    const [first, last] = [inspect(plant, from).decayPower, inspect(plant, state).decayPower];
    expect(last / first - 1).toBeGreaterThan(1e-6);
    expect(heats.decay / (((first + last) / 2) * 0.005)).toBeCloseTo(1, 12);
  });
});

describe('計算できない場合（ENG-07）', () => {
  it('中性子の式が解けなければ、理由を返し、状態を渡さない。有限でない値からは、どの項目でも進まない', () => {
    expect(advanceTick(plant, { ...start, rod: 1, precursors: Array<number>(6).fill(1e-20), controls: { ...start.controls, rod: 1 } })).toBe('neutron');
    for (const name of ['neutron', 'fuel', 'void', 'pressure', 'boilingPressure', 'valve'] as const) {
      for (const value of [Number.NaN, Infinity]) expect(typeof advanceTick(plant, { ...start, [name]: value }), `${name}: ${value}`).toBe('string');
    }
  });
});

describe('始めの釣り合い（DEF-04・TST-14）', () => {
  const drift = (on: BwrPlant): number => {
    const from = initialState(on);
    const { state, events } = runTicks(on, 600);
    expect(events).toEqual([]);
    return Math.max(...(['neutron', 'fuel', 'void', 'pressure', 'boilingPressure', 'valve'] as const).map((name) => Math.abs(state[name] / from[name] - 1)));
  };
  it.each([100, 75, 50, 25, 10])('始めの出力 %d%%。係数が 0 以下なら、どの端でも、600 秒動かない', (power) => {
    for (const bubbles of [-150, 0]) for (const doppler of [-5, 0]) expect(drift(bwr(['core.void', bubbles], ['core.doppler', doppler], ['start.power', power])), `${bubbles}・${doppler}`).toBeLessThan(1e-9);
  });

  it('定格で始めれば、係数が正でも、ビットまで動かない。画面で選べる係数を、10 pcm と 0.5 pcm おきに', () => {
    // 1 刻み進めても同じ値なら、その先も同じ。係数が正だと、最後の桁のずれでも育つので、差は許さない（付録 C.21）
    for (let bubbles = -150; bubbles <= 100; bubbles += 10) {
      for (let doppler = -5; doppler <= 0; doppler += 0.5) {
        for (const isOn of [true, false]) {
          const on = bwr(['core.void', bubbles], ['core.doppler', doppler], ['core.decayHeat', isOn]);
          const from = initialState(on);
          let state = from;
          for (let i = 0; i < 3; i += 1) ({ state } = tick(on, state));
          expect(state, `${bubbles}・${doppler}`).toStrictEqual({ ...from, tick: 3 });
        }
      }
    }
  });
});

describe('公開された試験（NEA/NSC/DOC(2001)1、PHY-19）', () => {
  it('試験と同じ速さでタービンの弁を閉めると、核分裂の出力の山が 200〜400% になる', () => {
    // 熱出力 2,030/3,293、流量 10,445/12,915、6.79847 MPa、遅発中性子 552.6 pcm。スクラムは、出力 95%
    const power = 2030 / 3293;
    const flow = 10_445 / 12_915;
    const pressure = 6.79847 * MPA;
    const json = bwrJson(['core.delayedFraction', 552.6], ['start.power', power * 100], ['trips', { power: 95, highPressure: 99 }]) as unknown as BwrDefinition;
    const made = compileBwr(json);
    const on: BwrPlant = { ...made, turbine: { ...made.turbine, valveRate: 1e9 }, start: { ...made.start, pressure, void: balancedVoid(made.bubbles, power, flow, pressure), valve: (power * 7.03 * MPA) / pressure } };
    /** 折れ線の値 */
    const along = (points: readonly (readonly [number, number])[], at: number): number => {
      const next = points.findIndex(([time]) => at < time);
      if (next === -1) return points.at(-1)?.[1] as number;
      if (next === 0) return points[0]?.[1] as number;
      const [[a, x], [b, y]] = [points[next - 1], points[next]] as [readonly [number, number], readonly [number, number]];
      return x + ((y - x) * (at - a)) / (b - a);
    };
    const closing = [[0, 1], [0.054, 0.99], [0.066, 0.86], [0.078, 0.32], [0.086, 0.145], [0.096, 0]] as const;
    const opening = [[0, 0], [0.072, 0.0041], [0.138, 0.0897], [0.222, 0.157], [0.3, 0.295], [0.504, 0.628], [0.672, 0.882], [0.846, 1]] as const;
    let state: State = { ...initialState(on), flow, controls: { ...initialState(on).controls, flow } };
    let [highest, early, scram] = [0, 0, 0];
    while (state.tick < 1000) {
      const time = (state.tick + 0.5) / 200 - 0.43;
      // 弁は、時刻で決まる開きに、すぐ動かす。スクラムの後も同じ
      ({ state } = tick(on, control(state, { valve: on.start.valve * along(closing, time) + (442.17 / 1686) * along(opening, time) })));
      highest = Math.max(highest, state.neutron);
      if (state.tick <= 300) early = Math.max(early, state.pressure);
      if (state.scram) scram ||= state.scram.tick / 200;
    }
    expect(highest).toBeGreaterThan(2);
    expect(highest).toBeLessThan(4);
    expect(early / MPA).toBeCloseTo(7.165, 2); // 出典 7.157
    expect(scram).toBeCloseTo(0.588, 2); // 出典 0.63
    expect(currentReactivity(on, state)).toBeLessThan(0);
  });
});
