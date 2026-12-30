// 起動の 2 つの実験の結末が、12 個の仮の値を 20% ずつ増減した 4,096 通りで変わらないか（TST-17）。合否の表は設計書 8.7
import { type Plant, readStartup, type State } from '../../src/engine/pwr-only';
import { HOT_POWER } from '../../src/engine/constants';
import { thermalPower, totalReactivity } from '../../src/engine/kinetics';
import { currentReactivity } from '../../src/engine/state';
import { STARTUP_SAMPLES, type StartupSampleId } from '../../src/samples';
import { type Json, plantOf, put, TWELVE, variant } from '../helpers';
import { runTicks } from '../run';
import { type Report, Tally } from './report';
import { cover, watchUse } from './unused';

const CRITICAL_ROD = 42.6;
/** 2 つの係数の桁。どちらも 0 にする場合は、増減しないので見ない */
const COEFFICIENTS = ['core.doppler', 'core.moderator'].reduce((sum, path) => sum + (1 << TWELVE.findIndex(([each]) => each === path)), 0);

/** 合否に使う値。単位は、名前の終わりのとおり */
type Values = Record<string, number>;
interface Case {
  readonly id: StartupSampleId;
  /** 始めから数えた、終わりの時刻（s） */
  readonly seconds: number;
  /** 実験の定義に加える変更 */
  readonly change: (json: Json) => void;
  /** スクラムしたら、そこで終わる */
  readonly untilScram?: true;
  /** 起きるできごとのすべて */
  readonly kinds: string;
  /** 決めた時刻（s）に、値を求める */
  readonly marks: Readonly<Record<number, (plant: Plant, state: State, seen: Values) => Values>>;
  /** すべての通りで満たす幅。両端を含む */
  readonly rules: Readonly<Record<string, readonly [low: number, high: number]>>;
}
const kindOf = (event: { kind: string; reason?: string }): string => (event.reason === undefined ? event.kind : `${event.kind} ${event.reason}`);
const pcm = (plant: Plant, state: State): number => totalReactivity(currentReactivity(plant, state)) * 1e5;

/** 2 つの点の、棒の位置（%）と、源と釣り合う量の倍率の逆数を直線で結び、逆数が 0 になる位置（設計書 8.9）。製品の解説とは別に書く */
export function forecastFrom([rod1, times1]: readonly [number, number], [rod2, times2]: readonly [number, number]): number {
  const slope = (1 / times1 - 1 / times2) / (rod1 - rod2);
  return rod2 - 1 / times2 / slope;
}
/** 「臨界に近づける」の `n` 回目に落ち着いた点。1 回目の見込みは、始めの点（棒 100%、1 倍）と結ぶ */
const settledAt = (n: number) => (plant: Plant, state: State, seen: Values): Values => {
  const { times, goal, isSettled } = readStartup(plant, state)!;
  const rod = state.rod * 100;
  const last = n === 1 ? ([100, 1] as const) : ([seen[`棒 ${n - 1}`]!, seen[`釣り合う倍率 ${n - 1}`]!] as const);
  return { [`棒 ${n}`]: rod, [`釣り合う倍率 ${n}`]: goal ?? Number.NaN, [`倍率 ${n}`]: times, [`落ち着いた ${n}`]: isSettled ? 1 : 0, [`見込み ${n} の、臨界との差 ポイント`]: Math.abs(forecastFrom(last, [rod, goal ?? Number.NaN]) - CRITICAL_ROD) };
};

