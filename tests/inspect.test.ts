import { describe, expect, it } from 'vitest';
import { advance, initialState, inspect, type State } from '../src/engine/pwr-only';
import { toCelsius } from '../src/engine/units';
import { changed, isDeepFrozen, plantOf, put, standard } from './helpers';

const after10 = (set: object) => plantOf(changed(put('schedule', [{ at: 10, set }])));
/** `seconds` 秒の状態 */
function stateAt(plant: ReturnType<typeof plantOf>, seconds: number): State {
  let state = initialState(plant);
  while (state.tick < seconds * 200) {
    const result = advance(plant, state, 0.1);
    if (result.kind !== 'advanced') throw new Error(result.reason);
    ({ state } = result);
  }
  return state;
}

describe('読み出す値（設計書 3.7）', () => {
  it('定格の値（ENG-06）', () => {
    const plant = plantOf(standard());
    const values = inspect(plant, initialState(plant));
    expect(isDeepFrozen(values)).toBe(true);
    for (const heat of [values.power, values.fuelToWater, values.waterToSteam, values.turbine]) expect(heat / 1e6).toBeCloseTo(3000, 6);
    expect(values.electric / 1e6).toBeCloseTo(1000, 6);
    expect(values.decayPower / 1e6).toBeCloseTo(203.13, 6); // 3,000 MW の 6.771%
    expect([values.fuel, values.water, values.steamSide, values.inlet, values.outlet].map((value) => Number(toCelsius(value).toFixed(6)))).toEqual([650, 308, 275, 290, 326]);
    expect(toCelsius(values.boilingPoint)).toBeCloseTo(344.786, 3);
    expect(values.boilingMargin).toBeCloseTo(18.786, 3);
    expect(values).toMatchObject({ neutron: 1, dump: 0, pressure: 15.5e6, pressurizerWater: 24.6, flow: 1, end: null });
    for (const part of Object.values(values.reactivity)) expect(Math.abs(part)).toBe(0);
  });

  it('熱は、区間の収支を時間で割った値と合う（PHY-07）', () => {
    const plant = after10({ pump: false });
    const from = stateAt(plant, 11);
    const result = advance(plant, from, 0.1);
    if (result.kind !== 'advanced') throw new Error(result.reason);
    const [a, b] = [inspect(plant, from), inspect(plant, result.state)];
    const { energy } = result;
    for (const [total, before, after] of [[energy.fission + energy.decay, a.power, b.power], [energy.decay, a.decayPower, b.decayPower], [energy.turbine, a.turbine, b.turbine]] as const) {
      expect(total / 0.1 / ((before + after) / 2)).toBeCloseTo(1, 3);
    }
  });

  it('発電は、熱出力ではなく、タービンが使う熱の 3 分の 1（PHY-08・UI-07、付録 B.3 の 0C-02）', () => {
    const plant = plantOf(standard());
    // 負荷だけを変えた瞬間は、熱出力は定格のまま
    for (const load of [0, 0.5, 1]) {
      const values = inspect(plant, { ...initialState(plant), load });
      expect(values.power / 1e6).toBeCloseTo(3000, 6);
      expect(values.electric / 1e6).toBeCloseTo(1000 * load, 6);
    }
    // 部分負荷へ移る途中
    const moving = after10({ load: 50 });
    const partial = inspect(moving, stateAt(moving, 20));
    expect(partial.electric / partial.turbine).toBeCloseTo(1 / 3, 9);
    expect(partial.electric / partial.power).toBeLessThan(0.3);
    // スクラムの 1 分後。崩壊熱は残っているが、タービンの弁は閉じている
    const stopped = after10({ scram: true });
    const after = inspect(stopped, stateAt(stopped, 70));
    expect(after.power / 1e6).toBeGreaterThan(100);
    expect(after.electric).toBe(0);
  });

  it('流れを動かす力から、止める力を引くと、流量の変化の速さになる（PHY-09・UI-05・UI-08）', () => {
    const rated = plantOf(standard());
    const { forces } = inspect(rated, initialState(rated));
    expect(forces.pump).toBeCloseTo(0.989, 12);
    expect(forces.lift).toBeCloseTo(0.011, 12);
    expect(forces.friction).toBe(1);

    const plant = after10({ pump: false });
    for (const seconds of [11, 30, 90, 400]) {
      const [before, now, after] = [seconds - 0.1, seconds, seconds + 0.1].map((time) => stateAt(plant, time)) as [State, State, State];
      const { pump, lift, friction } = inspect(plant, now).forces;
      expect(pump).toBe(0);
      expect((lift - friction) / 10 / ((after.flow - before.flow) / 0.2)).toBeCloseTo(1, 2); // 惰性で回る時間は 10 秒
    }
  });

  it('落ちた棒の割合は、スクラムしていなければ無く、0 から 1 へ増える（PHY-10・UI-03・UI-05）', () => {
    const plant = after10({ scram: true });
    const at = (seconds: number) => inspect(plant, stateAt(plant, seconds));
    expect(at(10).dropped).toBeNull();
    const shares = [10.5, 11, 12, 14].map((seconds) => at(seconds).dropped as number);
    expect(shares).toEqual([...shares].sort((a, b) => a - b));
    expect(shares[0]).toBeGreaterThan(0);
    expect(shares.at(-1)).toBe(1);
    // 入った反応度は、いまの棒の位置のぶんと、この割合のぶん
    const [before, after] = [at(10), at(11)];
    expect((after.reactivity.rods - before.reactivity.rods) * 1e5).toBeCloseTo(-4526 * (after.dropped as number), 6);
  });

  it('合計は、内訳の足し算。余裕は、沸点と出口の温度の差（PHY-01・PHY-11）', () => {
    const plant = after10({ load: 50 });
    const values = inspect(plant, stateAt(plant, 40));
    const { rods, doppler, moderator, total } = values.reactivity;
    expect(total).toBe(rods + doppler + moderator);
    expect(doppler).toBeGreaterThan(0);
    expect(moderator).toBeLessThan(0);
    expect(values.boilingMargin).toBeCloseTo(values.boilingPoint - values.outlet, 9);
    expect(values.outlet - values.inlet).toBeCloseTo((36 * (values.fuelToWater / 3e9)) / values.flow, 9);
    expect(values.water).toBeCloseTo((values.outlet + values.inlet) / 2, 9);
    expect(values.pressurizerWater).toBeCloseTo(24.6 + 0.936 * (toCelsius(values.water) - 308), 9);
  });

  it('「制御棒を少し抜く」の 17 秒と 20 秒では、反応度の合計が正なのに、熱出力が下がっている（P13）', () => {
    const plant = after10({ rod: 17 });
    for (const [seconds, pcm] of [[17, 19], [20, 7]] as const) {
      const now = inspect(plant, stateAt(plant, seconds));
      expect(now.reactivity.total * 1e5).toBeCloseTo(pcm, 0);
      expect(inspect(plant, stateAt(plant, seconds + 0.1)).power).toBeLessThan(now.power);
    }
  });

  it('範囲の端に届いた理由を、進める計算と同じように返す（AD-17）', () => {
    const plant = plantOf(changed((json) => {
      put('start.power', 10)(json);
      put('schedule', [{ at: 10, set: { load: 100 } }])(json);
    }));
    let state = initialState(plant);
    for (;;) {
      const result = advance(plant, state, 1);
      if (result.kind !== 'advanced') {
        expect(result).toEqual({ kind: 'at-end', reason: 'empty' });
        break;
      }
      expect(inspect(plant, state).end).toBeNull();
      ({ state } = result);
    }
    expect(inspect(plant, state).end).toBe('empty');
    expect(inspect(plant, state).pressurizerWater).toBeLessThanOrEqual(1);
  });
});
