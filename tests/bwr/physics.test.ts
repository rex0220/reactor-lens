// 泡の割合、圧力容器、弁、制御棒の式（PHY-17〜21・PHY-23・PHY-25、TST-14。設計書 7.4）
import { describe, expect, it } from 'vitest';
import { initialState } from '../../src/engine';
import { rodAfter, travelIn } from '../../src/engine/bwr/rods';
import { reactivityParts, totalReactivity } from '../../src/engine/bwr/state';
import { isBypassed, type Moving, ratesOf, steamFlows, valveGoal, valveRate } from '../../src/engine/bwr/vessel';
import { balancedVoid, boilingShare, densityRatio, qualityAt } from '../../src/engine/bwr/void';
import { boilingPoint } from '../../src/engine/constants';
import { bwr } from './helpers';

const plant = bwr();
const { bubbles } = plant;
const MPA = 1e6;

/**
 * 圧力（MPa）、蒸気と水の密度の比、沸いている長さの割合、沸点（℃）。
 * IAPWS-IF97 の領域 1・2・4 の式から、製品のコードを使わずに求めた。給水は、7.03 MPa・464.32 K の 815.42 kJ/kg
 */
const IF97: readonly (readonly [pressure: number, density: number, boiling: number, celsius: number])[] = [
  [5.9, 0.0398238, 0.8007, 274.4919],
  [6, 0.0406572, 0.797724, 275.5864],
  [6.5, 0.0449268, 0.783158, 280.8589],
  [7, 0.0493746, 0.769043, 285.83],
  [7.03, 0.0496474, 0.768209, 286.1196],
  [7.5, 0.0540124, 0.755293, 290.5367],
  [8, 0.0588529, 0.741837, 295.0091],
  [8.58, 0.0647407, 0.726516, 299.9363],
  [8.7, 0.0659976, 0.723377, 300.9236],
];

describe('水と蒸気の性質（PHY-17）', () => {
  it.each(IF97)('%d MPa で、IF97 の値と合う', (pressure, density, boiling, celsius) => {
    expect(Math.abs(densityRatio(pressure * MPA) - density)).toBeLessThan(2e-5);
    expect(Math.abs(boilingShare(pressure * MPA) - boiling)).toBeLessThan(1.2e-4);
    expect(Math.abs(boilingPoint(pressure * MPA) - 273.15 - celsius)).toBeLessThan(0.07);
  });
});

