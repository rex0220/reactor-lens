// 沸騰水型の 4 つの実験の結末が、12 個の仮の値と係数を 20% ずつ増減した 4,096 通りで変わらないか（TST-12）。合否の表は設計書 7.7
import { initialState, inspect } from '../../src/engine';
import type { State } from '../../src/engine/bwr/state';
import type { BwrPlant } from '../../src/engine/definition/bwr-compile';
import { type BwrSampleId, SAMPLES } from '../../src/samples';
import { bwrOf, cornerOf, kindsOf, type Put, runTicks, TWELVE } from '../bwr/helpers';
import { isAway } from '../bwr/judge';
import { type Json, put } from '../helpers';
import { type Report, Tally } from './report';

/** 予定の操作の時刻（s） */
const AT = 10;
/** ボイド係数の桁。「正のボイド係数」の +100 は増減しない（P50）ので、この桁は見ない */
const VOID = 1 << TWELVE.findIndex(([path]) => path === 'core.void');

interface Case {
  readonly id: BwrSampleId;
  /** 操作から数えた、終わりの時刻（s） */
  readonly seconds: number;
  /** ボイド係数の、標準と、低いほうと高いほう。書かなければ、実験の値と、標準の ±20% */
  readonly voids?: readonly [standard: number, low: number, high: number];
  /** スクラムしたら、そこで終わる */
  readonly untilScram?: true;
  /** 起きてよいできごとの並び */
  readonly kinds: readonly string[];
  /** すべての通りで満たす幅。両端を含む */
  readonly rules: Readonly<Record<string, readonly [low: number, high: number]>>;
}
/** ちょうど 0 を含まない側の端 */
const [ABOVE, BELOW] = [Number.MIN_VALUE, -Number.MIN_VALUE];

export const BWR_CASES = {
  '沸騰水型の定格運転': { id: 'bwr-steady-1', seconds: 300, kinds: [''], rules: { ずれの最大: [0, 1e-9] } },
  '再循環の流量を下げる': {
    id: 'bwr-flow-1',
    seconds: 300,
    kinds: ['scheduled・flow-arrived'],
    rules: { '出力の底 %': [50, 75], '底からの戻り ポイント': [1, Infinity], '終わりの出力 %': [0, 75], '泡の動き ポイント': [ABOVE, Infinity], '燃料の動き K': [-Infinity, BELOW] },
  },
  '圧力の調整を止める': {
    id: 'bwr-valve-1',
    seconds: 300,
    untilScram: true,
    kinds: ['high-pressure', 'power'].flatMap((reason) => [`scheduled・scram ${reason}`, `scheduled・valve-arrived・scram ${reason}`]),
    rules: { '出力の最大 %': [104, Infinity], '泡の動き ポイント': [-Infinity, BELOW], '圧力の動き MPa': [ABOVE, Infinity] },
  },
  '正のボイド係数': { id: 'bwr-void-1', seconds: 300, voids: [100, 100, 100], untilScram: true, kinds: ['scheduled・rod-arrived・scram power'], rules: { '操作からスクラムまで 秒': [0, 30 - 1e-9] } },
  '係数 −100': { id: 'bwr-void-1', seconds: 300, voids: [-100, -80, -120], kinds: ['scheduled・rod-arrived'], rules: { '出力の最大 %': [0, 106], '終わりの出力 %': [100, 102] } },
  '係数 +10': {
    id: 'bwr-void-1',
    seconds: 360,
    voids: [10, 8, 12],
    kinds: ['scheduled・rod-arrived'],
    rules: { '出力の最大 %': [0, 110], '弁の開きの最大 %': [0, 110 - 1e-9], '操作から落ち着くまで 秒': [0, 360] },
  },
} as const satisfies Record<string, Case>;
export type BwrCaseName = keyof typeof BWR_CASES;
export const BWR_CASE_NAMES = Object.keys(BWR_CASES) as BwrCaseName[];

/** `parts` 組に分けた、`part` 番目の番号。増減しない値の桁は 0 だけにする */
export const bwrIndexes = (name: BwrCaseName, part = 0, parts = 1): number[] =>
  Array.from({ length: 1 << TWELVE.length }, (_, index) => index)
    .filter((index) => name !== '正のボイド係数' || (index & VOID) === 0)
    .filter((_, i) => i % parts === part);

/** 場合の定義。`index` が `null` なら、標準の値 */
export function bwrCaseJson(name: BwrCaseName, index: number | null): Json {
  const { id, voids }: Case = BWR_CASES[name];
  const changes: readonly Put[] = index === null ? [] : cornerOf(index);
  const json: Json = structuredClone(SAMPLES[id]);
  for (const [path, value] of changes) put(path, value)(json);
  if (voids) put('core.void', index === null ? voids[0] : voids[index & VOID ? 2 : 1])(json);
  return json;
}

