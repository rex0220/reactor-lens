import { describe, expect, it } from 'vitest';
import type { Change, Plant, PlantEvent, State } from '../src/engine/pwr-only';
import { advance, initialState } from '../src/engine/pwr-only';
import { compilePlant } from '../src/engine/definition/compile';
import { boilingMargin, currentReactivity, firstTrip, rangeEnd } from '../src/engine/state';
import { advanceTick } from '../src/engine/tick';
import { toKelvin } from '../src/engine/units';
import { changed, plantOf, put, standard } from './helpers';

/** 予定の操作を書かない、標準の原子炉 */
const plant = plantOf(changed(put('schedule', [])));
const start = initialState(plant);
const calmControls = { ...start.controls, autoScram: false };
const control = (state: State, change: Change): State => ({ ...state, controls: { ...state.controls, ...change } });
function tick(state: State, on: Plant = plant) {
  const result = advanceTick(on, state);
  if (typeof result === 'string') throw new Error(result);
  return result;
}
const names = (events: readonly PlantEvent[]): string[] => events.map((event) => ('reason' in event ? `${event.kind} ${event.reason}` : event.kind));

describe('制御棒と負荷（PHY-06・PHY-08）', () => {
  it('棒は、端から端まで 190 秒の速さで動き、着いた時刻をできごとにする', () => {
    // 20% から 19% まで 1.9 秒 = 380 刻み
    let state = control(start, { rod: 0.19 });
    for (let i = 0; i < 100; i += 1) state = tick(state).state;
    expect(state.rod).toBeCloseTo(0.2 - 0.5 / 190, 12);
    const seen: PlantEvent[] = [];
    for (let i = 0; i < 300; i += 1) {
      const next = tick(state);
      seen.push(...next.events);
      state = next.state;
    }
    expect(state.rod).toBe(0.19);
    expect(names(seen)).toEqual(['rod-arrived']);
    expect(seen[0]?.tick).toBeCloseTo(380, 6);
  });

  it('着くはずの時刻ちょうどに次の操作を入れても、着いた記録が残る（STP-09、付録 B.3 の 0C-01）', () => {
    for (const target of [0, 5, 10, 15, 17, 19, 21, 25, 30, 40]) {
      const ticks = Math.abs(target - 20) * 1.9 * 200;
      let state = control(start, { rod: target / 100, autoScram: false });
      const seen: PlantEvent[] = [];
      const move = (count: number): void => {
        for (let i = 0; i < count; i += 1) {
          const next = tick(state);
          seen.push(...next.events.filter(({ kind }) => kind === 'rod-arrived'));
          state = next.state;
        }
      };
      move(Math.round(ticks) - 1);
      expect([seen.length, state.rod === target / 100], `${target}% の 1 刻み前`).toEqual([0, false]);
      move(1);
      expect([seen.length, state.rod], `${target}%`).toEqual([1, target / 100]);
      expect(Math.abs((seen[0]?.tick as number) - ticks)).toBeLessThan(1e-6);
      state = control(state, { rod: 0.2 });
      move(Math.round(ticks));
      expect([seen.length, state.rod], `${target}% から戻る`).toEqual([2, 0.2]);
    }
  });

  it('負荷は、毎秒 20% で要求を追いかける', () => {
    let state = control(start, { load: 0.9 });
    for (let i = 0; i < 40; i += 1) state = tick(state).state;
    expect(state.load).toBeCloseTo(0.96, 12);
    for (let i = 0; i < 80; i += 1) state = tick(state).state;
    expect(state.load).toBe(0.9);
  });

  it.each([[0.1, 0.05], [0.5, 0.25], [1, 0.5], [1.1, 0.55]])('スクラムの後、負荷 %d から、タービンの弁が %d 秒で閉じる（AD-11）', (load, seconds) => {
    let state: State = { ...control(start, { load }), load, scram: { reason: 'manual', tick: 0 } };
    let ticks = 0;
    while (state.load > 1e-12) { // 引き算を重ねた丸めの残りは、数えない
      state = tick(state).state;
      ticks += 1;
    }
    expect(ticks).toBe(Math.round(seconds * 200));
  });

  it('スクラムの後、動かしていた棒は、止まった位置から動かない。反応度は、表の割合で −4,526 pcm へ移る', () => {
    let state: State = { ...control(start, { rod: 0 }), rod: 0.15, scram: { reason: 'manual', tick: 0 } };
    const before = currentReactivity(plant, state).rods;
    for (let i = 0; i < 320; i += 1) state = tick(state).state;
    expect(state.rod).toBe(0.15);
    expect(currentReactivity(plant, state).rods).toBeCloseTo(before * (1 - 0.7296) - 0.04526 * 0.7296, 12); // 1.6 秒後
    for (let i = 0; i < 200; i += 1) state = tick(state).state;
    expect(currentReactivity(plant, state).rods).toBeCloseTo(-0.04526, 12);
  });
});