describe('釣り合いの泡の割合（PHY-17、TST-14）', () => {
  it('公開された試験の始めの状態で、30.4% と 5% 以内で合う', () => {
    // 熱出力 2,030/3,293、炉心の流量 10,445/12,915、6.79847 MPa（NEA/NSC/DOC(2001)1）
    const share = balancedVoid(bubbles, 2030 / 3293, 10_445 / 12_915, 6.79847 * MPA);
    expect(Math.abs(share / 0.304 - 1)).toBeLessThan(0.05);
    expect(share).toBeCloseTo(0.3167, 4); // 付録 F.1
    expect(qualityAt(bubbles, 2030 / 3293, 10_445 / 12_915)).toBeCloseTo(0.0983, 4);
  });

  it('高さごとの泡の割合を、細かく足した平均と合う', () => {
    // 沸き始めてから出口まで、蒸気の割合が 0 からまっすぐ増える。泡の割合は、割合と密度の比と速さの比から決まる
    for (const [heat, flow, pressure] of [[1, 1, 7.03], [0.6, 1, 6.5], [1.2, 0.6, 8.5], [0.05, 1.02, 6]] as const) {
      const ratio = 1.33 * densityRatio(pressure * MPA);
      const parts = 20_000;
      let sum = 0;
      for (let i = 0; i < parts; i += 1) {
        const quality = ((i + 0.5) / parts) * ((0.129 * heat) / flow);
        sum += quality / (quality + ratio * (1 - quality)) / parts;
      }
      expect(balancedVoid(bubbles, heat, flow, pressure * MPA)).toBeCloseTo(boilingShare(pressure * MPA) * sum, 7);
    }
  });

  it('熱が増えれば増え、流量か圧力が増えれば減る。熱が無ければ 0', () => {
    const at = (heat: number, flow = 1, pressure = 7.03): number => balancedVoid(bubbles, heat, flow, pressure * MPA);
    for (let heat = 0; heat < 3; heat += 0.05) expect(at(heat + 0.05)).toBeGreaterThan(at(heat));
    for (let flow = 0.6; flow < 1; flow += 0.05) expect(at(1, flow + 0.05)).toBeLessThan(at(1, flow));
    for (let pressure = 5.9; pressure < 8.6; pressure += 0.1) expect(at(1, 1, pressure + 0.1)).toBeLessThan(at(1, 1, pressure));
    expect([at(0), at(-0.1), qualityAt(bubbles, -0.1, 1)]).toEqual([0, 0, 0]);
  });

  it('熱がとても少ない所では、式を替える。替わり目でも、つながっている', () => {
    // k = 0.001 になる熱の、すぐ両側
    const ratio = 1.33 * densityRatio(7.03 * MPA);
    const edge = (1e-3 * ratio) / (0.129 * (1 - ratio));
    const [below, above] = [edge * (1 - 1e-9), edge * (1 + 1e-9)].map((heat) => balancedVoid(bubbles, heat, 1, 7.03 * MPA)) as [number, number];
    expect(Math.abs(above / below - 1)).toBeLessThan(1e-6);
    expect(balancedVoid(bubbles, 1e-12, 1, 7.03 * MPA)).toBeGreaterThan(0);
  });
});

describe('熱の流れと弁（PHY-19・PHY-20・PHY-25）', () => {
  const start = initialState(plant);
  const at = (change: Partial<Moving>): Moving => ({ fuel: start.fuel, void: start.void, pressure: start.pressure, boilingPressure: start.boilingPressure, valve: start.valve, ...change });

  it('弁を通る蒸気は、開きと圧力に比例する', () => {
    for (const [valve, pressure] of [[1, 7.03], [0.5, 7.03], [1, 6.5], [1.1, 7.5], [0, 7]] as const) expect(steamFlows(plant, at({ valve, pressure: pressure * MPA })).valve).toBeCloseTo((3e9 * valve * pressure) / 7.03, 3);
  });

  it('逃がし弁は、7.72 MPa から 7.86 MPa まで、圧力に比例して開き、全開で定格の 68%', () => {
    for (const [pressure, share] of [[7, 0], [7.72, 0], [7.755, 0.17], [7.79, 0.34], [7.86, 0.68], [8.5, 0.68]] as const) expect(steamFlows(plant, at({ pressure: pressure * MPA })).relief / 3e9, String(pressure)).toBeCloseTo(share, 9);
  });

  it('圧力の調整の目標は、6.823 MPa で 0、7.03 MPa で 100%、上の端は 110%。0.3 秒の遅れで追う', () => {
    for (const [pressure, goal] of [[6.5, 0], [6.823, 0], [6.9265, 0.5], [7.03, 1], [7.0507, 1.1], [7.5, 1.1]] as const) {
      expect(valveGoal(plant, pressure * MPA), String(pressure)).toBeCloseTo(goal, 9);
      expect(valveRate(plant, pressure * MPA, 0.8)).toBeCloseTo((goal - 0.8) / 0.3, 8);
    }
  });

  it('手で書いた式と、傾きが合う（7.4）', () => {
    const [fuel, share, pressure, boilingPressure, valve, flow, heat] = [900, 0.3, 7.3 * MPA, 7.2 * MPA, 0.9, 0.8, 2.5e9];
    const now = { fuel, void: share, pressure, boilingPressure, valve };
    const toWater = (3e9 * (fuel - boilingPoint(pressure))) / (973.15 - boilingPoint(7.03 * MPA));
    const passed = (280 * 8.78 * 0.1 * 1e6) / 1; // 差 0.1 MPa を、1 秒で縮める
    const rise = (toWater - 3e9 * 0.9 * (7.3 / 7.03) - passed) / (280 * 8.78); // Pa/s
    const rates = ratesOf(plant, now, flow, steamFlows(plant, now), heat);
    const balanced = balancedVoid(bubbles, toWater / 3e9, flow, pressure);
    const close = (value: number, expected: number): void => expect(Math.abs(value / expected - 1)).toBeLessThan(1e-9);
    close(rates.fuel, (heat - toWater) / 57e6);
    close(rates.pressure, rise);
    close(rates.boilingPressure, passed / (210 * 51.4));
    close(rates.void, (balanced - share) / 0.7 - 1.3 * share * (rise / 1e6));
    close(rates.valve, (1.1 - 0.9) / 0.3);
  });

  it('スクラムの後、蒸気が定格の 25% を下回っている間は、タービンを通さない（P59・P68）', () => {
    expect([[false, 0.1], [true, 0.2499], [true, 0.25], [true, 1]].map(([isScrammed, share]) => isBypassed(plant, isScrammed as boolean, 3e9 * (share as number)))).toEqual([false, true, false, false]);
  });
});

