// 外から来た沸騰水型の状態の検査と、直前の記録とのつながり（SHR-01・SHR-02・SHR-04、ENG-07、AD-37。設計書 7.6）
import { describe, expect, it } from 'vitest';
import { advance, createSession, type HistoryRecord, initialState, inspect, restoreState } from '../../src/engine';
import { SCRAM_TIME, travelIn } from '../../src/engine/bwr/rods';
import { rangeEnd, type State } from '../../src/engine/bwr/state';
import type { BwrChange, BwrPlant } from '../../src/engine/definition/bwr-compile';
import { isDeepFrozen, type Json, plantOf, standard as pwrJson } from '../helpers';
import { bwr, chooser, type Put, runTicks, tick } from './helpers';

const plant = bwr();
const start = initialState(plant);
const MPA = 1e6;
/** URL を通したのと同じく、文字にして読み戻した値。炉型と、済んだ予定の数と、`slow` は渡さない */
const sent = (state: State): Json => {
  const json: Json = JSON.parse(JSON.stringify(state));
  delete json.applied;
  delete json.type;
  delete json.slow;
  return json;
};
const pass = (state: Json, on: BwrPlant = plant): boolean => restoreState(on, state) !== null;
const control = (state: State, change: Partial<State['controls']>): State => ({ ...state, controls: { ...state.controls, ...change } });

/** 組み替えと操作を混ぜた、製品の記録。範囲の端に着く組も混ぜる */
function productRecords(seed: number, sections: number, each: (plant: BwrPlant, before: State, record: HistoryRecord<'bwr'>) => void): void {
  const { random, pick } = chooser(seed);
  for (let left = sections; left > 0;) {
    const wild = random() < 0.4;
    const changes: Put[] = [
      ['core.void', wild ? 100 : pick([-150, -100, 10, 100])], ['core.doppler', wild ? 0 : pick([-5, -1.8, 0])], ['core.decayHeat', random() < 0.7],
      ['start.autoScram', !wild && random() < 0.6], ['start.power', pick([100, 100, 10, 50])],
      ['schedule', random() < 0.5 ? [] : [{ at: 2, set: { flow: 60 } }, { at: 5, set: { valve: 95 } }]],
    ];
    const session = createSession(bwr(...changes));
    if (wild) session.control(pick<BwrChange>([{ rod: 0 }, { valve: 0 }, { valve: 1.1 }]));
    for (let i = 0; i < 40; i += 1) {
      const before = session.current.state;
      if (random() < 0.4) {
        const change = pick<BwrChange>([{ rod: Math.round(random() * 200) / 200 }, { flow: 0.6 + Math.round(random() * 42) / 100 }, { valve: null }, { valve: Math.round(random() * 110) / 100 }, { autoScram: random() < 0.5 }, { scram: true }, { rod: 0.15, flow: 1 }]);
        if (session.control(change).kind !== 'changed') continue;
      } else {
        if (session.step(wild || random() < 0.05 ? 60 : pick([0.1, 0.1, 1, 1]))) break;
        left -= 1;
      }
      each(session.plant, before, session.current);
    }
  }
}

