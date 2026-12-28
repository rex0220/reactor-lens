import { describe, expect, it } from 'vitest';
import type { Plant } from '../src/engine/pwr-only';
import { DELAYED_GROUPS } from '../src/engine/constants';
import { compilePlant } from '../src/engine/definition/compile';
import { advanceDecay, advanceNeutrons, decayHeat, reactivityParts, thermalPower, totalReactivity } from '../src/engine/kinetics';
import { fromPcm } from '../src/engine/units';
import { changed, plantOf, put, standard } from './helpers';
import { stepResponse } from './point-kinetics';

const plant = plantOf(standard());
const { kinetics } = plant;
const SIX = DELAYED_GROUPS.map(() => 1);
type Neutrons = { neutron: number; precursors: readonly number[] };

/** 中性子の源を除いた係数。厳密な答えには、源を入れていない */
const sourceless = ({ kinetics: all }: Plant): Plant['kinetics'] => ({ ...all, sourceBalance: 0, whole: { ...all.whole, supply: 0 }, half: { ...all.half, supply: 0 } });
/** 一定の反応度で 1 刻み進める。解けなければ、テストを落とす。 */
function advance(coefficients: Plant['kinetics'], from: Neutrons, reactivity: number) {
  const next = advanceNeutrons(coefficients, from, reactivity, reactivity);
  if (!next) throw new Error('計算できない');
  return next;
}

