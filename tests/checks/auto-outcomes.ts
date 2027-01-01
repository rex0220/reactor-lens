// 自動の調整の 2 つの実験の結末が、12 個の仮の値を 20% ずつ増減した 4,096 通りで変わらないか（TST-22）。合否の表と、刻みの比べの上限は設計書 9.7
import type { Plant, State } from '../../src/engine/pwr-only';
import { compilePlant } from '../../src/engine/definition/compile';
import { thermalPower } from '../../src/engine/kinetics';
import { heatFlows } from '../../src/engine/thermal';
import { SAMPLES } from '../../src/samples';
import { type AutoSampleId, COMBINATIONS, flat, type Json, plantOf, TWELVE, variant } from '../helpers';
import { runTicks } from '../run';
import { kindsOf } from './auto-random';
import { every, type Report, Tally } from './report';
import { COARSE } from './slow-outcomes';
import { cover, watchUse } from './unused';

const [FINE, TEN_MINUTES, HOUR] = [200, 600, 3600];
/** 朝に、負荷を戻し始める時刻（s） */
const BACK = 8 * HOUR;
/** 2 つの係数の桁。どちらも 0 にする場合は、増減しないので見ない */
const COEFFICIENTS = ['core.doppler', 'core.moderator'].reduce((sum, path) => sum + (1 << TWELVE.findIndex(([each]) => each === path)), 0);
/** 負荷に合わせた、水の目標の温度（K）。PHY-31 の表から、製品のコードを使わずに求める */
export const goalFor = (load: number): number => 273.15 + 291.7 + (308 - 291.7) * load;

/** 合否に使う値。単位は、名前の終わりのとおり。起きなかったことの値は、入れない */
type Values = Record<string, number>;
interface Case {
  readonly id: AutoSampleId;
  /** 始めから数えた、終わりの時刻（s） */
  readonly seconds: number;
  /** 夜の 2 つは、0.1 秒の刻みで計算してよい（P112） */
  readonly ticksPerSecond: number;
  /** 実験の定義に加える変更 */
  readonly change: (json: Json) => void;
  /** 起きるできごとのすべて。どれか 1 つの並びと同じ */
  readonly kinds: readonly string[];
  /** すべての通りで満たす幅。両端を含む。`'open'` なら、両端を含まない（9.7 で「より小さい」と書いた、温度の差） */
  readonly rules: Readonly<Record<string, readonly [low: number, high: number, ends?: 'open']>>;
}
const NIGHT = { id: 'auto-night-1', seconds: 12 * HOUR, ticksPerSecond: COARSE } as const;

export const AUTO_CASES = {
  自動で温度を合わせる: {
    id: 'auto-step-1',
    seconds: TEN_MINUTES,
    ticksPerSecond: FINE,
    change: () => {},
    kinds: ['scheduled'],
    rules: { '終わりの熱出力 %': [89.9, 90.1], '終わりの差 K': [-0.83, 0.83, 'open'], '終わりの棒 %': [22, 26], '向きを変えた 回': [0, 0] },
  },
  '自動で温度を合わせる、係数がどちらも 0': {
    id: 'auto-step-1',
    seconds: HOUR,
    ticksPerSecond: FINE,
    change: flat,
    kinds: ['scheduled'],
    rules: { '10 分後からの、差の大きさ K': [-1.5, 1.5, 'open'], '10 分後からの、核分裂の出力の底 %': [80, 100], '10 分後からの、核分裂の出力の山 %': [80, 100], '向きを変えた 回': [20, Infinity] },
  },
  '夜に下げて、朝に戻す': {
    ...NIGHT,
    change: () => {},
    // 値の組によっては、夜の間に抜ききる。朝までにまた入れば、朝にもう一度抜ききる（P109）
    kinds: ['scheduled・scheduled・rod-limit out', 'scheduled・rod-limit out・scheduled', 'scheduled・rod-limit out・scheduled・rod-limit out'],
    rules: { '戻して 10 分後の棒 %': [0, 0], '戻してからの、差の底 K': [-22, -10], '戻してからの、熱が足りない 分': [30, 65], '戻してからの、足りない最大 ポイント': [4, 15], '熱が足りない 分': [30, 65], '足りない最大 ポイント': [4, 15], '終わりの棒 %': [20, 100], '終わりの差 K': [-1.5, 1.5, 'open'] },
  },
  '夜に下げて、朝に戻す、3 時間後に 740 ppm': {
    ...NIGHT,
    // 見る人の操作（Q35）。予定の操作として書いても、結果は同じ
    change: (json) => void json.schedule.splice(1, 0, { at: 3 * HOUR, set: { boron: 740 } }),
    kinds: ['scheduled・scheduled・boron-arrived・scheduled'],
    rules: { '棒の底 %': [5, 100], '10 分後からの、差の大きさ K': [0, 2], '熱が足りない 分': [0, 0] },
  },
} as const satisfies Record<string, Case>;
export type AutoCaseName = keyof typeof AUTO_CASES;
export const AUTO_CASE_NAMES = Object.keys(AUTO_CASES) as AutoCaseName[];