describe('外から来た状態の検査（SHR-02、AD-27）', () => {
  it.each([1, 2, 3])('種 %d: 製品の記録を断らない。直前の記録とつながり、できごとと収支も同じになる（SHR-01・SHR-04）', (seed) => {
    const seen = { control: 0, section: 0, scram: 0, end: 0, manual: 0, relief: 0 };
    productRecords(seed, 300, (on, before, record) => {
      const [state, earlier] = [restoreState(on, sent(record.state)), restoreState(on, sent(before))];
      if (!state || !earlier) throw new Error(`断った: ${JSON.stringify(record)}`);
      expect(state).toStrictEqual(record.state);
      expect(isDeepFrozen(state)).toBe(true);
      const session = createSession(on, { opening: { state, before: earlier } });
      expect([session.droppedBefore, session.latest]).toEqual([false, 1]);
      expect(session.current).toStrictEqual({ ...record, position: 1 });
      seen[record.cause.kind as 'control' | 'section'] += 1;
      if (record.events.some(({ kind }) => kind === 'scram')) seen.scram += 1;
      if (record.events.some(({ kind }) => kind === 'relief-open')) seen.relief += 1;
      if (state.controls.valve !== null) seen.manual += 1;
      if (rangeEnd(on, state)) seen.end += 1;
    });
    expect(Math.min(...Object.values(seen)), JSON.stringify(seen)).toBeGreaterThan(1);
  });

  it('1 つでも外れた値は断る。例外は出さない', () => {
    expect(pass(sent(start))).toBe(true);
    const wrong: Record<string, unknown[]> = {
      tick: [-1, 0.5, 1e13],
      neutron: [0, -1, 1000.1],
      precursors: [[], [1, 1, 1, 1, 1], [1, 1, 1, 1, 1, 0], [1, 1, 1, 1, 1, 101], [1, 1, 1, 1, 1, null], '111111'],
      decay: [[], Array(8).fill(1), [...Array(8).fill(1), -1], Array(9).fill(101)],
      fuel: [273, 3001, 1773.15 + 151],
      void: [-0.001, 0.901],
      flow: [0.599, 1.021, 0],
      pressure: [5.89 * MPA, 8.71 * MPA, 5.98 * MPA, 8.64 * MPA],
      boilingPressure: [3.99 * MPA, 10.01 * MPA],
      valve: [-0.001, 1.101, null],
      rod: [-0.001, 1.001],
      scram: [{ reason: 'low-flow', tick: 0 }, { reason: 'manual' }, { reason: 'manual', tick: -1 }, { reason: 'manual', tick: 1 }, { tick: 0 }, 'manual', false],
      controls: [{}, ...[{ rod: 1.1 }, { rod: null }, { flow: 0.5 }, { flow: null }, { valve: 1.2 }, { valve: undefined }, { valve: 'auto' }, { autoScram: 1 }].map((change) => ({ ...start.controls, ...change }))],
    };
    expect(Object.keys(wrong).sort()).toEqual(Object.keys(sent(start)).sort());
    for (const [name, values] of Object.entries(wrong)) {
      for (const value of [...values, Number.NaN, undefined, '1', [], {}]) expect(pass({ ...sent(start), [name]: value }), `${name}: ${JSON.stringify(value)}`).toBe(false);
    }
    for (const value of [null, undefined, 1, 'x', [], {}]) expect(pass(value)).toBe(false);
  });

  it('炉型と `slow` は、無くてもよい。あれば、沸騰水型のものだけを通す（DEF-11）', () => {
    for (const [change, isFine] of [[{}, true], [{ type: 'bwr' }, true], [{ type: 'pwr' }, false], [{ slow: null }, true], [{ slow: { iodine: 1, xenon: 1, boron: 800 } }, false]] as const) expect(pass({ ...sent(start), ...change }), JSON.stringify(change)).toBe(isFine);
    // ほかの炉型の状態は、読めない
    const pwr = plantOf(pwrJson());
    expect([restoreState(plant, JSON.parse(JSON.stringify(initialState(pwr)))), restoreState(pwr, sent(start))]).toEqual([null, null]);
  });

  it('出力の上の端は、加圧水型より広い。範囲の端からの行き過ぎは、決めた幅まで', () => {
    const at = (change: Partial<State>): boolean => pass({ ...sent(start), ...change });
    // 出力が高くても、次の 1 刻みを計算できればよい
    expect(at({ neutron: 500, precursors: start.precursors.map(() => 50) })).toBe(true);
    expect([8.58, 8.62, 8.64].map((pressure) => at({ pressure: pressure * MPA }))).toEqual([true, true, false]);
    expect([6, 5.995, 5.98].map((pressure) => at({ pressure: pressure * MPA, boilingPressure: 6 * MPA }))).toEqual([true, true, false]);
    expect([1500, 1640, 1660].map((celsius) => at({ fuel: celsius + 273.15 }))).toEqual([true, true, false]);
    // ボイド係数が 0 なら、泡の割合だけで決まる
    const calm = bwr(['core.void', 0]);
    expect([-1e-6, 0, 0.9, 0.9001].map((share) => pass({ ...sent(initialState(calm)), void: share }, calm))).toEqual([false, true, true, false]);
    // 泡が減って、反応度が 650 pcm を 40・60 pcm 越える
    expect([0.069, 0.071].map((less) => at({ void: start.void - less }))).toEqual([true, false]);
  });

  it('計算できない組み合わせは断る（ENG-07）', () => {
    const starved = { ...sent(start), rod: 1, precursors: Array(6).fill(1e-20) };
    expect(advance(plant, { ...start, rod: 1, precursors: Array<number>(6).fill(1e-20) }, 0.1)).toEqual({ kind: 'cannot-compute', reason: 'neutron' });
    expect(pass(starved)).toBe(false);
  });

  it('検査を通ったでたらめな状態から進めても、画面に出せない値にならない（ENG-07）', () => {
    const { random } = chooser(7);
    const between = (low: number, high: number): number => low + (high - low) * random();
    const spread = (low: number, high: number): number => Math.exp(between(Math.log(low), Math.log(high)));
    const isFinite = (value: unknown): boolean => (typeof value === 'object' && value !== null ? Object.values(value).every(isFinite) : typeof value !== 'number' || Number.isFinite(value));
    const count = { passed: 0, refused: 0, failed: 0 };
    while (count.passed < 300) {
      const isDown = random() < 0.3;
      const tickNow = 200 * Math.floor(between(20, 1000));
      const state = restoreState(plant, {
        tick: tickNow, neutron: spread(1e-10, 1000), precursors: start.precursors.map(() => spread(1e-10, 100)), decay: start.decay.map(() => spread(1e-6, 100)),
        fuel: between(540, 1700), void: between(0, 0.9), flow: between(0.6, 1.02), pressure: between(5.9e6, 8.7e6), boilingPressure: between(4e6, 10e6), valve: between(0, 1.1), rod: isDown ? 1 : random(),
        scram: isDown ? { reason: 'manual', tick: tickNow - 700 } : null,
        controls: { rod: isDown ? 1 : random(), flow: between(0.6, 1.02), valve: isDown || random() < 0.5 ? null : between(0, 1.1), autoScram: random() < 0.5 },
      });
      if (!state) {
        count.refused += 1;
        continue;
      }
      count.passed += 1;
      const session = createSession(plant, { opening: { state } });
      for (let i = 0; i < 5; i += 1) {
        const halt = session.step(1);
        if (halt?.kind === 'cannot-compute') count.failed += 1;
        if (halt) break;
        expect(isFinite(session.current)).toBe(true);
        expect(isFinite(inspect(plant, session.current.state))).toBe(true);
        expect(session.current.state.void).toBeGreaterThanOrEqual(0);
      }
    }
    expect(count.refused).toBeGreaterThan(0);
  });
});