export const STARTUP_CASES = {
  臨界に近づける: {
    id: 'startup-approach-1',
    seconds: 910,
    change: () => {},
    kinds: 'scheduled・rod-arrived・scheduled・rod-arrived・scheduled・rod-arrived',
    marks: { 310: settledAt(1), 610: settledAt(2), 910: settledAt(3) },
    rules: {
      '倍率 1': [1.85, 1.95],
      '倍率 2': [2.8, 2.95],
      '倍率 3': [4.35, 4.55],
      '落ち着いた 1': [1, 1],
      '落ち着いた 2': [1, 1],
      '落ち着いた 3': [1, 1],
      '見込み 1 の、臨界との差 ポイント': [10, Infinity],
      '見込み 2 の、臨界との差 ポイント': [0, 1],
      '見込み 3 の、臨界との差 ポイント': [0, 1],
    },
  },
  // 1 時間後に負荷を 5% にして、続けて見る。1 時間後の値は、負荷をかける前のもの
  臨界を越える: {
    id: 'startup-critical-1',
    seconds: 5400,
    change: (json) => void json.schedule.push({ at: 3600, set: { load: 5 } }),
    kinds: 'scheduled・critical・rod-arrived・scheduled',
    marks: {
      1200: (plant, state, { '棒が着いたときの反応度 pcm': arrived }) => {
        const tenfold = readStartup(plant, state)!.tenfold;
        return {
          '20 分後の、10 倍になるまで 秒': typeof tenfold === 'number' ? tenfold : Number.NaN,
          '20 分後の核分裂の出力 %': state.neutron * 100,
          '20 分後の反応度の、棒が着いたときに対する割合 %': (pcm(plant, state) / arrived!) * 100,
        };
      },
      3600: (plant, state) => ({
        '1 時間後の核分裂の出力 %': state.neutron * 100,
        '1 時間後の反応度の大きさ pcm': Math.abs(pcm(plant, state)),
        '1 時間後の燃料の温まり K': state.fuel - plant.start.fuel,
        '1 時間後の水の温まり K': state.water - plant.start.water,
      }),
      5400: (plant, { neutron, decay }) => ({ '負荷 5% の 30 分後の熱出力 %': thermalPower(plant.kinetics, neutron, decay) * 100 }),
    },
    rules: {
      '20 分後の、10 倍になるまで 秒': [300, 420],
      '20 分後の核分裂の出力 %': [0, HOT_POWER * 100 * (1 - Number.EPSILON)],
      '20 分後の反応度の、棒が着いたときに対する割合 %': [95, 100],
      '1 時間後の核分裂の出力 %': [1, 5],
      '1 時間後の反応度の大きさ pcm': [0, 0.5],
      '1 時間後の燃料の温まり K': [Number.MIN_VALUE, Infinity],
      '1 時間後の水の温まり K': [Number.MIN_VALUE, Infinity],
      '負荷 5% の 30 分後の熱出力 %': [4.9, 5.1],
    },
  },
  '臨界を越える、係数がどちらも 0': {
    id: 'startup-critical-1',
    seconds: 3000,
    change: (json) => [put('core.doppler', 0), put('core.moderator', 0)].forEach((set) => set(json)),
    untilScram: true,
    kinds: 'scheduled・critical・rod-arrived・scram startup-power',
    marks: {},
    rules: { 'スクラムした時刻 分': [30, 50] },
  },
} as const satisfies Record<string, Case>;
export type StartupCaseName = keyof typeof STARTUP_CASES;
export const STARTUP_CASE_NAMES = Object.keys(STARTUP_CASES) as StartupCaseName[];

/** 場合の定義。`index` が `null` なら、標準の値 */
export function startupCaseJson(name: StartupCaseName, index: number | null): Json {
  const { id, change }: Case = STARTUP_CASES[name];
  const json: Json = index === null ? structuredClone(STARTUP_SAMPLES[id]) : variant(STARTUP_SAMPLES[id], index);
  change(json);
  return json;
}
/** `indexes` のうち、同じ定義になる組を 1 つにしたもの */
export const distinct = (name: StartupCaseName, indexes: readonly number[]): number[] => (name === '臨界を越える、係数がどちらも 0' ? indexes.filter((index) => (index & COEFFICIENTS) === 0) : [...indexes]);

interface Seen {
  readonly kinds: string;
  readonly state: State;
  readonly values: Values;
  /** 一度も使われなかった仮の値の桁（unused.ts） */
  readonly unused: number;
}
/** 場合を終わりまで動かし、合否に使う値を求める */
export function observeStartup(name: StartupCaseName, json: Json): Seen {
  const { seconds, untilScram, marks }: Case = STARTUP_CASES[name];
  const plant = plantOf(json);
  const { ticksPerSecond } = plant;
  const use = watchUse(plant);
  const values: Values = {};
  let isMoving = false;
  const { state, events } = runTicks(plant, seconds, (now) => {
    use.see(now);
    if (now.tick % ticksPerSecond === 0) Object.assign(values, marks[now.tick / ticksPerSecond]?.(plant, now, values));
    const wasMoving = isMoving;
    isMoving = now.rod !== now.controls.rod;
    if (wasMoving && !isMoving) values['棒が着いたときの反応度 pcm'] = pcm(plant, now);
    return !(untilScram && now.scram);
  });
  if (state.scram) values['スクラムした時刻 分'] = state.scram.tick / ticksPerSecond / 60;
  return { kinds: events.map(kindOf).join('・'), state, values, unused: use.unused() };
}

/** 番号で選んだ組み合わせを、終わりまで計算する（TST-17）。`jsonOf` は、番号から定義を作る */
export function checkStartupOutcomes(name: StartupCaseName, indexes: Iterable<number>, jsonOf: (index: number) => Json = (index) => startupCaseJson(name, index)): Report {
  const { seconds, untilScram, kinds: expected, rules }: Case = STARTUP_CASES[name];
  const tally = new Tally();
  const runs = cover(indexes, (representative) => {
    const { kinds, state, values, unused } = observeStartup(name, jsonOf(representative));
    const write = (index: number): void => {
      tally.checked += 1;
      tally.count(kinds);
      // 範囲の端に届けば、できごとが増えるので、ここで見つかる
      if (kinds !== expected) tally.failures.push(`${index}: できごと ${kinds}`);
      if (!untilScram && state.tick !== seconds * 200) tally.failures.push(`${index}: 最後まで進まない`);
      for (const [key, value] of Object.entries(values)) tally.width(key, value);
      for (const [key, [low, high]] of Object.entries(rules)) {
        const value = values[key] ?? Number.NaN;
        if (!(value >= low && value <= high)) tally.failures.push(`${index}: ${key} ${value}`);
      }
    };
    return { unused, write };
  });
  tally.count('（計算した数）', runs);
  return tally;
}
