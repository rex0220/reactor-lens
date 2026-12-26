import { parsePlant, type Plant } from '../src/engine';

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

const keysIn = (path: string): string[] => path.split(/[.[\]]+/).filter((key) => key !== '');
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

/** 検査で見つかったことを「種類 場所」にして返す。通れば空。 */
export function problems(json: unknown): string[] {
  const result = parsePlant(json);
  if (result.ok) return [];
  for (const { message } of result.diagnostics) if (message === '') throw new Error('理由がありません（DEF-03）');
  return result.diagnostics.map(({ kind, where }) => `${kind} ${where}`);
}

/** 中の配列とオブジェクトまで、凍結してあるか。 */
export const isDeepFrozen = (value: unknown): boolean =>
  typeof value !== 'object' || value === null || (Object.isFrozen(value) && Object.values(value).every(isDeepFrozen));
