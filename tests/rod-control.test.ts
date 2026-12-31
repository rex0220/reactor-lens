// 制御棒の自動の調整の、定義と、棒を動かす決まり（DEF-17・PHY-31・PHY-32・TST-24。設計書 9.3・9.4、AD-56〜AD-59）
import { describe, expect, it } from 'vitest';
import { parsePlant as parseAny } from '../src/engine';
import { initialState, inspect, loadRangeOf, type Plant, readRodControl, type State } from '../src/engine/pwr-only';
import { advanceTick } from '../src/engine/tick';
import { bwrJson } from './bwr/helpers';
import { autoJson, autoSlowJson, changed, isDeepFrozen, type Json, planned, plantOf, problems, put, randomNumbers, rodControlItems, slowItems, standard, startupJson } from './helpers';

const plant = plantOf(autoJson());
const start = initialState(plant);
/** 知らせを、「種類 場所 文」で返す */
const told = (json: Json): string[] => {
  const result = parseAny(json);
  return result.ok ? [] : result.diagnostics.map(({ kind, where, message }) => `${kind} ${where} ${message}`);
};

describe('自動の調整の定義（DEF-17、設計書 9.3）', () => {
  it('標準の定義と、キセノンとホウ素も計算する定義が、通る。中まで凍結してある', () => {
    for (const json of [autoJson(), autoSlowJson(), autoJson(put('start.rodAuto', false))]) expect([told(json), isDeepFrozen(plantOf(json))]).toEqual([[], true]);
  });

  it('決まりの値と、始めの出力は、決めた値だけ。1 つでも欠けるか違えば、その場所を知らせる', () => {
    const only: [string, number][] = [...Object.entries(rodControlItems()).map(([name, value]) => [`rodControl.${name}`, value] as [string, number]), ['start.power', 100], ['start.rod', 20], ['secondary.loadRate', 20]];
    for (const [path, value] of only) for (const wrong of [value * 1.0001, 0, -value, String(value), null, undefined]) expect(problems(autoJson(put(path, wrong))), `${path}: ${String(wrong)}`).toEqual([`error ${path}`]);
    // 出力を下げて始めると、目標の温度と、釣り合いの温度が合わない（P107）。いままでの定義では、選べる
    expect([problems(autoJson(put('start.power', 90))), problems(changed(put('start.power', 90)))]).toEqual([['error start.power'], []]);
    for (const wrong of [4, 5.001, 20, '5', null]) expect(problems(autoSlowJson(put('secondary.loadRamp', wrong))), String(wrong)).toEqual(['error secondary.loadRamp']);
    for (const wrong of [1, 'on', null, undefined]) expect(problems(autoJson(put('start.rodAuto', wrong)))).toEqual(['error start.rodAuto']);
    for (const wrong of [null, 1, [], 'on']) expect(told(autoJson(put('rodControl', wrong)))).toEqual(['error rodControl オブジェクトにしてください。']);
    expect(problems(autoJson(put('rodControl.speed', 1), put('start.auto', true)))).toEqual(['error start.auto', 'error rodControl.speed']);
  });

  it('負荷の速さは、`loadRate` か `loadRamp` の、どちらか片方だけ', () => {
    const both = 'error secondary.loadRate "loadRate" と "loadRamp" は、どちらか片方だけを書いてください。';
    expect(told(autoJson(put('secondary.loadRamp', 5)))).toEqual([both]);
    // 両方あって、値も違えば、どちらも知らせる
    expect(told(autoJson(put('secondary.loadRamp', 6), put('secondary.loadRate', 21)))).toEqual([both, 'error secondary.loadRate 標準の値 20 だけを使えます。', 'error secondary.loadRamp 標準の値 5 だけを使えます。']);
    expect(told(autoJson(put('secondary.loadRate', undefined)))).toEqual(['error secondary.loadRate 項目がありません。']);
    expect([plantOf(autoJson()).secondary.loadRate, plantOf(autoSlowJson()).secondary.loadRate * 60]).toEqual([0.2, expect.closeTo(0.05, 15)]);
  });

  it('使う表は、沸騰水型の起動、沸騰水型、起動、自動の調整、ほか、の順に決まる', () => {
    const start = { critical: 42.6, rod: 100, autoScram: true };
    const rodControl = rodControlItems();
    const noBwr = 'unsupported rodControl 沸騰水型では、制御棒の自動の調整を計算できません。';
    const noStartup = 'unsupported rodControl 起動の定義では、制御棒の自動の調整を計算できません。';
    expect(told({ ...bwrJson(), start, rodControl })).toEqual(['unsupported start.critical 沸騰水型では、起動を計算できません。']);
    expect(told({ ...bwrJson(), rodControl })).toEqual([noBwr]);
    expect(told(startupJson(put('rodControl', rodControl)))).toEqual([noStartup]);
    // 条件が重なれば、選んだ表で見つかったものを、全部知らせる
    expect(told(startupJson(put('rodControl', rodControl), put('start.rodAuto', true), put('secondary.loadRamp', 5), (json) => Object.assign(json, slowItems())))).toEqual([
      noStartup,
      'error secondary.loadRamp 知らない項目です。',
      'error start.rodAuto 知らない項目です。',
      'unsupported xenon 起動の定義では、キセノンとホウ素を計算できません。',
      'unsupported boron 起動の定義では、キセノンとホウ素を計算できません。',
    ]);
    // 自動の調整の無い加圧水型では、`loadRamp` と `rodAuto` は、知らない項目
    expect(told(changed(put('secondary.loadRamp', 5)))).toEqual(['error secondary.loadRamp 知らない項目です。']);
    expect(told(changed(put('start.rodAuto', true)))).toEqual(['error start.rodAuto 知らない項目です。']);
    expect(told(changed(({ secondary }) => {
      delete secondary.loadRate;
      secondary.loadRamp = 5;
    }))).toEqual(['error secondary.loadRamp 知らない項目です。', 'error secondary.loadRate 項目がありません。']);
  });

  it('予定の操作の負荷は 15〜100%。制御棒には、数のほかに `null`（自動にする）も書ける', () => {
    expect([15, 100].map((load) => told(autoJson(planned([10, { load }]))))).toEqual([[], []]);
    for (const load of [14.9, 0, 100.1, 110]) expect(told(autoJson(planned([10, { load }])))).toEqual(['error schedule[0].set.load 15 以上 100 以下にしてください。']);
    const { schedule } = plantOf(autoJson(planned([10, { rod: 30 }], [20, { rod: null }], [30, { rod: 0 }], [40, { rod: null, load: 90 }])));
    expect(schedule.map(({ change }) => change)).toEqual([{ rod: 0.3 }, { rod: null }, { rod: 0 }, { rod: null, load: 0.9 }]);
    expect(told(autoJson(planned([10, { rod: 'auto' }])))).toEqual(['error schedule[0].set.rod 数か null にしてください。']);
    expect(told(autoJson(planned([10, { load: null }])))).toEqual(['error schedule[0].set.load 数にしてください。']);
    // 自動の調整の無い定義では、いままでどおり断る
    expect(told(changed(planned([10, { rod: null }])))).toEqual(['error schedule[0].set.rod 数にしてください。']);
  });

  it('SI 単位に直した値。ほかの値は、いままでの原子炉と同じ（PHY-34）', () => {
    const { rodControl, definition: _, schedule: __, ...rest } = plant;
    const { rodControl: none, definition: ___, schedule: ____, ...usual } = plantOf(standard());
    expect(none).toBeNull();
    expect(rest).toEqual(usual);
    const { rodControl: slowControl, definition: _d, schedule: _s, secondary, ...slowRest } = plantOf(autoSlowJson());
    const { rodControl: _n, definition: _e, schedule: _t, secondary: usualSecondary, ...slowUsual } = plantOf(changed((json) => Object.assign(json, slowItems())));
    expect([slowRest, { ...secondary, loadRate: 0.2 }, slowControl]).toEqual([slowUsual, usualSecondary, rodControl]);
    expect(rodControl).toEqual({
      noLoad: expect.closeTo(291.7 + 273.15, 9) as number,
      slope: expect.closeTo(16.3, 9) as number,
      start: 0.83, stop: 0.56, slowTo: 1.67, fastFrom: 2.78,
      // 1 分に 72 歩が、190 秒で端から端まで（228 歩）の速さ
      slowRate: expect.closeTo(8 / 60 / 228, 15) as number,
      gain: expect.closeTo(17, 12) as number, gainOver: expect.closeTo(83, 12) as number, knee: 0.01, floor: 0.5,
      keep: Math.exp(-0.005 / 40),
      load: { min: 0.15, max: 1 },
      isOn: true,
    });
    expect(plant.reactivity.rodRate).toBeCloseTo(72 / 60 / 228, 15);
  });

  it('かけられる負荷は、自動の調整で 15〜100%、起動で 0〜10%、ほかは 0〜110%（STP-17・STP-19）', () => {
    expect([plant, plantOf(startupJson()), plantOf(standard())].map(loadRangeOf)).toEqual([{ min: 0.15, max: 1 }, { min: 0, max: 0.1 }, { min: 0, max: 1.1 }]);
  });
});

