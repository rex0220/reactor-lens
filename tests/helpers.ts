import { parsePlant as parseAny } from '../src/engine';
import { parsePlant, type Plant } from '../src/engine/pwr-only';
import type { SampleId } from '../src/samples';

// oxlint-disable-next-line typescript/no-explicit-any -- テストで、JSON をわざと壊すため
export type Json = any;

/** 標準の値の定義。設計書 3.2 の例と同じ（parse.test.ts で比べる）。呼ぶたびに新しい値なので、書き換えてよい。 */
export const standard = (): Json => ({
  format: 'reactor-lens-plant',
  version: 1,
  name: '制御棒を少し抜く',
  type: 'pwr',
  core: {
    power: 3000, fuelTemperature: 650, fuelHeatCapacity: 36, filmShare: 0.05,
    delayedFraction: 650, generationTime: 20, doppler: -2.5, moderator: -20,
    decayHeat: true, fuelLimit: 1500,
  },
  rods: { worth: 4000, strokeTime: 190, scramWorth: 4526 },
  primary: { inlet: 290, outlet: 326, heatCapacity: 1250, expansion: 0.936, coastdown: 10, buoyancy: 0.011 },
  pressurizer: { pressure: 15.5, water: 24.6, steam: 21.4, spray: 0.2, heater: 0.0152, reliefFlow: 0.49, reliefOpen: 16.2, reliefClose: 16.06 },
  secondary: { temperature: 275, heatCapacity: 900, tubeShare: 0.25, loadRate: 20, dumpFrom: 292, dumpSlope: 375, dumpMax: 3600, electric: 1000 },
  trips: { power: 118, highPressure: 16.55, lowPressure: 12.96, flow: 90 },
  start: { power: 100, rod: 20, autoScram: true },
  schedule: [{ at: 10, set: { rod: 17 } }],
});

/** 標準の定義を書き換えた JSON。 */
export function changed(change: (json: Json) => void): Json {
  const json = standard();
  change(json);
  return json;
}

/** v1.0.0 の 4 つの実験。キセノンとホウ素を計算しない */
export const FAST_SAMPLE_IDS = ['steady-1', 'rod-out-1', 'load-drop-1', 'pump-stop-1'] as const satisfies readonly SampleId[];
export type FastSampleId = (typeof FAST_SAMPLE_IDS)[number];
/** キセノンとホウ素を計算する 3 つの実験（6.7） */
export const SLOW_SAMPLE_IDS = ['xenon-pit-1', 'xenon-day-1', 'boron-dilute-1'] as const satisfies readonly SampleId[];
export type SlowSampleId = (typeof SLOW_SAMPLE_IDS)[number];
/** 出力のある状態から始まる 7 つ。v1.2.0 までの、加圧水型の実験の全部 */
export const USUAL_SAMPLE_IDS = [...FAST_SAMPLE_IDS, ...SLOW_SAMPLE_IDS] as const;
/** 止まっている状態から始まる 2 つの実験（8.7） */
export const STARTUP_SAMPLE_IDS = ['startup-approach-1', 'startup-critical-1'] as const satisfies readonly SampleId[];
export type StartupSampleId = (typeof STARTUP_SAMPLE_IDS)[number];
/** 制御棒の自動の調整が入った状態から始まる 2 つの実験（9.7） */
export const AUTO_SAMPLE_IDS = ['auto-step-1', 'auto-night-1'] as const satisfies readonly SampleId[];
export type AutoSampleId = (typeof AUTO_SAMPLE_IDS)[number];

/** キセノンとホウ素の項目。始めの濃度（ppm）だけを選べる（DEF-10） */
export const slowItems = (start = 800): Json => ({
  xenon: { worth: 2850, iodineHalfLife: 6.6, xenonHalfLife: 9.1, iodineYield: 5.9, xenonYield: 0.3, burnup: 3.3 },
  boron: { worth: -8, start, dilution: 12, boration: 3, supply: 7000 },
});
/** キセノンとホウ素を計算する、標準の値の定義。予定の操作は無い */
export const slowJson = (start = 800, change: (json: Json) => void = () => {}): Json => changed((json) => {
  Object.assign(json, slowItems(start), { schedule: [] });
  change(json);
});

/** 高温で止まっている状態から始める、標準の値の定義（DEF-15、設計書 8.3）。予定の操作は無い */
export const startupJson = (...changes: ((json: Json) => void)[]): Json => changed((json) => {
  Object.assign(json, { name: '起動', start: { critical: 42.6, rod: 100, autoScram: true }, schedule: [] });
  json.rods.scramWorth = 3302;
  json.trips.startupPower = 25;
  for (const change of changes) change(json);
});

/** 起動の原子炉に、予定の操作を入れたもの。`[秒, 操作]` の並び */
export const acting = (schedule: readonly (readonly [at: number, set: object])[], ...changes: ((json: Json) => void)[]): Plant =>
  plantOf(startupJson(put('schedule', schedule.map(([at, set]) => ({ at, set }))), ...changes));

