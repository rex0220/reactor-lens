// 使われなかった仮の値だけが違う組を省いても、結果が変わらないこと（設計書 6.12）
import { describe, expect, it } from 'vitest';
import { initialState, type State } from '../src/engine/pwr-only';
import { AUTO_SAMPLES, SAMPLES } from '../src/samples';
import { checkOutcomes } from './checks/outcomes';
import { every, type Report, Tally } from './checks/report';
import { checkSlowOutcomes, COARSE, observeSlow } from './checks/slow-outcomes';
import { cover, IDLE, together, watchUse } from './checks/unused';
import { COMBINATIONS, type Json, plantOf, put, startupJson, TWELVE, variant } from './helpers';
import { runTicks } from './run';

const bit = (path: string): number => 1 << TWELVE.findIndex(([each]) => each === path);
const [RELIEF, SPRAY, DUMP] = ['pressurizer.reliefFlow', 'pressurizer.spray', 'secondary.dumpSlope'].map(bit) as [number, number, number];

/** 状態の中の値を、すべて数にして並べる。無い値（null）は NaN、文字（スクラムのわけ）は 1 字ずつの番号にする（2F-01） */
function numbersIn(value: unknown): number[] {
  if (typeof value === 'number') return [value];
  if (typeof value === 'object' && value !== null) return Object.values(value).flatMap(numbersIn);
  if (typeof value === 'string') return [...value].map((letter) => letter.codePointAt(0)!);
  return [value === true ? 1 : value === false ? 0 : Number.NaN];
}
const bitsOf = (numbers: readonly number[]): Buffer => Buffer.from(new Float64Array(numbers).buffer);
/** すべての刻みの状態の、すべての値。縮めずに、ビットのまま比べる（2C-04） */
function trace(json: Json, seconds: number): { readonly bits: Buffer; readonly unused: number } {
  const plant = plantOf(json);
  const use = watchUse(plant);
  const numbers: number[] = [];
  runTicks(plant, seconds, (state: State) => {
    use.see(state);
    for (const each of numbersIn(state)) numbers.push(each);
  });
  return { bits: bitsOf(numbers), unused: use.unused() };
}
const withLoad = (load: number): Json => ({ ...structuredClone(SAMPLES['load-drop-1']), schedule: [{ at: 10, set: { load } }] });

describe('使われなかった値を見分ける', () => {
  it.each([
    ['制御棒を少し抜く', SAMPLES['rod-out-1'], 120, RELIEF | DUMP],
    ['負荷を急に減らす', SAMPLES['load-drop-1'], 120, RELIEF | DUMP],
    ['ポンプが止まる', SAMPLES['pump-stop-1'], 120, RELIEF | SPRAY],
    ['ホウ素を薄める', SAMPLES['boron-dilute-1'], 120, RELIEF | DUMP],
    ['負荷を 10% へ', withLoad(10), 60, 0],
    // 起動（TST-17）。棒を深めに抜いて、早く熱を出す
    ['臨界に近づける', SAMPLES['startup-approach-1'], 120, RELIEF | DUMP],
    ['臨界を越えて、熱が出る', startupJson(put('schedule', [{ at: 1, set: { rod: 38 } }])), 240, RELIEF],
    // 自動の調整（TST-22）
    ['自動で温度を合わせる', AUTO_SAMPLES['auto-step-1'], 120, RELIEF | DUMP],
    ['夜に下げて、朝に戻す', AUTO_SAMPLES['auto-night-1'], 120, RELIEF | DUMP],
  ])('%s: 使われなかった値を変えても、すべての刻みがビットまで同じ。使われた値を変えると違う', (_, json, seconds, expected) => {
    for (const index of [1755, 2340]) {
      const { bits, unused } = trace(variant(json, index), seconds);
      expect(unused).toBe(expected);
      for (const each of [RELIEF, SPRAY, DUMP]) expect(trace(variant(json, index ^ each), seconds).bits.equals(bits), `${index}: ${each}`).toBe((unused & each) !== 0);
    }
  });

  it('比べ方は、最後の桁、スクラムのわけ、値の有る無しの違いを、どれも見つける（2C-04・2F-01）', () => {
    const state = initialState(plantOf(SAMPLES['steady-1']));
    const stopped: State = { ...state, scram: { reason: 'power', tick: 200 } };
    const others: readonly State[] = [{ ...stopped, scram: { reason: 'low-flow', tick: 200 } }, { ...stopped, scram: { reason: 'manual', tick: 200 } }, { ...stopped, scram: null }, { ...stopped, neutron: 1 + Number.EPSILON }];
    const same = (other: State): boolean => bitsOf(numbersIn(other)).equals(bitsOf(numbersIn(stopped)));
    expect([same(structuredClone(stopped)), ...others.map(same)]).toEqual([true, false, false, false, false]);
  });

  it('始めの状態だけでは、どれも使われていない', () => {
    const plant = plantOf(SAMPLES['steady-1']);
    const use = watchUse(plant);
    use.see(initialState(plant));
    expect(use.unused()).toBe(IDLE);
  });

  it('2 次側の弁は、開く温度に近づいただけでも、使われたとみなす', () => {
    const plant = plantOf(SAMPLES['steady-1']);
    const seen = (steamSide: number): number => {
      const use = watchUse(plant);
      use.see({ ...initialState(plant), steamSide });
      return use.unused() & DUMP;
    };
    const { dumpFrom } = plant.secondary;
    const step = (dumpFrom - plant.start.steamSide) / 3; // 1 刻みにこれだけ動けば、2 倍先で、ちょうど開く温度
    expect([seen(plant.start.steamSide + step * 0.99), seen(plant.start.steamSide + step * 1.01)]).toEqual([DUMP, 0]);
  });

  it('逃がし弁が開いた刻みは、終わりの圧力が目標より低くても、スプレーを使ったとみなす', () => {
    const plant = plantOf(SAMPLES['steady-1']);
    const use = watchUse(plant);
    use.see({ ...initialState(plant), reliefOpen: true, pressure: 15e6 });
    expect(use.unused()).toBe(DUMP);
  });

  it('値を 1 分ごとに調べる実験でも、使われたかは、すべての刻みで見る', () => {
    // スクラムの直後の 20 秒ほどだけ、スプレーと 2 次側の弁が動く
    expect(observeSlow('xenon-pit-1', variant(SAMPLES['xenon-pit-1'], 1022), COARSE, 50).unused).toBe(RELIEF);
  });
});