/** 設計書 9.4 の表と式から、製品のコードを使わずに求めた値。温度は ℃、出力と負荷は %、速さは 1 秒に動くポイント */
function lawOf({ water, load, power, usual, way }: { water: number; load: number; power: number; usual: number; way: number }) {
  const goal = 291.7 + 0.163 * load;
  const shift = power - load - usual;
  const inside = 0.17 * Math.max(-1, Math.min(1, shift));
  const outside = shift > 1 ? 0.83 * (shift - 1) : shift < -1 ? 0.83 * (shift + 1) : 0;
  const lead = (inside + outside) * (load >= 100 ? 1 : load <= 50 ? 2 : 100 / load);
  const total = water - goal + lead;
  const next = total >= 0.83 ? 1 : total <= -0.83 ? -1 : way === 1 && total >= 0.56 ? 1 : way === -1 && total <= -0.56 ? -1 : 0;
  const steps = Math.abs(total) <= 1.67 ? 8 : Math.abs(total) >= 2.78 ? 72 : 8 + (64 * (Math.abs(total) - 1.67)) / 1.11;
  return { goal, error: water - goal, lead, total, way: next, rate: next === 0 ? 0 : (steps / 60 / 228) * 100 };
}
type Given = Parameters<typeof lawOf>[0];
/** 始めの状態の、決まりに使う値だけを差し替える。スクラムすると、その刻みの途中で棒が止まるので、自動スクラムは切る */
const stateAt = ({ water, load, power, usual, way }: Given): State => ({ ...start, controls: { ...start.controls, autoScram: false }, water: water + 273.15, load: load / 100, neutron: power / 100, rodControl: { usual: usual / 100, way: way as -1 | 0 | 1 } });
/** 読み出しと、1 刻みで動いた長さが、式から求めた値と同じか */
function check(given: Given, of: Plant = plant): ReturnType<typeof lawOf> {
  const [state, law] = [stateAt(given), lawOf(given)];
  const read = readRodControl(of, state)!;
  const next = advanceTick(of, state);
  if (typeof next === 'string') throw new Error(next);
  const seen = [read.goal - 273.15, read.error, read.lead, read.total, read.rate * 100, (next.state.rod - state.rod) * 100 / 0.005];
  const wanted = [law.goal, law.error, law.lead, law.total, law.rate, law.way * law.rate];
  const isSame = seen.every((value, i) => Math.abs(value - wanted[i]!) < 1e-9) && read.way === law.way && next.state.rodControl?.way === law.way;
  if (!isSame) expect([JSON.stringify(given), read.way, next.state.rodControl?.way, ...seen]).toEqual([JSON.stringify(given), law.way, law.way, ...wanted]);
  return law;
}