describe('自動スクラム（PHY-10、AD-05・AD-20）', () => {
  const at = (neutron: number, pressure: number, flow: number) => ({ neutron, pressure: pressure * 1e6, flow });

  it('条件ごとに、越えた時刻を、刻みの中の直線で求める', () => {
    const calm = at(1, 15.5, 1);
    expect(firstTrip(plant, calm, at(1.18, 15.5, 1))).toBeNull(); // ちょうどでは働かない
    expect(firstTrip(plant, at(1.17, 15.5, 1), at(1.21, 15.5, 1))).toEqual({ reason: 'power', at: expect.closeTo(0.25, 9) as number });
    expect(firstTrip(plant, at(1, 16.54, 1), at(1, 16.56, 1))).toEqual({ reason: 'high-pressure', at: expect.closeTo(0.5, 9) as number });
    expect(firstTrip(plant, at(1, 12.97, 1), at(1, 12.93, 1))).toEqual({ reason: 'low-pressure', at: expect.closeTo(0.25, 6) as number });
    expect(firstTrip(plant, at(1, 15.5, 0.903), at(1, 15.5, 0.899))).toEqual({ reason: 'low-flow', at: expect.closeTo(0.75, 9) as number });
  });

  it('同じ刻みで 2 つ越えたら、早いほうを理由にする。同じ時刻なら、出力・圧力高・圧力低・流量の順', () => {
    expect(firstTrip(plant, at(1.17, 15.5, 0.901), at(1.19, 15.5, 0.897))).toEqual({ reason: 'low-flow', at: expect.closeTo(0.25, 9) as number });
    expect(firstTrip(plant, at(1.17, 15.5, 0.903), at(1.19, 15.5, 0.899))?.reason).toBe('power');
    expect(firstTrip(plant, at(2, 17, 0.1), at(2, 17, 0.1))).toEqual({ reason: 'power', at: 0 });
    expect(firstTrip(plant, at(1, 17, 0.1), at(1, 17, 0.1))).toEqual({ reason: 'high-pressure', at: 0 });
    expect(firstTrip(plant, at(1, 12, 0.1), at(1, 12, 0.1))).toEqual({ reason: 'low-pressure', at: 0 });
  });

  it('越えた時刻から棒が落ち始める。次の刻みで、残りの時間を足す', () => {
    const { state, events } = tick({ ...start, flow: 0.9 + 1e-6, controls: { ...start.controls, pump: false } });
    expect(names(events)).toEqual(['scram low-flow']);
    const { scram } = state;
    expect(scram).toEqual({ reason: 'low-flow', tick: events[0]?.tick });
    expect(scram?.tick).toBeGreaterThan(0);
    expect(scram?.tick).toBeLessThan(0.01);
    // 刻みの終わりには、約 5 ミリ秒ぶん落ちている: 0.0058 × 0.005 / 0.2 × 4,526 pcm = 0.656 pcm
    expect(currentReactivity(plant, state).rods * 1e5).toBeCloseTo(-0.656, 2);
    expect(state.load).toBe(1); // タービンの弁は、次の刻みから閉じ始める
    expect(tick(state).state.load).toBeCloseTo(0.99, 12);
  });

  it('出力高は、熱出力ではなく、核分裂の出力で判定する', () => {
    // 核分裂の出力だけが高い。熱出力は、まだ 1.17
    const high: State = { ...start, neutron: 1.181, precursors: start.precursors.map(() => 1.181) };
    expect(names(tick(high).events)).toEqual(['scram power']);
  });

  it('切ってあれば働かない。条件を越えたまま入れ直すと、刻みの初めに働く（付録 B.2 の 0RA-01）', () => {
    const slow: State = { ...start, flow: 0.8, controls: { ...start.controls, autoScram: false } };
    expect(tick(slow).events).toEqual([]);
    expect(tick(control(slow, { autoScram: true })).events).toEqual([{ kind: 'scram', tick: 0, reason: 'low-flow' }]);
    // 刻みの終わりには、条件から外れている
    const back = tick({ ...start, flow: 0.9 - 1e-6 });
    expect(back.state.flow).toBeGreaterThan(0.9);
    expect(back.events).toEqual([{ kind: 'scram', tick: 0, reason: 'low-flow' }]);
  });

  it('スクラムの後は、もう一度は働かない', () => {
    expect(tick({ ...start, flow: 0.5, scram: { reason: 'manual', tick: 0 } }).events).toEqual([]);
  });

  it('スクラムより後に着くはずの棒は、着かない。先に着いた棒は、着く（付録 B.2 の 0RA-02）', () => {
    const step = 1 / 190 / 200; // 1 刻みに動く割合
    const near = (share: number): State => ({ ...start, flow: 0.9 + 0.000_003, rod: 0.17 + step * share, controls: { ...start.controls, rod: 0.17, pump: false } });
    const { events, state } = tick(near(0.9));
    expect(names(events)).toEqual(['scram low-flow']);
    const at = events[0]?.tick as number;
    expect(state.rod).toBeCloseTo(0.17 + step * (0.9 - at), 12);
    expect(tick(state).state.rod).toBe(state.rod);

    const early = tick(near(at / 2));
    expect(names(early.events)).toEqual(['rod-arrived', 'scram low-flow']);
    expect(early.state.rod).toBe(0.17);

    // 残りが丸め誤差の分だけ多くても、着いたとする。時刻は、スクラムより後にしない（付録 B.3 の 0C-01）
    const close = tick(near(at * (1 + 5e-7)));
    expect(names(close.events)).toEqual(['rod-arrived', 'scram low-flow']);
    expect(close.events[0]?.tick).toBe(close.events[1]?.tick);
    expect(close.state.rod).toBe(0.17);
  });
});

