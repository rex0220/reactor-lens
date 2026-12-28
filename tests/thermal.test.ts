import { describe, expect, it } from 'vitest';
import type { Plant } from '../src/engine/pwr-only';
import { coreRise, heatFlows, moveThermal, pumpHead, type Thermal, thermalRates } from '../src/engine/thermal';
import { toKelvin } from '../src/engine/units';
import { changed, plantOf, put, standard } from './helpers';

const plant = plantOf(standard());
const RATED: Thermal = { fuel: toKelvin(650), water: toKelvin(308), steamSide: toKelvin(275), flow: 1 };

/** 中点法で進める（AD-04）。熱出力（W）・負荷・ポンプの力は、一定にする。 */
function run(on: Plant, from: Thermal, seconds: number, { power, load, head }: { power: number; load: number; head: number }): Thermal {
  let state = from;
  for (let tick = 0; tick < Math.round(seconds * on.ticksPerSecond); tick += 1) {
    const middle = moveThermal(state, thermalRates(on, state, heatFlows(on, state, load), power, head), on.tickSeconds / 2);
    state = moveThermal(state, thermalRates(on, middle, heatFlows(on, middle, load), power, head), on.tickSeconds);
  }
  return state;
}

describe('伝わる熱（PHY-04）', () => {
  it('定格では、燃料から水、水から 2 次側、タービンが、どれも 3,000 MW', () => {
    const flows = heatFlows(plant, RATED, 1);
    for (const heat of [flows.fuelToWater, flows.waterToSteam, flows.turbine]) expect(heat / 3e9).toBeCloseTo(1, 12);
    expect(flows.dump).toBe(0);
  });

  it('定格でない温度と流量。3.3 の式から別に計算した値と比べる', () => {
    const flows = heatFlows(plant, { fuel: toKelvin(600), water: toKelvin(300), steamSide: toKelvin(280), flow: 0.5 }, 1);
    expect(flows.fuelToWater / 2537549893.139).toBeCloseTo(1, 11);
    expect(flows.waterToSteam / 1533974298.067).toBeCloseTo(1, 11);
  });

  it('燃料と水だけなら、温度の差は指数関数で縮み、熱の合計は変わらない', () => {
    const alone: Plant = { ...plant, heat: { ...plant.heat, steamResistance: Number.POSITIVE_INFINITY }, flow: { ...plant.flow, buoyancy: 0 } };
    const { fuelCapacity, waterCapacity, fuelResistance } = alone.heat;
    const end = run(alone, RATED, 8, { power: 0, load: 0, head: 1 });
    // 手計算: 時定数は 3.989 秒
    const timeConstant = fuelResistance / (1 / fuelCapacity + 1 / waterCapacity);
    expect(timeConstant).toBeCloseTo(3.989, 3);
    expect((end.fuel - end.water) / (342 * Math.exp(-8 / timeConstant))).toBeCloseTo(1, 5);
    expect((fuelCapacity * (end.fuel - RATED.fuel) + waterCapacity * (end.water - RATED.water)) / 1e9).toBeCloseTo(0, 6);
    expect([end.steamSide, end.flow]).toEqual([RATED.steamSide, 1]);
  });

  it('水と 2 次側だけなら、温度の差は指数関数で縮む', () => {
    const alone: Plant = { ...plant, heat: { ...plant.heat, fuelResistance: Number.POSITIVE_INFINITY }, flow: { ...plant.flow, buoyancy: 0 } };
    const { waterCapacity, steamSideCapacity, steamResistance } = alone.heat;
    const from = { ...RATED, water: toKelvin(290) };
    const end = run(alone, from, 5, { power: 0, load: 0, head: 1 });
    expect((end.water - end.steamSide) / (15 * Math.exp(-5 * (1 / waterCapacity + 1 / steamSideCapacity) / steamResistance))).toBeCloseTo(1, 5);
    expect(end.fuel).toBe(RATED.fuel);
  });

  it('3 つの温度は、出入りする熱の差を熱容量で割った速さで変わる', () => {
    const rates = thermalRates(plant, RATED, { fuelToWater: 2e9, waterToSteam: 1e9, turbine: 5e8, dump: 1e8 }, 3e9, 1);
    expect(rates.fuel).toBeCloseTo(1e9 / 36e6, 12);
    expect(rates.water).toBeCloseTo(1e9 / 1.25e9, 12);
    expect(rates.steamSide).toBeCloseTo(4e8 / 9e8, 12);
  });

  it('流量が減ると、炉心の出入口の温度の差が広がり、同じ熱を伝えるのに、燃料が熱くなる', () => {
    expect(coreRise(plant, 3e9, 1)).toBe(36);
    expect(coreRise(plant, 3e9, 0.5)).toBe(72);
    expect(coreRise(plant, 1.5e9, 1)).toBe(18);
    expect(heatFlows(plant, { ...RATED, flow: 0.5 }, 1).fuelToWater).toBeLessThan(3e9);
  });
});