describe('スクラムした状態の、つじつま（SHR-02、3A-02）', () => {
  it('スクラムしてから 3.2 秒までの、すべての刻みの状態を、読み戻せる', () => {
    let checked = 0;
    for (const rod of [0, 0.0001, 0.05, 0.15, 0.4999, 0.9, 1]) {
      for (const late of [0, 0.21, 0.5, 0.999]) {
        let state: State = { ...start, tick: 1, rod, scram: { reason: 'power', tick: 1 - late }, controls: { rod: 1, flow: 0.8, valve: null, autoScram: true } };
        while (state.tick < 642) {
          ({ state } = tick(plant, state));
          const again = restoreState(plant, sent(state));
          if (!again) throw new Error(`${rod}・${late}・${state.tick} 刻みで断った`);
          expect(again.rod).toBe(state.rod);
          checked += 1;
        }
        expect(state.rod).toBe(1);
      }
    }
    expect(checked).toBe(7 * 4 * 641);
  });

  it('棒が、動けるはずの長さより抜けていれば断る。3.08 秒の後は、ちょうど 1 だけ', () => {
    const at = (seconds: number, rod: number, controls: Partial<State['controls']> = {}): boolean =>
      pass(sent({ ...control(start, { rod: 1, ...controls }), tick: 2000, rod, scram: { reason: 'manual', tick: 2000 - seconds * 200 } }));
    for (const seconds of [0, 0.1, 0.2, 1, 2.5, 3]) {
      const least = travelIn(seconds);
      expect([at(seconds, least), at(seconds, Math.max(least - 5e-10, 0)), at(seconds, 1)], String(seconds)).toEqual([true, true, true]);
      if (least > 0) expect(at(seconds, least - 2e-9), String(seconds)).toBe(false);
    }
    for (const seconds of [SCRAM_TIME + 1e-6, 4, 10]) expect([at(seconds, 1), at(seconds, 1 - 1e-12)]).toEqual([true, false]);
    // 棒の目標は 100%、弁は自動だけ
    expect([at(1, 0.9), at(1, 0.9, { rod: 0.15 }), at(1, 0.9, { valve: 0.5 })]).toEqual([true, false, false]);
  });
});