describe('棒を動かす決まり（PHY-31・PHY-32・TST-24、設計書 9.4）', () => {
  /** 差だけがあるとき。出力と負荷は、食い違わない */
  const apart = (error: number, way = 0, load = 100): Given => ({ water: 291.7 + 0.163 * load + error, load, power: load, usual: 0, way });
  /** 食い違いだけがあるとき。水は、目標と同じ */
  const uneven = (shift: number, way = 0, load = 100, usual = 0): Given => ({ water: 291.7 + 0.163 * load, load, power: load + usual + shift, usual, way });
  const waysOf = (list: readonly Given[]): readonly number[] => list.map((given) => check(given).way);

  it('差だけのとき。±0.83 ℃ で動き出し、動いている向きだけ、±0.56 ℃ まで続ける。熱ければ入れ、冷たければ抜く', () => {
    expect(waysOf([apart(0.8299), apart(0.8301), apart(-0.8299), apart(-0.8301), apart(0)])).toEqual([0, 1, 0, -1, 0]);
    expect(waysOf([apart(0.5601, 1), apart(0.5599, 1), apart(-0.5601, -1), apart(-0.5599, -1)])).toEqual([1, 0, -1, 0]);
    // 止まる境は、逆の向きには使わない。入れている途中で −0.7 ℃ になれば止まり、−0.83 ℃ に届けば抜く
    expect(waysOf([apart(-0.7, 1), apart(-0.8301, 1), apart(0.7, -1), apart(0.8301, -1), apart(0.7), apart(-0.7)])).toEqual([0, -1, 0, 1, 0, 0]);
  });

  it('食い違いだけのとき。1% までは 1% あたり 0.17 ℃、超えた分は 0.83 ℃。負荷が低いほど、2 倍まで強くする', () => {
    // 0.17 + 0.83 × (x − 1) が 0.83 ℃ になるのは、1.795180…%
    const edge = 1 + 0.66 / 0.83;
    expect(waysOf([uneven(edge - 1e-3), uneven(edge + 1e-3), uneven(1e-3 - edge), uneven(-edge - 1e-3)])).toEqual([0, 1, 0, -1]);
    expect([0.999, 1.001, -0.999, -1.001, 5, -5].map((shift) => check(uneven(shift)).lead.toFixed(4))).toEqual(['0.1698', '0.1708', '-0.1698', '-0.1708', '3.4900', '-3.4900']);
    expect([15, 49.9, 50, 50.1, 75, 99.9, 100].map((load) => (check(uneven(3, 0, load)).lead / check(uneven(3)).lead).toFixed(4))).toEqual(['2.0000', '2.0000', '2.0000', '1.9960', '1.3333', '1.0010', '1.0000']);
    // 見るのは、少し前までをならした食い違いからの変わり方。出力が負荷より多くても、減っていれば抜く
    expect(waysOf([uneven(-5, 0, 80, 7), uneven(5, 0, 80, -7), uneven(0, 0, 80, 7)])).toEqual([-1, 1, 0]);
  });

  it('速さ。1.67 ℃ まではいちばん遅く、2.78 ℃ からはいちばん速い。間は、まっすぐ結ぶ', () => {
    const rates = [0.84, 1.6699, 1.6701, 2.225, 2.7799, 2.7801, 9].flatMap((error) => [error, -error]).map((error) => check(apart(error)).rate);
    expect(rates.map((rate) => rate.toFixed(4))).toEqual(['0.0585', '0.0585', '0.0585', '0.0585', '0.0585', '0.0585', '0.2924', '0.2924', '0.5263', '0.5263', '0.5263', '0.5263', '0.5263', '0.5263']);
  });

  it('負荷 15・50・75・100% と、差・食い違い・ならした食い違い・向きの、でたらめな 20,000 組', () => {
    const random = randomNumbers(5);
    const seen: Record<number, number> = {};
    for (let i = 0; i < 20_000; i += 1) {
      const load = [15, 50, 75, 100][i % 4]!;
      const usual = (random() - 0.5) * 20;
      const { way } = check({ load, usual, water: 291.7 + 0.163 * load + (random() - 0.5) * 6, power: Math.max(0.1, load + usual + (random() - 0.5) * 6), way: (i % 3) - 1 });
      seen[way] = (seen[way] ?? 0) + 1;
    }
    expect(Object.keys(seen).sort()).toEqual(['-1', '0', '1']);
    expect(Math.min(...Object.values(seen))).toBeGreaterThan(2000);
  });

  it('目標は、いまの負荷で決まる。操作で決めた負荷では決まらない', () => {
    const state: State = { ...start, load: 0.8, controls: { ...start.controls, load: 0.5 } };
    expect(readRodControl(plant, state)!.goal - 273.15).toBeCloseTo(304.74, 9);
  });

  it('ならした食い違いは、40 秒の時定数で追いかける。手動の間も、スクラムの後も同じ', () => {
    const cases: readonly State[] = [start, { ...start, controls: { ...start.controls, rod: 0.2 } }, { ...start, tick: 400, scram: { reason: 'manual', tick: 100 } }];
    for (const from of cases) {
      let [state, usual] = [{ ...from, rodControl: { usual: 0.08, way: 0 } } as State, 0.08];
      for (let i = 0; i < 2000; i += 1) {
        const mismatch = state.neutron - state.load;
        usual = mismatch + (usual - mismatch) * Math.exp(-0.005 / 40);
        const next = advanceTick(plant, state);
        if (typeof next === 'string') throw new Error(next);
        ({ state } = next);
        expect(Math.abs(state.rodControl!.usual - usual)).toBeLessThan(1e-12);
      }
    }
    // 食い違いが変わらなければ、40 秒で、残りは 1/e になる
    let left = { ...start, neutron: 1.1 } as State;
    const { rodControl } = plant;
    for (let i = 0; i < 8000; i += 1) left = { ...left, rodControl: { usual: 0.1 + (left.rodControl!.usual - 0.1) * rodControl!.keep, way: 0 } };
    expect(1 - left.rodControl!.usual / 0.1).toBeCloseTo(Math.exp(-1), 12);
  });
});

