import { describe, expect, it } from 'vitest';
import type { Plant } from '../src/engine/pwr-only';
import { compilePlant } from '../src/engine/definition/compile';
import { advancePressure, type PressureState, steamVolume, waterVolume } from '../src/engine/pressurizer';
import { MPA } from '../src/engine/units';
import { plantOf, standard } from './helpers';

const plant = plantOf(standard());
const WATER = plant.rated.water;
const at = (pressure: number, boilingPressure = 15.5, reliefOpen = false): PressureState => ({ pressure: pressure * MPA, boilingPressure: boilingPressure * MPA, reliefOpen });
/** 1 次系の水が `kelvin` だけ温まって、定格の温度に着く 1 刻み。加圧器の体積は、定格の値になる */
const warm = (state: PressureState, kelvin: number, pump = true) => advancePressure(plant, state, WATER - kelvin, WATER, pump);

describe('加圧器の 1 刻み（PHY-05、AD-10）。3.3 の式から別に計算した値と比べる', () => {
  it('体積は、1 次系の水の膨らみで決まり、合計は変わらない', () => {
    expect([steamVolume(plant, WATER), waterVolume(plant, WATER)]).toEqual([21.4, 24.6]);
    expect(steamVolume(plant, WATER + 10)).toBeCloseTo(21.4 - 9.36, 10);
    expect(waterVolume(plant, WATER + 10)).toBeCloseTo(24.6 + 9.36, 10);
  });

  it('変化が無く、15.5 MPa なら、何も動かない', () => {
    expect(warm(at(15.5), 0)).toEqual({ ...at(15.5), switchedAt: null });
  });

  it('水が膨らむと、蒸気だけが縮む。スプレーは、ポンプが動いているときだけ、圧力を下げる', () => {
    const stopped = warm(at(15.5), 0.01, false);
    expect(stopped.pressure - 15.5 * MPA).toBeCloseTo(8354.0187, 3);
    expect(stopped.boilingPressure).toBe(15.5 * MPA);
    expect(warm(at(15.5), 0.01).pressure - 15.5 * MPA).toBeCloseTo(8346.9846, 3);
  });

  it('水が縮むと、沸きながら広がるので、圧力は約 5 分の 1 しか下がらない。2 つの圧力は同じになる', () => {
    const step = warm(at(15.5), -0.01);
    expect(step.pressure - 15.5 * MPA).toBeCloseTo(-1568.3951, 3);
    expect(step.boilingPressure).toBe(step.pressure);
  });

  it('沸き始める圧力までは蒸気だけが広がり、着いた後は沸きながら広がる', () => {
    const step = warm(at(15.504), -0.01);
    expect(step.pressure - 15.5 * MPA).toBeCloseTo(-817.5888, 3);
    expect(step.boilingPressure).toBe(step.pressure);
  });

  it('ヒーターの熱は、まず沸き始める圧力を上げる。蒸気の圧力は、まだ変わらない', () => {
    const step = warm(at(15.4, 15.3), 0);
    expect(step.pressure).toBe(15.4 * MPA);
    expect(step.boilingPressure - 15.3 * MPA).toBeCloseTo(9.8015, 3);
  });
});

describe('スプレーとヒーターの全開（PHY-05）', () => {
  it('16.03 MPa でも 16.1 MPa でも、スプレーの働きは同じ', () => {
    // 手計算: 0.2 m³/秒 × 0.005 秒 ×（19.1 MPa / 21.4 m³）= 892.5 Pa
    for (const pressure of [16.03, 16.1]) expect(pressure * MPA - warm(at(pressure), 0).pressure).toBeCloseTo(892.523, 2);
    expect(15.765 * MPA - warm(at(15.765), 0).pressure).toBeCloseTo(892.523 / 2, 2);
  });

  it('15.34 MPa でも 15.2 MPa でも、ヒーターの働きは同じ', () => {
    // 手計算: 0.0152 m³/秒 × 0.005 秒 ÷（21.4 / 19.1 ＋ 0.197 × 24.6）m³/MPa = 12.738 Pa
    for (const pressure of [15.34, 15.2]) expect(warm(at(pressure, pressure), 0).pressure - pressure * MPA).toBeCloseTo(12.738, 2);
    expect(warm(at(15.42, 15.42), 0).pressure - 15.42 * MPA).toBeCloseTo(12.738 / 2, 2);
  });
});