describe('つながりの境目（AD-37）', () => {
  /** `state` を少し変えて、直前の記録とつながるかを調べる */
  const joins = (on: BwrPlant, before: State, state: State, change: Partial<State>): boolean => !createSession(on, { opening: { state: { ...state, ...change }, before } }).droppedBefore;

  it('許す差の中なら、つながる。外れれば、つながらない', () => {
    const session = createSession(bwr(['schedule', [{ at: 0.1, set: { flow: 80, valve: 90, rod: 20 } }]]));
    for (let i = 0; i < 3; i += 1) session.step(1);
    const [before, state] = [session.record(2).state, session.current.state];
    const wide: [keyof State, number][] = [['fuel', 1e-8], ['void', 1e-9], ['flow', 1e-9], ['valve', 1e-9], ['rod', 1e-9], ['pressure', state.pressure * 1e-9], ['boilingPressure', state.pressure * 1e-9], ['neutron', state.neutron * 1e-9]];
    for (const [name, room] of wide) {
      const value = state[name] as number;
      expect([0.5, -0.5, 2, -2].map((times) => joins(session.plant, before, state, { [name]: value + room * times })), name).toEqual([true, true, false, false]);
    }
    expect(joins(session.plant, before, state, { controls: { ...state.controls, flow: 0.81 } })).toBe(false);
  });

  it('値の差が小さくても、棒・流量・弁が着いたか、逃がし弁が開いているかが違えば、つながらない', () => {
    const on = bwr(['start.autoScram', false]);
    const session = createSession(on);
    session.control({ rod: 0.145, flow: 0.99, valve: 0.995 });
    for (let i = 0; i < 3; i += 1) session.step(1);
    const [before, state] = [session.record(session.latest - 1).state, session.current.state];
    expect([state.rod, state.flow, state.valve]).toEqual([0.145, 0.99, 0.995]);
    for (const name of ['rod', 'flow', 'valve'] as const) expect([0, 1e-10, -1e-10].map((shift) => joins(on, before, state, { [name]: state[name] + shift })), name).toEqual([true, false, false]);

    // 逃がし弁。1 刻みで、7.72 MPa をほんの少し（許す差の 0.008 Pa より小さく）越える状態を、二分して探す
    const closing = (pressure: number): State => ({ ...control(start, { valve: 0.6, autoScram: false }), valve: 0.6, pressure, boilingPressure: pressure });
    let [low, high] = [7.7 * MPA, 7.72 * MPA];
    for (let i = 0; i < 60; i += 1) {
      const middle = (low + high) / 2;
      if (tick(on, closing(middle)).state.pressure > 7.72 * MPA) high = middle;
      else low = middle;
    }
    const { state: opened, events } = tick(on, closing(high));
    expect(events.map(({ kind }) => kind)).toEqual(['relief-open']);
    const over = opened.pressure - 7.72 * MPA;
    expect([over > 0, over < 1e-3]).toEqual([true, true]);
    expect([over, 1e-3, 0, -1e-3].map((above) => joins(on, closing(high), opened, { pressure: 7.72 * MPA + above }))).toEqual([true, true, false, false]);
  });

  it('スクラムの後の蒸気が、25% の境の反対側へずれた記録は、つながらない（3C-02）', () => {
    // 0.1 秒の区間の終わりで、弁を通る蒸気が 25% ちょうどになる、始めの弁の開きを、二分して探す
    const dropping = runTicks(plant, 14.9, () => {}, { ...start, scram: { reason: 'manual', tick: 0 }, controls: { ...start.controls, rod: 1 } }).state;
    const from = (valve: number): State => ({ ...dropping, valve });
    const end = (valve: number): State => runTicks(plant, 15, () => {}, from(valve)).state;
    const isOn = (state: State): boolean => inspect(plant, state).electric > 0;
    let [low, high] = [0.1, 0.8];
    for (let i = 0; i < 70; i += 1) {
      const middle = (low + high) / 2;
      if (isOn(end(middle))) high = middle;
      else low = middle;
    }
    for (const [valve, away] of [[high, -1e-10], [low, 1e-10]] as const) {
      const state = end(valve);
      expect(isOn({ ...state, valve: state.valve + away })).toBe(!isOn(state));
      expect([0, away, -away].map((shift) => joins(plant, from(valve), state, { valve: state.valve + shift }))).toEqual([true, false, true]);
    }
  });

  it('範囲の端の、手前へずらした記録は、つながらない', () => {
    const states: State[] = [];
    const from = control(start, { valve: 1.1 });
    const { state } = runTicks(plant, 100, (now) => { states.push(now); }, from);
    expect(rangeEnd(plant, state)).toBe('depressurized');
    const before = states.at(-10) as State;
    // 端に着いた刻みの終わりは、6.0 MPa をわずかに下回る。0.1 秒の区間で計算し直す
    expect(joins(plant, before, state, {})).toBe(true);
    const shift = (6 * MPA - state.pressure) / state.pressure;
    expect(joins(plant, before, state, { pressure: state.pressure * (1 + shift) + 1e-3 })).toBe(false);
  });
});