describe('反応度（PHY-18）', () => {
  it('3 つの内訳は、手で計算した値と合い、合計は足し算', () => {
    const { fuel, void: share } = plant.start;
    const parts = reactivityParts(plant, 0.1, { fuel: fuel + 50, void: share - 0.02 });
    const s = (x: number): number => x - Math.sin(2 * Math.PI * x) / (2 * Math.PI);
    expect(parts.rods * 1e5).toBeCloseTo(10_000 * (s(0.15) - s(0.1)), 8);
    expect(parts.doppler * 1e5).toBeCloseTo(-90, 9);
    expect(parts.void * 1e5).toBeCloseTo(200, 9);
    expect(totalReactivity(parts)).toBeCloseTo(parts.rods + parts.doppler + parts.void, 15);
    // 全部抜いても +212 pcm（P57）
    expect(reactivityParts(plant, 0, plant.start).rods * 1e5).toBeCloseTo(212, 0);
  });
});

describe('スクラムの棒の動き（PHY-23）', () => {
  it('出典の表の点を通り、間はまっすぐ', () => {
    for (const [seconds, feet] of [[0, 0], [0.12, 0], [0.16, 0.0935], [0.247, 0.5], [0.354, 1], [0.457, 1.5], [2.5, 10.2], [3.08, 12], [5, 12]] as const) expect(travelIn(seconds), String(seconds)).toBeCloseTo(feet / 12, 12);
    expect(travelIn(0.06)).toBe(0);
    expect(travelIn(0.3005)).toBeCloseTo(0.75 / 12, 12);
    for (let i = 0; i < 700; i += 1) expect(travelIn((i + 1) * 0.005)).toBeGreaterThanOrEqual(travelIn(i * 0.005));
  });

  it('どこから始めても 100% で止まり、3.08 秒の後は、ちょうど 1', () => {
    for (const start of [0, 0.0003, 0.15, 0.7, 1]) {
      for (const late of [0, 0.3, 0.77]) {
        let [rod, now] = [start, late * 0.005];
        while (now < 3.2) {
          const next = rodAfter(rod, now, now + 0.005);
          expect(next).toBeGreaterThanOrEqual(rod);
          expect(next).toBeLessThanOrEqual(1);
          expect(Math.abs(next - Math.min(start + travelIn(now + 0.005), 1))).toBeLessThan(1e-12);
          now += 0.005;
          if (now >= 3.08) expect(next).toBe(1);
          rod = next;
        }
      }
    }
  });
});
