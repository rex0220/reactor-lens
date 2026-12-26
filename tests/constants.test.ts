import { describe, expect, it } from 'vitest';
import {
  boilingPoint,
  DECAY_GROUPS,
  DELAYED_GROUPS,
  FLASHING,
  NO_LOAD_TEMPERATURE,
  PRESSURE_CONTROL,
  PRESSURE_LIMIT,
  rodShare,
  scramShare,
  STEAM_STIFFNESS,
  TURBINE_FLOW_SLOPE,
  TURBINE_TRIP_RATE,
  TURBINE_VALVE_LIMIT,
  VOLUME_LIMIT,
} from '../src/engine/constants';
import { MPA, toCelsius } from '../src/engine/units';

const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);

describe('中性子の定数（PHY-02・PHY-03）', () => {
  it('遅発中性子の 6 群は、割合の合計が 1 で、減る速さの順に並ぶ', () => {
    expect(DELAYED_GROUPS).toHaveLength(6);
    expect(sum(DELAYED_GROUPS.map(({ share }) => share))).toBeCloseTo(1, 12);
    const speeds = DELAYED_GROUPS.map(({ decay }) => decay);
    expect(speeds).toEqual([...speeds].sort((a, b) => a - b));
    // もとの寿命の平均。設計書 付録 A の表の値から、別に計算した
    expect(sum(DELAYED_GROUPS.map(({ share, decay }) => share / decay))).toBeCloseTo(13.0345, 4);
  });

  it('崩壊熱の 9 群は、合計が定格の 6.77%', () => {
    expect(DECAY_GROUPS).toHaveLength(9);
    expect(sum(DECAY_GROUPS.map(({ share }) => share))).toBeCloseTo(0.06771, 10);
  });

  // ANS-5.1（1973）の表。Garland, "Decay Heat Estimates for MNR", 1999 の付録 2 から
  it.each([[0.1, 0.0675], [1, 0.0625], [2, 0.059], [4, 0.0552], [6, 0.0533], [8, 0.0512], [10, 0.05], [20, 0.045], [40, 0.0396], [60, 0.0365], [80, 0.0346], [100, 0.0331], [200, 0.0275], [400, 0.0235], [600, 0.0211], [800, 0.0196], [1e3, 0.0185], [2e3, 0.0157], [4e3, 0.0128], [6e3, 0.0112], [8e3, 0.0105], [1e4, 0.00965], [2e4, 0.00795], [4e4, 0.00625], [6e4, 0.00566], [8e4, 0.00505], [1e5, 0.00475], [2e5, 0.004], [4e5, 0.00339], [6e5, 0.0031], [8e5, 0.00282], [1e6, 0.00267]])('長く運転して止めた %d 秒後の崩壊熱は、定格の %d 倍。差は 2% 以内（要件は 5%）', (seconds, expected) => {
    const left = sum(DECAY_GROUPS.map(({ share, timeConstant }) => share * Math.exp(-seconds / timeConstant)));
    expect(Math.abs(left / expected - 1)).toBeLessThan(0.02);
  });
});

describe('制御棒とスクラム（PHY-06）', () => {
  it('動かす棒の効き目は、端で小さく、中ほどで大きい', () => {
    expect([0, 0.5, 1].map(rodShare)).toEqual([0, 0.5, 1]);
    const step = (from: number): number => rodShare(from + 0.01) - rodShare(from);
    expect(step(0)).toBeLessThan(0.0001);
    expect(step(0.99)).toBeLessThan(0.0001);
    expect(step(0.495)).toBeCloseTo(0.02, 4);
    for (let i = 0; i < 100; i += 1) expect(step(i / 100)).toBeGreaterThan(0);
  });

  it('定格の 20% 挿入から全部抜くと +195 pcm、17% まで抜くと +72 pcm（設計書 AD-08・3.8）', () => {
    // 手計算: 4000 ×（0.2 − sin(0.4π) / 2π）= 194.54
    expect(4000 * rodShare(0.2)).toBeCloseTo(194.54, 2);
    expect(4000 * (rodShare(0.2) - rodShare(0.17))).toBeCloseTo(72.4, 1);
  });

  it('スクラムの反応度は、NEA/NSC/DOC(99)8 の表 5.3.2 の点を通り、間は直線で、2.3 秒で全部入る', () => {
    const table = [[0, 0], [0.2, 0.0058], [0.3, 0.0099], [0.4, 0.0183], [0.6, 0.0529], [0.8, 0.1233], [1, 0.2141], [1.2, 0.3309], [1.4, 0.5075], [1.6, 0.7296], [1.8, 0.913], [2, 0.9926], [2.2, 0.9999], [2.3, 1]] as const;
    for (const [seconds, share] of [[-1, 0], ...table, [100, 1]] as const) expect(scramShare(seconds), String(seconds)).toBe(share);
    expect(scramShare(0.1)).toBeCloseTo(0.0029, 12);
    expect(scramShare(1.5)).toBeCloseTo((0.5075 + 0.7296) / 2, 12);
    for (let i = 0; i < 230; i += 1) expect(scramShare((i + 1) / 100)).toBeGreaterThan(scramShare(i / 100));
  });
});

describe('水の沸点（PHY-11）', () => {
  // IAPWS-IF97 の領域 4 の式の値。別の計算（Python の iapws 1.5）で求めた
  it.each([[7, 285.83], [8, 295.0091], [10, 310.9995], [12.96, 330.6171], [14, 336.6694], [15.5, 344.7916], [16.55, 350.1026], [17.34, 353.9166], [18, 356.9918]])('%d MPa で %d ℃', (pressure, expected) => {
    expect(Math.abs(toCelsius(boilingPoint(pressure * MPA)) - expected)).toBeLessThan(0.01);
  });
});

describe('そのほかの定数（設計書 3.3・付録 A.1）', () => {
  it('圧力は、出典の psig を絶対圧に直して、0.01 MPa に丸めた値', () => {
    const fromGauge = (psig: number): number => Number((((psig + 14.696) * 6894.757) / MPA).toFixed(2));
    expect(PRESSURE_CONTROL).toEqual({ target: 15.5 * MPA, sprayFull: fromGauge(2310) * MPA, heaterFull: fromGauge(2210) * MPA });
    expect(PRESSURE_LIMIT).toBe(fromGauge(2500) * MPA);
    expect([2385, 1865, 2335].map(fromGauge)).toEqual([16.55, 12.96, 16.2]); // 定義の trips と reliefOpen に書く値
  });

  it('出力 0 で待つときの温度は、557 °F', () => {
    expect(toCelsius(NO_LOAD_TEMPERATURE)).toBeCloseTo((557 - 32) / 1.8, 1);
  });

  it('加圧器とタービン', () => {
    expect([STEAM_STIFFNESS, FLASHING * MPA, VOLUME_LIMIT]).toEqual([19.1e6, 0.197, 1]);
    expect([TURBINE_VALVE_LIMIT, TURBINE_FLOW_SLOPE, 1 / TURBINE_TRIP_RATE]).toEqual([1.1, 0.0149, 0.5]);
  });
});