describe('計算の範囲の端（PHY-11、AD-17、P14）', () => {
  const calm: State = { ...start, controls: { ...start.controls, autoScram: false } };
  const heavy: Plant = { ...plant, reactivity: { ...plant.reactivity, doppler: 0, moderator: 0 } };

  it('始めの状態は、どの端にも届いていない', () => {
    expect(rangeEnd(plant, start)).toBeNull();
    // 手計算: 沸点 344.786 − 出口 326
    expect(boilingMargin(plant, start)).toBeCloseTo(18.786, 3);
  });

  it.each([
    ['prompt', { fuel: start.fuel - 270 }],
    ['boiling', { water: start.water + 18.8, fuel: start.fuel + 18.8 }],
    ['fuel', { fuel: toKelvin(1500), flow: 5 }],
    ['pressure', { pressure: 17.34e6 }],
    ['full', { water: start.water + 20.4 / 0.936 + 1e-9, pressure: 17.3e6, flow: 5 }],
    ['empty', { water: start.water - 23.6 / 0.936 - 1e-9 }],
  ] as const)('%s に届いた状態', (reason, change) => {
    expect(rangeEnd(reason === 'prompt' ? plant : heavy, { ...calm, ...change })).toBe(reason);
  });

  it('境目の少し手前では、届いていない', () => {
    for (const change of [{ pressure: 17.34e6 - 1 }, { water: start.water - 23.6 / 0.936 + 1e-6 }, { fuel: toKelvin(1500) - 1e-6, flow: 5 }]) expect(rangeEnd(heavy, { ...calm, ...change })).toBeNull();
    // 反応度は、遅発中性子の割合（650 pcm）ちょうどで届く。ドップラーだけで作る
    expect(rangeEnd(plant, { ...calm, fuel: start.fuel - 259.9 })).toBeNull();
    expect(rangeEnd(plant, { ...calm, fuel: start.fuel - 260.1 })).toBe('prompt');
  });

  it('2 つ以上に当たれば、表の上のものを理由にする', () => {
    expect(rangeEnd(plant, { ...calm, fuel: start.fuel - 270, pressure: 17.5e6 })).toBe('prompt');
    expect(rangeEnd(heavy, { ...calm, water: start.water + 30, fuel: toKelvin(1600), pressure: 17.5e6 })).toBe('boiling');
    expect(rangeEnd(heavy, { ...calm, fuel: toKelvin(1600), pressure: 17.5e6, flow: 9 })).toBe('fuel');
    expect(rangeEnd(heavy, { ...calm, water: start.water + 21.9, pressure: 17.5e6, flow: 9 })).toBe('pressure');
  });

  it('刻みの終わりに調べ、届いたら、できごとにする', () => {
    const { state, events } = tick({ ...calm, pressure: 17.34e6 - 1, reliefOpen: true, fuel: start.fuel + 300, controls: { ...calm.controls, pump: false } });
    expect(state.pressure).toBeGreaterThanOrEqual(17.34e6);
    expect(state.pressure).toBeLessThan(17.34e6 + 0.05e6); // 行き過ぎは 1 刻みぶん
    expect(events).toEqual([{ kind: 'range-end', tick: 1, reason: 'pressure' }]);
  });

  it('スクラムと範囲の端が同じ刻みに重なれば、両方を書く。スクラムした後の反応度で決める', () => {
    const { events } = tick({ ...start, flow: 0.8, fuel: start.fuel - 270 });
    expect(names(events)).toEqual(['scram low-flow', 'range-end prompt']);
    expect(events.map((event) => event.tick)).toEqual([0, 1]);
  });
});