/** 制御棒の自動の調整の項目（設計書 9.3）。どれも、決めた値しか使えない */
export const rodControlItems = (): Json => ({ start: 0.83, stop: 0.56, slowTo: 1.67, fastFrom: 2.78, slowest: 8, fastest: 72, gain: 0.17, gainOver: 0.83, knee: 1, floor: 50, lag: 40 });
/** 制御棒の自動の調整を計算する、標準の値の定義（DEF-17）。入れて始める。予定の操作は無い */
export const autoJson = (...changes: ((json: Json) => void)[]): Json => changed((json) => {
  Object.assign(json, { name: '自動の調整', rodControl: rodControlItems(), start: { power: 100, rod: 20, rodAuto: true, autoScram: true }, schedule: [] });
  for (const change of changes) change(json);
});
/** キセノンとホウ素も計算し、負荷を 1 分に 5% で変えるもの */
export const autoSlowJson = (...changes: ((json: Json) => void)[]): Json => autoJson((json) => Object.assign(json, slowItems()), put('secondary.loadRate', undefined), put('secondary.loadRamp', 5), ...changes);
/** 予定の操作。`[秒, 操作]` の並び */
export const planned = (...schedule: readonly (readonly [at: number, set: object])[]) => put('schedule', schedule.map(([at, set]) => ({ at, set })));
/** ドップラーと減速材の係数を、どちらも 0 にする */
export const flat = (json: Json): void => void Object.assign(json.core, { doppler: 0, moderator: 0 });

export const keysIn = (path: string): string[] => path.split(/[.[\]]+/).filter((key) => key !== '');
/** "a.b[0].c" の場所の値を書き換える。`undefined` なら、項目を消す。 */
export const put = (path: string, value: unknown) => (json: Json): void => {
  const keys = keysIn(path);
  const last = keys.pop() as string;
  const at = keys.reduce((inner, key) => inner[key], json);
  if (value === undefined) delete at[last];
  else at[last] = value;
};

export function plantOf(json: Json): Plant {
  const result = parsePlant(json);
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  return result.plant;
}

/** 検査で見つかったことを「種類 場所」にして返す。通れば空。どちらの炉型の定義も渡せる。 */
export function problems(json: unknown): string[] {
  const result = parseAny(json);
  if (result.ok) return [];
  for (const { message } of result.diagnostics) if (message === '') throw new Error('理由がありません（DEF-03）');
  return result.diagnostics.map(({ kind, where }) => `${kind} ${where}`);
}

/** 中の配列とオブジェクトまで、凍結してあるか。 */
export const isDeepFrozen = (value: unknown): boolean =>
  typeof value !== 'object' || value === null || (Object.isFrozen(value) && Object.values(value).every(isDeepFrozen));

/** 仮の値の 12 個（TST-03）。項目と、十進で書いた標準の 0.8 倍と 1.2 倍。温度は、水（308 ℃）との差で数える */
export const TWELVE: readonly (readonly [path: string, low: number, high: number])[] = [
  ['core.fuelHeatCapacity', 28.8, 43.2],
  ['primary.heatCapacity', 1000, 1500],
  ['secondary.heatCapacity', 720, 1080],
  ['core.fuelTemperature', 581.6, 718.4],
  ['secondary.temperature', 281.6, 268.4],
  ['core.doppler', -2, -3],
  ['core.moderator', -16, -24],
  ['primary.expansion', 0.7488, 1.1232],
  ['pressurizer.reliefFlow', 0.392, 0.588],
  ['pressurizer.spray', 0.16, 0.24],
  ['primary.coastdown', 8, 12],
  ['secondary.dumpSlope', 300, 450],
];

/** 12 個の値の、低いほうと高いほうの組み合わせの数 */
export const COMBINATIONS = 2 ** TWELVE.length;
/** 定義の写しを作り、12 個の値を差し替える。`index` を二進数で見て、桁が 0 なら 0.8 倍、1 なら 1.2 倍にする */
export function variant(json: Json, index: number): Json {
  const copy = structuredClone(json);
  TWELVE.forEach(([path, low, high], bit) => put(path, (index >> bit) & 1 ? high : low)(copy));
  return copy;
}

/** 種から、0 以上 1 未満の数の列を作る（ENG-02: テストも、いつも同じ結果にする） */
export function randomNumbers(seed: number): () => number {
  let value = (seed * 7919 + 13) % 2_147_483_647;
  return () => (value = (value * 48_271) % 2_147_483_647) / 2_147_483_647;
}

/** `Math.exp` の答えの最後の桁を、`by` つずらして動かす。ほかのブラウザーの代わり（SHR-04） */
export function shifted<R>(by: number, run: () => R): R {
  const value = new Float64Array(1);
  const bits = new BigInt64Array(value.buffer);
  const { exp } = Math;
  Math.exp = (x) => {
    value[0] = exp(x);
    bits[0]! += BigInt(by);
    return value[0];
  };
  try {
    return run();
  } finally {
    Math.exp = exp;
  }
}