/** 場合の定義。`index` が `null` なら、標準の値 */
export function autoCaseJson(name: AutoCaseName, index: number | null): Json {
  const { id, change }: Case = AUTO_CASES[name];
  const json: Json = index === null ? structuredClone(SAMPLES[id]) : variant(SAMPLES[id], index);
  change(json);
  return json;
}
/** `indexes` のうち、同じ定義になる組を 1 つにしたもの */
export const distinctAuto = (name: AutoCaseName, indexes: readonly number[]): number[] => (name === '自動で温度を合わせる、係数がどちらも 0' ? indexes.filter((index) => (index & COEFFICIENTS) === 0) : [...indexes]);

/** タービンが使える熱が、負荷に足りない大きさ（定格を 1 とする）。割る前に引くので、足りていれば、丸めても、ちょうど 0 になる（付録 B.26 の 5C-01） */
export const shortageOf = (plant: Plant, now: State): number => (plant.rated.power * now.load - heatFlows(plant, now, now.load).turbine) / plant.rated.power;
/** 足りないか。どんなに小さくても数える */
export const isShort = (plant: Plant, now: State): boolean => shortageOf(plant, now) > 0;

export interface Seen {
  readonly kinds: string;
  readonly state: State;
  readonly values: Values;
  /** 一度も使われなかった仮の値の桁（unused.ts） */
  readonly unused: number;
}
/** 場合を終わりまで動かし、合否に使う値を求める */
export function observeAuto(name: AutoCaseName, json: Json, ticksPerSecond: number = AUTO_CASES[name].ticksPerSecond): Seen {
  const { seconds, id }: Case = AUTO_CASES[name];
  const plant = compilePlant(plantOf(json).definition, ticksPerSecond);
  const use = watchUse(plant);
  const isNight = id === 'auto-night-1';
  let [turns, last] = [0, 0];
  let [gap, low, high, bottom] = [0, Infinity, 0, 1];
  let [drop, morning] = [0, Number.NaN];
  /** 熱が足りない刻みの数と、足りない大きさの最大。始めからと、朝に戻し始めてから（付録 B.27 の 5F-01） */
  const [whole, after] = [{ ticks: 0, most: 0 }, { ticks: 0, most: 0 }];
  const { state, events } = runTicks(plant, seconds, (now) => {
    use.see(now);
    const { way } = now.rodControl!;
    if (way !== 0 && way !== last) {
      if (last !== 0) turns += 1;
      last = way;
    }
    if (now.rod < bottom) bottom = now.rod;
    const time = now.tick / ticksPerSecond;
    // 熱が足りないかは、朝だけでなく、いつも見る（付録 B.25 の 5RA-03）
    if (isNight && isShort(plant, now)) {
      for (const lack of time > BACK ? [whole, after] : [whole]) {
        lack.ticks += 1;
        lack.most = Math.max(lack.most, shortageOf(plant, now));
      }
    }
    if (time <= TEN_MINUTES) return;
    const error = now.water - goalFor(now.load);
    gap = Math.max(gap, Math.abs(error));
    low = Math.min(low, now.neutron);
    high = Math.max(high, now.neutron);
    if (time > BACK) drop = Math.min(drop, error);
    if (time === BACK + TEN_MINUTES) morning = now.rod;
  });
  const values: Values = { '終わりの熱出力 %': thermalPower(plant.kinetics, state.neutron, state.decay) * 100, '終わりの差 K': state.water - goalFor(state.load), '終わりの棒 %': state.rod * 100, '棒の底 %': bottom * 100, '向きを変えた 回': turns };
  if (seconds > TEN_MINUTES) Object.assign(values, { '10 分後からの、差の大きさ K': gap, '10 分後からの、核分裂の出力の底 %': low * 100, '10 分後からの、核分裂の出力の山 %': high * 100 });
  if (isNight) {
    Object.assign(values, { '戻して 10 分後の棒 %': morning * 100, '戻してからの、差の底 K': drop });
    for (const [when, { ticks, most }] of [['', whole], ['戻してからの、', after]] as const) Object.assign(values, { [`${when}熱が足りない 分`]: ticks / ticksPerSecond / 60, [`${when}足りない最大 ポイント`]: most * 100 });
    const limit = events.find(({ kind, tick }) => kind === 'rod-limit' && tick > BACK * ticksPerSecond);
    if (limit) values['抜ききる、戻し始めてから 秒'] = limit.tick / ticksPerSecond - BACK;
  }
  return { kinds: events.map(kindsOf).join('・'), state, values, unused: use.unused() };
}