describe('タービンと 2 次系の弁（PHY-08）', () => {
  const at = (celsius: number, load: number) => heatFlows(plant, { ...RATED, steamSide: toKelvin(celsius) }, load);

  it('タービンは、要求のぶんだけ使う。蒸気の圧力が下がると、弁を全開にしても足りない', () => {
    expect(at(275, 0.5).turbine).toBe(1.5e9);
    expect(at(275, 1.1).turbine / 3.3e9).toBeCloseTo(1, 12);
    expect(at(260, 1).turbine / 2639059143.163).toBeCloseTo(1, 11);
    expect(at(260, 0.5).turbine).toBe(1.5e9);
    expect(at(290, 0).turbine).toBe(0);
  });

  it('弁は、292 ℃ から、温度に比例して熱を逃がし、3,600 MW で頭打ちになる', () => {
    expect(at(291.9, 0).dump).toBe(0);
    expect(at(294, 0).dump / 750e6).toBeCloseTo(1, 9);
    expect(at(301.5, 0).dump / 3562.5e6).toBeCloseTo(1, 9);
    expect(at(301.7, 0).dump).toBe(3.6e9);
  });
});

describe('流量（PHY-09、AD-09）', () => {
  it('ポンプの力は、回転の速さの 2 乗。止めたら 0', () => {
    expect(pumpHead(plant, true, 1)).toBeCloseTo(0.989, 12);
    expect(pumpHead(plant, true, 0.5)).toBeCloseTo(0.989 / 4, 12);
    expect(pumpHead(plant, false, 1)).toBe(0);
  });

  it('ポンプを止めた後は、浮く力が無ければ 1 / (1 + t / 10) で減る', () => {
    const still: Plant = { ...plant, flow: { ...plant.flow, buoyancy: 0 } };
    for (const seconds of [1, 10, 90]) expect(run(still, RATED, seconds, { power: 3e9, load: 1, head: 0 }).flow * (1 + seconds / 10)).toBeCloseTo(1, 5);
  });

  it('自然循環の流量は、残っている熱で決まる。手計算: （0.011 × 熱）の 3 乗根', () => {
    // 燃料から水への熱を、決めた値に固定する
    for (const [share, expected] of [[0.0132, 0.05256], [0.05, 0.08193]] as const) {
      let state: Thermal = { ...RATED, flow: 0.3 };
      const flows = { fuelToWater: share * 3e9, waterToSteam: 0, turbine: 0, dump: 0 };
      for (let tick = 0; tick < 400_000; tick += 1) state = moveThermal(state, thermalRates(plant, state, flows, 0, 0), plant.tickSeconds);
      expect(state.flow).toBeCloseTo(expected, 5);
    }
  });
});

describe('始めの釣り合い（DEF-04、PHY-04）', () => {
  it.each([100, 75, 50, 25, 10])('出力 %d% で、熱がすべて等しく、流量も動かず、600 秒後も変わらない', (percent) => {
    const { start, ...rest } = plantOf(changed(put('start.power', percent)));
    const on = { start, ...rest };
    const power = start.power * 3e9;
    const flows = heatFlows(on, start, start.power);
    for (const heat of [flows.fuelToWater, flows.waterToSteam, flows.turbine + flows.dump]) expect(Math.abs(heat / power - 1)).toBeLessThan(1e-12);
    const head = pumpHead(on, true, 1);
    expect(Math.abs(thermalRates(on, start, flows, power, head).flow)).toBeLessThan(1e-15);
    const { fuel, water, steamSide, flow } = start;
    const end = run(on, { fuel, water, steamSide, flow }, 600, { power, load: start.power, head });
    for (const key of ['fuel', 'water', 'steamSide', 'flow'] as const) expect(Math.abs(end[key] / start[key] - 1), key).toBeLessThan(1e-9);
  });
});