describe('できごと（STP-09、設計書 3.4）', () => {
  it('同じ刻みなら、起きた時刻の順に並べる', () => {
    // 逃がし弁はすぐ、流量低は半ばより後
    const step = 1 / 190 / 200;
    const busy: State = { ...start, pressure: 16.2e6 - 1, fuel: start.fuel + 100, flow: 0.9 + 0.000_15, rod: 0.17 + step * 0.1, controls: { ...start.controls, rod: 0.17, pump: false } };
    const { events } = tick(busy);
    expect(events.map(({ kind }) => kind).sort()).toEqual(['relief-open', 'rod-arrived', 'scram']);
    const times = events.map((event) => event.tick);
    expect(times).toEqual([...times].sort((a, b) => a - b));
  });

  it('同じ時刻なら、棒・弁・スクラム・範囲の端の順', () => {
    const hot = { ...start, fuel: start.fuel + 300 };
    // 弁は、ちょうど 16.2 MPa から上がるので刻みの初めに開き、流量は初めから足りない
    expect(tick({ ...start, fuel: start.fuel + 100, flow: 0.8, pressure: 16.2e6 }).events).toEqual([{ kind: 'relief-open', tick: 0 }, { kind: 'scram', tick: 0, reason: 'low-flow' }]);
    // 棒は、ちょうど刻みの終わりに着く
    const arriving = tick({ ...hot, rod: 0.17 + 1 / 190 / 200, pressure: 17.4e6, reliefOpen: true, controls: { ...calmControls, rod: 0.17 } });
    expect(names(arriving.events)).toEqual(['rod-arrived', 'range-end pressure']);
    expect(arriving.events.map((event) => event.tick)).toEqual([expect.closeTo(1, 6), 1]);
  });
});

describe('計算できないとき（ENG-07、AD-03）', () => {
  it('理由を返し、渡した状態を変えない', () => {
    const wild: Plant = { ...plant, reactivity: { ...plant.reactivity, doppler: -1e-3 } };
    expect(advanceTick(wild, { ...start, fuel: start.fuel - 100 })).toBe('neutron');
    expect(advanceTick(plant, { ...start, neutron: Number.NaN })).toBe('neutron');
    expect(advanceTick(plant, { ...start, pressure: Number.NaN })).toBe('not-finite');
    expect(advance(plant, { ...start, pressure: Number.NaN }, 1)).toEqual({ kind: 'cannot-compute', reason: 'not-finite' });
    expect(start).toEqual(initialState(plant));
  });

  it('流量か圧力が 0 以下になる刻みも、計算できないとする（設計書 5.3 の 3、AD-27）', () => {
    // 燃料が水より冷たければ、浮く力は逆向き。流量がごく小さいと、1 刻みで 0 を越える
    const reversed = (flow: number) => advanceTick(plant, { ...control(start, { pump: false }), flow, fuel: start.water - 40 });
    const slow = reversed(1e-4);
    expect(typeof slow === 'object' && slow.state.flow).toBeGreaterThan(0);
    expect(reversed(5e-5)).toBe('not-finite');
    // 2 次側が冷えて 1 次系が縮むと、圧力が下がる
    const shrinking = (pressure: number) => advanceTick(plant, { ...start, pressure, boilingPressure: pressure, steamSide: start.steamSide - 20 });
    const low = shrinking(1e4);
    expect(typeof low === 'object' && low.state.pressure).toBeGreaterThan(0);
    expect(shrinking(1e3)).toBe('not-finite');
  });
});

describe('初めの状態の検査（DEF-04、設計書 3.2）', () => {
  it('範囲の端かスクラムの条件に当たる定義は、例外にする', () => {
    const { definition } = plantOf(standard());
    expect(() => compilePlant({ ...definition, core: { ...definition.core, fuelLimit: 600 } })).toThrow('fuel');
    expect(() => compilePlant({ ...definition, trips: { ...definition.trips, flow: 101 } })).toThrow('low-flow');
  });
});