/** 合否の表のとおりか。違う所を並べる */
export function misses(name: AutoCaseName, { kinds, state, values }: Pick<Seen, 'kinds' | 'values'> & { readonly state: Pick<State, 'tick'> }, ticksPerSecond: number): string[] {
  const { seconds, kinds: allowed, rules }: Case = AUTO_CASES[name];
  return [
    // 範囲の端に届いても、スクラムしても、できごとが増えるので、ここで見つかる
    ...(allowed.includes(kinds) ? [] : [`できごと ${kinds}`]),
    ...(state.tick === seconds * ticksPerSecond ? [] : ['最後まで進まない']),
    ...Object.entries(rules).flatMap(([key, [low, high, ends]]) => {
      const value = values[key] ?? Number.NaN;
      return (ends === 'open' ? value > low && value < high : value >= low && value <= high) ? [] : [`${key} ${value}`];
    }),
  ];
}

/** 番号で選んだ組み合わせを、終わりまで計算する（TST-22）。`jsonOf` は、番号から定義を作る */
export function checkAutoOutcomes(name: AutoCaseName, indexes: Iterable<number>, jsonOf: (index: number) => Json = (index) => autoCaseJson(name, index)): Report {
  const tally = new Tally();
  const runs = cover(indexes, (representative) => {
    const seen = observeAuto(name, jsonOf(representative));
    const wrong = misses(name, seen, AUTO_CASES[name].ticksPerSecond);
    const write = (index: number): void => {
      tally.checked += 1;
      tally.count(seen.kinds);
      tally.failures.push(...wrong.map((what) => `${index}: ${what}`));
      for (const [key, value] of Object.entries(seen.values)) tally.width(key, value);
    };
    return { unused: seen.unused, write };
  });
  tally.count('（計算した数）', runs);
  return tally;
}

type NightName = Extract<AutoCaseName, `夜${string}`>;
/** 0.1 秒の刻みと製品の刻みで、違ってよい大きさ。合否の境までの余裕より小さい（P112・P116） */
const NEARNESS: Readonly<Record<string, number>> = { '抜ききる、戻し始めてから 秒': 5, '戻してからの、差の底 K': 0.1, '10 分後からの、差の大きさ K': 0.1, '戻してからの、熱が足りない 分': 0.1, '戻してからの、足りない最大 ポイント': 0.1, '熱が足りない 分': 0.1, '足りない最大 ポイント': 0.1, '棒の底 %': 0.5, '終わりの棒 %': 0.5, '終わりの差 K': 0.5 };
/** 上の値が、4,096 通りの中で、いちばん大きい組と、いちばん小さい組。どちらかが、合否の境にいちばん近い（付録 C.36 の表） */
const NEAREST: Readonly<Record<NightName, readonly number[]>> = {
  '夜に下げて、朝に戻す': [36, 111, 126, 127, 1030, 1088, 1138, 1164, 1174, 1192, 1273],
  '夜に下げて、朝に戻す、3 時間後に 740 ppm': [18, 21, 46, 208, 244, 1094, 1131, 1200],
};
/** 比べる組。標準の値（`null`）、511 個おきの 9 通り、合否の境に近い組 */
export const AUTO_COMPARED: readonly (readonly [name: NightName, index: number | null])[] = (Object.keys(NEAREST) as NightName[]).flatMap((name) => [null, ...every(511, COMBINATIONS), ...NEAREST[name]].map((index) => [name, index] as const));

/** 夜の 2 つを、0.1 秒の刻みと製品の刻みで計算し、できごとの種類と順、合否、値の差を比べる（TST-22） */
export function compareAutoTicks(pairs: Iterable<(typeof AUTO_COMPARED)[number]>): Report {
  const tally = new Tally();
  for (const [name, index] of pairs) {
    const json = autoCaseJson(name, index);
    const [coarse, fine] = [observeAuto(name, json), observeAuto(name, json, FINE)];
    const fail = (what: string): void => void tally.failures.push(`${name} ${index ?? '標準'}: ${what}`);
    tally.checked += 1;
    tally.count(`${name}: ${fine.kinds}`);
    if (coarse.kinds !== fine.kinds) fail(`できごと ${coarse.kinds} / ${fine.kinds}`);
    for (const what of [...misses(name, coarse, COARSE), ...misses(name, fine, FINE)]) fail(what);
    for (const [key, most] of Object.entries(NEARNESS)) {
      const [value, right] = [coarse.values[key], fine.values[key]];
      if (value === undefined && right === undefined) continue; // 夜の間に抜けたままの組には、朝に抜ききる時刻が無い
      const gap = Math.abs((value ?? Number.NaN) - (right ?? Number.NaN));
      tally.width(`${key} の違い`, gap);
      if (!(gap <= most)) fail(`${key} ${value} / ${right}`);
    }
  }
  return tally;
}