describe('中性子（PHY-02、AD-02）', () => {
  it('比べる相手の厳密な答えは、釣り合った 1 から始まる', () => {
    for (const pcm of [195, -4526]) {
      const exact = stepResponse(fromPcm(pcm), 0.0065, 2e-5);
      for (const value of [exact.neutron(0), ...exact.precursors(0)]) expect(value).toBeCloseTo(1, 12);
    }
  });

  it.each([20, 50, 100, 195, -20, -100, -1000, -4526])('%d pcm を与えて 0.1〜60 秒の、すべての刻みで、厳密な答えとの差が 100 万分の 1 以下', (pcm) => {
    const coefficients = sourceless(plant);
    const exact = stepResponse(fromPcm(pcm), 0.0065, 2e-5);
    let state: Neutrons = { neutron: 1, precursors: SIX };
    let [worst, produced] = [0, 0];
    for (let tick = 1; tick <= 12_000; tick += 1) {
      const next = advance(coefficients, state, fromPcm(pcm));
      state = next;
      produced += next.mean * plant.tickSeconds;
      if (tick >= 20) worst = Math.max(worst, Math.abs(next.neutron / exact.neutron(tick / 200) - 1));
    }
    expect(worst).toBeLessThan(1e-6);
    exact.precursors(60).forEach((value, i) => expect(Math.abs((state.precursors[i] as number) / value - 1), `群 ${i}`).toBeLessThan(1e-6));
    // 刻みの間の平均の出力を足した値は、出た熱になる（PHY-07）。−4,526 pcm を一瞬で入れると、最初の 1 刻みの中で出力が急に落ちるので、粗くなる
    expect(Math.abs(produced / exact.produced(60) - 1)).toBeLessThan(pcm === -4526 ? 1e-3 : 1e-4);
  });

  it('落ち着いた後の増え方は、逆時間方程式の根と同じ', () => {
    for (const pcm of [20, 50, 100, 195]) {
      const coefficients = sourceless(plant);
      let state: Neutrons = { neutron: 1, precursors: SIX };
      let before = 1;
      for (let tick = 1; tick <= 60_000; tick += 1) {
        if (tick === 59_801) before = state.neutron;
        state = advance(coefficients, state, fromPcm(pcm));
      }
      expect(Math.abs(Math.log(state.neutron / before) / stepResponse(fromPcm(pcm), 0.0065, 2e-5).lasting - 1), `${pcm} pcm`).toBeLessThan(0.001);
    }
  });

  it('刻みを半分にすると、誤差は約 4 分の 1 になる', () => {
    const errorAt = (ticksPerSecond: number): number => {
      const coefficients = sourceless(compilePlant(plant.definition, ticksPerSecond));
      let state: Neutrons = { neutron: 1, precursors: SIX };
      for (let tick = 0; tick < ticksPerSecond; tick += 1) state = advance(coefficients, state, fromPcm(195));
      return state.neutron / stepResponse(fromPcm(195), 0.0065, 2e-5).neutron(1) - 1;
    };
    const ratio = errorAt(200) / errorAt(400);
    expect(ratio).toBeGreaterThan(3.8);
    expect(ratio).toBeLessThan(4.2);
  });

  it('反応度が変わる途中では、半分と終わりの値を、それぞれの所で使う', () => {
    // 1 秒で 0 から 100 pcm まで、直線で増やす。使う所を取り違えると、差は 1 万分の 1 を超える
    const ramped = (ticksPerSecond: number): number => {
      const coefficients = sourceless(compilePlant(plant.definition, ticksPerSecond));
      let state: Neutrons = { neutron: 1, precursors: SIX };
      for (let tick = 0; tick < ticksPerSecond; tick += 1) {
        state = advanceNeutrons(coefficients, state, fromPcm(100) * ((tick + 0.5) / ticksPerSecond), fromPcm(100) * ((tick + 1) / ticksPerSecond)) as Neutrons;
      }
      return state.neutron;
    };
    expect(Math.abs(ramped(200) / ramped(12_800) - 1)).toBeLessThan(1e-6);
  });

  it.each([100, 75, 50, 25, 10])('源があっても、出力 %d% の始めの釣り合いから動かない（AD-13）', (percent) => {
    const start = plantOf(changed(put('start.power', percent)));
    const { power } = start.start;
    let state: Neutrons = { neutron: power, precursors: SIX.map(() => power) };
    for (let tick = 0; tick < 120_000; tick += 1) state = advance(start.kinetics, state, 0);
    for (const value of [state.neutron, ...state.precursors]) expect(Math.abs(value / power - 1)).toBeLessThan(1e-11);
  });

  it('全部の棒が入った後は、源の働きで、定格の 10 億分の 1 ほどに落ち着く（AD-13）', () => {
    // 手計算: S・Λ / 0.04526 = 1e-6 × 2e-5 / 0.04526
    const level = 4.419e-10;
    let state: Neutrons = { neutron: level, precursors: SIX.map(() => level) };
    for (let tick = 0; tick < 20_000; tick += 1) state = advance(kinetics, state, -0.04526);
    expect(Math.abs(state.neutron / level - 1)).toBeLessThan(0.001);
  });

  it('解けなければ、切り上げずに `null` を返す（ENG-07、AD-03）', () => {
    const rated: Neutrons = { neutron: 1, precursors: SIX };
    expect(advanceNeutrons(kinetics, rated, 0.0065, 0.0065)).not.toBeNull();
    expect(advanceNeutrons(kinetics, rated, 0, 0.012)).toBeNull(); // 1 回で進めるほうだけ、解けない
    expect(advanceNeutrons(kinetics, rated, 0, 0.02)).toBeNull();
    expect(advanceNeutrons(kinetics, rated, 0.02, 0)).toBeNull(); // 前の半分が解けない
    for (const value of [Number.NaN, Number.POSITIVE_INFINITY, 0, -1]) {
      expect(advanceNeutrons(sourceless(plant), { neutron: value, precursors: SIX.map(() => value) }, 0, 0), String(value)).toBeNull();
    }
  });

  it('渡した値を書き換えない（ENG-03）', () => {
    const from = Object.freeze({ neutron: 1, precursors: Object.freeze([...SIX]) });
    expect(advance(kinetics, from, 0.001).precursors).not.toBe(from.precursors);
    expect(from).toEqual({ neutron: 1, precursors: SIX });
  });
});