/** 反応度の合計が 0.1 pcm 未満、燃料・蒸気・水の熱の出入りの差が 0.5 MW 未満で、棒・流量・手で決めた弁が着いている（設計書 7.9） */
function isQuiet(plant: BwrPlant, state: State): boolean {
  const { rod, flow, valve, controls } = state;
  const { reactivity, power, fuelToWater, turbine, bypass, relief, steamToWater } = inspect(plant, state);
  const stores = [power - fuelToWater, fuelToWater - turbine - bypass - relief - steamToWater, steamToWater];
  return rod === controls.rod && flow === controls.flow && (controls.valve === null || valve === controls.valve) && Math.abs(reactivity.total) < 0.1e-5 && stores.every((store) => Math.abs(store) < 0.5e6);
}
const CALM_SECONDS = 10;

interface Seen {
  readonly kinds: string;
  readonly state: State;
  readonly values: Readonly<Record<string, number>>;
}
/** 場合を終わりまで動かし、合否に使う値を求める。起きなかったことの時刻は `NaN` */
export function observeBwr(name: BwrCaseName, json: Json): Seen {
  const { seconds, untilScram, rules }: Case = BWR_CASES[name];
  const plant = bwrOf(json);
  const start = initialState(plant);
  const { ticksPerSecond } = plant;
  const isCalmAsked = Object.hasOwn(rules, '操作から落ち着くまで 秒');
  let [highest, lowest, widest, moved] = [0, Infinity, 0, 0];
  let [quietSince, calmAt]: (number | null)[] = [null, null];
  let offset = Infinity;
  const { state, events } = runTicks(plant, AT + seconds, (now) => {
    if (name === '沸騰水型の定格運転') for (const key of ['neutron', 'fuel', 'void', 'flow', 'pressure', 'boilingPressure', 'valve', 'rod'] as const) moved = Math.max(moved, Math.abs(now[key] / start[key] - 1));
    if (now.scram) return !untilScram;
    highest = Math.max(highest, now.neutron);
    lowest = Math.min(lowest, now.neutron);
    widest = Math.max(widest, now.valve);
    // 0.1 秒ごとに見る。操作の前は数えない
    if (!isCalmAsked || calmAt !== null || now.tick <= AT * ticksPerSecond || now.tick % (ticksPerSecond / 10) !== 0) return true;
    // 係数が正なので、釣り合いから離れていく間は、数え直す（P69）
    const past = offset;
    offset = Math.abs(inspect(plant, now).reactivity.total) * 1e5;
    quietSince = isQuiet(plant, now) && !(plant.reactivity.void > 0 && isAway(past, offset, 0.1)) ? (quietSince ?? now.tick) : null;
    if (quietSince !== null && now.tick - quietSince >= CALM_SECONDS * ticksPerSecond) calmAt = now.tick;
    return true;
  });
  const secondsAfter = (tick: number | null | undefined): number => (tick ?? Number.NaN) / ticksPerSecond - AT;
  return {
    kinds: kindsOf(events).join('・'),
    state,
    values: {
      ずれの最大: moved,
      '出力の最大 %': highest * 100,
      '出力の底 %': lowest * 100,
      '終わりの出力 %': state.neutron * 100,
      '底からの戻り ポイント': (state.neutron - lowest) * 100,
      '弁の開きの最大 %': widest * 100,
      '泡の動き ポイント': (state.void - start.void) * 100,
      '燃料の動き K': state.fuel - start.fuel,
      '圧力の動き MPa': (state.pressure - start.pressure) / 1e6,
      '操作からスクラムまで 秒': secondsAfter(events.find(({ kind }) => kind === 'scram')?.tick),
      '操作から落ち着くまで 秒': secondsAfter(calmAt),
    },
  };
}

/** 番号で選んだ組み合わせを、終わりまで計算する（TST-12） */
export function checkBwrOutcomes(name: BwrCaseName, indexes: Iterable<number>): Report {
  const { seconds, untilScram, kinds: allowed, rules }: Case = BWR_CASES[name];
  const tally = new Tally();
  for (const index of indexes) {
    const { kinds, state, values } = observeBwr(name, bwrCaseJson(name, index));
    tally.checked += 1;
    tally.count(kinds || 'できごと無し');
    // 範囲の端に届けば、できごとが増えるので、下の比べで見つかる
    if (!allowed.includes(kinds)) tally.failures.push(`${index}: できごと ${kinds}`);
    if (!untilScram && state.tick !== (AT + seconds) * 200) tally.failures.push(`${index}: 最後まで進まない`);
    for (const [key, [low, high]] of Object.entries(rules)) {
      const value = values[key] as number;
      tally.width(key, value);
      if (!(value >= low && value <= high)) tally.failures.push(`${index}: ${key} ${value}`);
    }
    if (untilScram) tally.width(`${kinds.split('・').at(-1)} の秒`, values['操作からスクラムまで 秒'] as number);
  }
  return tally;
}