describe('組の分け方', () => {
  it.each([1, 3, 6, 20])('%d 組に分けても、4,096 通りが 1 回ずつ入り、3 つの値だけが違う 8 通りは同じ組にある', (parts) => {
    const groups = every(1, parts).map((part) => together(part, parts));
    expect(groups.flat().sort((a, b) => a - b)).toEqual(every(1, COMBINATIONS));
    for (const group of groups) {
      const inside = new Set(group);
      for (const index of group) for (const each of [RELIEF, SPRAY, DUMP]) if (!inside.has(index ^ each)) throw new Error(`${index} の相手が無い`);
    }
  });

  it('使われなかった値だけが違う組へ、同じ結果を書く。ほかの組は計算し直す', () => {
    const written: [index: number, from: number][] = [];
    // 奇数の組は逃がし弁の流量だけ、偶数の組は 3 つとも使わなかったことにする
    const runs = cover(together(0, 256), (from) => ({ unused: from & 1 ? RELIEF : IDLE, write: (index) => void written.push([index, from]) }));
    expect(written.map(([index]) => index).sort((a, b) => a - b)).toEqual(together(0, 256));
    for (const [index, from] of written) expect((index ^ from) & ~(from & 1 ? RELIEF : IDLE)).toBe(0);
    expect([written.length, runs]).toEqual([16, written.filter(([index, from]) => index === from).length]);
  });
});

describe('省いた結果', () => {
  // 3 つの値だけが違う 8 通り。どちらの実験も、使われるのはスプレーだけなので、計算するのは 2 通り
  const eight = together(100, COMBINATIONS / 8);
  it.each<[string, (indexes: number[]) => Report]>([
    ['負荷を急に減らす（TST-03）', (indexes) => checkOutcomes('load-drop-1', indexes)],
    ['ホウ素を薄める（TST-07）', (indexes) => checkSlowOutcomes('boron-dilute-1', indexes)],
  ])('%s: 1 通りずつ計算した結果と、件数も値の幅もビットまで同じ', (_, check) => {
    const { '（計算した数）': runs, ...counts } = check(eight).counts;
    const alone = eight.reduce((tally, index) => tally.add(check([index])), new Tally());
    const { '（計算した数）': all, ...expected } = alone.counts;
    expect([eight.length, runs, all]).toEqual([8, 2, 8]);
    expect(counts).toEqual(expected);
    expect(check(eight)).toMatchObject({ checked: 8, failures: [], widths: alone.widths });
  });
});