describe('崩壊熱（PHY-03）', () => {
  const NINE = kinetics.decayGroups.map(() => 1);

  it('出力が 0 になってから 1 時間の、減り方が、指数関数の和と同じ', () => {
    let decay = NINE;
    for (let tick = 1; tick <= 720_000; tick += 1) {
      decay = advanceDecay(kinetics, decay, 0);
      if (![1, 200, 12_001, 720_000].includes(tick)) continue;
      const expected = kinetics.decayGroups.reduce((sum, { share, timeConstant }) => sum + share * Math.exp(-tick / 200 / timeConstant), 0);
      expect(Math.abs(decayHeat(kinetics, decay) / expected - 1), `${tick / 200} 秒`).toBeLessThan(1e-9);
    }
    expect(decayHeat(kinetics, decay)).toBeCloseTo(0.0132, 4); // 1 時間後 1.32%（付録 A.5）
  });

  it('出力が一定なら、その値へ近づき、着けば動かない', () => {
    let decay = NINE.map(() => 0);
    for (let tick = 0; tick < 400; tick += 1) decay = advanceDecay(kinetics, decay, 0.5);
    expect(decay[0]).toBeCloseTo(0.5 * (1 - Math.exp(-1)), 12); // 時定数 2 秒の群の、2 秒後
    expect(advanceDecay(kinetics, NINE, 1)).toEqual(NINE);
  });

  it('定格の熱出力は 1。出力が急に 0 になっても、崩壊熱の 6.77% は残る', () => {
    expect(thermalPower(kinetics, 1, NINE)).toBeCloseTo(1, 14);
    expect(thermalPower(kinetics, 0, NINE)).toBeCloseTo(0.06771, 12);
    expect(thermalPower(kinetics, 0.5, NINE)).toBeCloseTo(0.5 * 0.93229 + 0.06771, 12);
  });

  it('崩壊熱を無しにすると、熱出力は、核分裂の出力と同じ', () => {
    const none = plantOf(changed(put('core.decayHeat', false))).kinetics;
    expect(advanceDecay(none, [], 1)).toEqual([]);
    expect(thermalPower(none, 0.3, [])).toBe(0.3);
  });
});

describe('反応度の内訳（PHY-01・PHY-06、GEN-02）', () => {
  const { fuel, water } = plant.start;
  /** キセノンとホウ素を計算しない実験での値 */
  const NONE = { xenon: 0, boron: 0 };

  it.each([100, 50, 10])('出力 %d% の始めは、どれも 0（AD-06）', (percent) => {
    const other = plantOf(changed(put('start.power', percent)));
    for (const part of Object.values(reactivityParts(other, 0.2, null, other.start.fuel, other.start.water, NONE))) expect(Math.abs(part)).toBe(0);
  });

  it('3 つを別々に求め、合計は、その足し算', () => {
    const parts = reactivityParts(plant, 0.17, null, fuel + 10, water - 2, NONE);
    expect(parts.rods).toBeCloseTo(fromPcm(72.4), 6);
    expect(parts.doppler).toBeCloseTo(fromPcm(-25), 12);
    expect(parts.moderator).toBeCloseTo(fromPcm(40), 12);
    expect(totalReactivity(parts)).toBe(parts.rods + parts.doppler + parts.moderator);
    // 計算しない実験では、足す順も v1.0.0 のまま。順を変えると、最後の桁が変わる（DEF-09）
    const [rods, doppler, moderator] = [0.1, 0.2, 0.3];
    expect(rods + doppler + moderator).not.toBe(rods + (doppler + moderator));
    expect(totalReactivity({ rods, doppler, moderator, xenon: 0, boron: 0 })).toBe(rods + doppler + moderator);
  });

  it('棒を抜くと正、入れると負。全部抜いて +195 pcm、全部入れて −3,805 pcm', () => {
    expect(reactivityParts(plant, 0, null, fuel, water, NONE).rods).toBeCloseTo(0.0019454, 7);
    expect(reactivityParts(plant, 1, null, fuel, water, NONE).rods).toBeCloseTo(0.0019454 - 0.04, 7);
  });

  it('スクラムした時刻の値から、表の割合で、−4,526 pcm へ移る', () => {
    const rods = (dropping: number | null): number => reactivityParts(plant, 0.17, dropping, fuel, water, NONE).rods;
    const before = rods(null);
    expect(rods(0)).toBe(before);
    expect(rods(1.6)).toBeCloseTo(before * (1 - 0.7296) - 0.04526 * 0.7296, 12);
    expect(rods(2.3)).toBeCloseTo(-0.04526, 12);
    expect(rods(1000)).toBe(rods(2.3));
  });
});