describe('逃がし弁（PHY-05、AD-05）', () => {
  it('16.2 MPa を越えた時刻から後の分だけ、蒸気が出る', () => {
    const step = warm(at(16.199), 0.01, false);
    expect(step.reliefOpen).toBe(true);
    expect(step.switchedAt).toBeCloseTo(0.1197, 4);
    expect(step.pressure).toBeCloseTo(16205429.0886, 2);
  });

  it('16.06 MPa を下回った時刻から後の分は、蒸気が出ない', () => {
    const step = warm(at(16.061, 15.5, true), -0.01, false);
    expect(step.reliefOpen).toBe(false);
    expect(step.switchedAt).toBeCloseTo(0.0949, 4);
    expect(step.pressure).toBeCloseTo(16052438.53, 2);
  });

  it('開く圧力と閉じる圧力の間では、いまのまま', () => {
    expect(warm(at(16.1), 0, false)).toMatchObject({ pressure: 16.1 * MPA, reliefOpen: false, switchedAt: null });
    const open = warm(at(16.1, 15.5, true), 0, false);
    expect(open).toMatchObject({ reliefOpen: true, switchedAt: null });
    expect(16.1 * MPA - open.pressure).toBeCloseTo((0.49 * 0.005 * 19.1e6) / 21.4, 3);
  });

  it('何度も開閉しても、8 倍細かい刻みとの圧力の差が 0.01% 以下（ENG-05）', () => {
    // 水が、毎秒 0.2 K ずつ温まり続ける。ポンプは止まっている
    const run = (on: Plant) => {
      let state: PressureState = at(15.5);
      const [pressures, switches]: [number[], number[]] = [[], []];
      for (let tick = 0; tick < 20 * on.ticksPerSecond; tick += 1) {
        const step = advancePressure(on, state, WATER + 0.2 * tick * on.tickSeconds, WATER + 0.2 * (tick + 1) * on.tickSeconds, false);
        if (step.switchedAt !== null) switches.push((tick + step.switchedAt) * on.tickSeconds);
        state = step;
        if ((tick + 1) % (on.ticksPerSecond / 200) === 0) pressures.push(step.pressure);
      }
      return { pressures, switches };
    };
    const [coarse, fine] = [run(plant), run(compilePlant(plant.definition, 1600))];
    expect(coarse.switches.length).toBeGreaterThan(10);
    expect(coarse.switches).toHaveLength(fine.switches.length);
    coarse.switches.forEach((seconds, i) => expect(seconds).toBeCloseTo(fine.switches[i] as number, 2));
    expect(Math.max(...coarse.pressures.map((value, i) => Math.abs(value / (fine.pressures[i] as number) - 1)))).toBeLessThan(1e-4);
  });
});

describe('時間をかけた動き（PHY-05）', () => {
  /** 水の温度を変えずに進める */
  function settle(from: PressureState, seconds: number, pump = true): PressureState {
    let state = from;
    for (let tick = 0; tick < seconds * 200; tick += 1) state = warm(state, 0, pump);
    return state;
  }

  it('高い圧力は、スプレーで、指数関数で 15.5 MPa へ戻る。ポンプが止まっていれば、戻らない', () => {
    // 手計算: 0.2 m³/秒 ÷（0.53 MPa × 21.4 m³ / 19.1 MPa）= 0.3368 /秒
    const excess = settle(at(15.9), 5).pressure - 15.5 * MPA;
    expect(excess / (0.4 * MPA * Math.exp(-0.336801 * 5))).toBeCloseTo(1, 2);
    expect(settle(at(15.9), 60).pressure / MPA).toBeCloseTo(15.5, 6);
    expect(settle(at(15.9), 60, false).pressure).toBe(15.9 * MPA);
  });

  it('低い圧力は、ヒーターで、指数関数で 15.5 MPa へ戻る', () => {
    // 手計算: 0.0152 m³/秒 ÷（0.16 MPa ×（21.4 / 19.1 ＋ 0.197 × 24.6）m³/MPa）= 0.01592 /秒
    const lack = 15.5 * MPA - settle(at(15.4, 15.4), 60).pressure;
    expect(lack / (0.1 * MPA * Math.exp(-0.0159219 * 60))).toBeCloseTo(1, 3);
    expect(settle(at(15.4, 15.4), 1200).pressure / MPA).toBeCloseTo(15.5, 6);
  });

  it('でたらめな温度の変化でも、沸き始める圧力は、蒸気の圧力を超えず、上へ跳ばない（付録 A.4）', () => {
    let seed = 1;
    const random = (): number => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647;
    let state: PressureState = at(15.5);
    let [water, speed] = [WATER, 0];
    const seen = { high: 0, flashed: 0, switched: 0 };
    for (let tick = 0; tick < 200_000; tick += 1) {
      if (tick % 100 === 0) speed = (random() - 0.5) * 0.02 - (water - WATER) * 1e-3;
      const next = advancePressure(plant, state, water, water + speed, random() < 0.9);
      expect(next.boilingPressure).toBeLessThanOrEqual(next.pressure);
      // 上げるのはヒーターだけ。15.5 MPa より高ければ、ヒーターは切れている
      if (Math.min(state.pressure, next.pressure) > 15.5 * MPA) {
        seen.high += 1;
        expect(next.boilingPressure).toBeLessThanOrEqual(state.boilingPressure);
      }
      // 下がるのは、水が沸いたときだけ。そのときは、2 つの圧力が同じになる
      if (next.boilingPressure < state.boilingPressure) {
        seen.flashed += 1;
        expect(next.boilingPressure).toBe(next.pressure);
      }
      if (next.switchedAt !== null) seen.switched += 1;
      [state, water] = [next, water + speed];
    }
    // どの場合も、十分に通っている
    expect(Math.min(seen.high, seen.flashed)).toBeGreaterThan(5000);
    expect(seen.switched).toBeGreaterThan(10);
  });

  it('沸き始める圧力にちょうど着く前後で、答えが飛ばない（付録 A.4 の丸め誤差）', () => {
    const steamGive = 21.4 / (19.1 * MPA);
    for (let i = 1; i <= 2000; i += 1) {
      const above = i * 7.3;
      for (const nudge of [1 - 1e-12, 1, 1 + 1e-12]) {
        const step = warm({ ...at(15.8), boilingPressure: 15.8 * MPA - above }, (-above * steamGive * nudge) / 0.936, false);
        expect(Math.abs(step.pressure - (15.8 * MPA - above)), String(i)).toBeLessThan(1e-3);
        expect(Math.abs(step.boilingPressure - (15.8 * MPA - above)), String(i)).toBeLessThan(1e-3);
      }
    }
  });
});