describe('読み出し（UI-30・UI-31、設計書 9.4）', () => {
  it('いままでの原子炉では `null`。始めは、目標の温度にいて、動かない', () => {
    expect([standard(), startupJson(), changed((json) => Object.assign(json, slowItems()))].map((json) => readRodControl(plantOf(json), initialState(plantOf(json))))).toEqual([null, null, null]);
    const read = readRodControl(plant, start)!;
    expect(read).toEqual({ goal: 581.15, mismatch: 0, usual: 0, error: 0, lead: 0, total: 0, isAuto: true, way: 0, rate: 0, stuck: null, lack: 0 });
    expect(Object.isFrozen(read)).toBe(true);
  });

  it('手動の間と、スクラムの後は、動かさない。目標と差は、いつも出す', () => {
    const hot = { ...start, water: start.water + 2 };
    const manual: State = { ...hot, controls: { ...hot.controls, rod: 0.2 } };
    const scrammed: State = { ...hot, tick: 400, scram: { reason: 'manual', tick: 100 } };
    expect([hot, manual, scrammed].map((state) => readRodControl(plant, state)!).map(({ isAuto, way, rate, error, total }) => [isAuto, way, rate > 0, error.toFixed(3), total.toFixed(3)])).toEqual([
      [true, 1, true, '2.000', '2.000'],
      [false, 0, false, '2.000', '2.000'],
      [false, 0, false, '2.000', '2.000'],
    ]);
  });

  it('端にいて、その先へ動かそうとしていれば、`stuck` にし、向きと速さは 0 にする', () => {
    const at = (rod: number, error: number, goal: number | null = null): unknown => {
      const { way, rate, stuck } = readRodControl(plant, { ...start, rod, water: start.water + error, controls: { ...start.controls, rod: goal } })!;
      return [way, rate > 0, stuck];
    };
    expect([at(0, -2), at(0, 2), at(0, 0), at(1e-9, -2), at(1, 2), at(1, -2), at(1 - 1e-9, 2), at(0, -2, 0)]).toEqual([[0, false, 'out'], [1, true, null], [0, false, null], [-1, true, null], [0, false, 'in'], [-1, true, null], [1, true, null], [0, false, null]]);
  });

  it('蒸気の圧力が低くて、タービンの熱が負荷に足りない大きさ', () => {
    const cold: State = { ...start, steamSide: 250 + 273.15 };
    // 弁を全開にすると定格の 110%。2 次側が 25 ℃ 低い分だけ減る
    const wanted = 1 - 1.1 * Math.exp(0.0149 * (250 - 275));
    expect(readRodControl(plant, cold)!.lack).toBeCloseTo(wanted, 12);
    expect(readRodControl(plant, cold)!.lack).toBeCloseTo(1 - inspect(plant, cold).turbine / 3e9, 12);
    // 足りていれば、丸めの差も出ない
    for (let load = 0.15; load <= 1; load += 0.001) expect(readRodControl(plant, { ...start, load })!.lack).toBe(0);
    expect([0.75, 0.76].map((load) => readRodControl(plant, { ...cold, load })!.lack > 0)).toEqual([false, true]);
  });
});
