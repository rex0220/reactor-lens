import { initialState, parsePlant } from '../../src/engine';
import { advanceTick, type PlantEvent } from '../../src/engine/bwr/tick';
import type { State } from '../../src/engine/bwr/state';
import { type BwrPlant, compileBwr } from '../../src/engine/definition/bwr-compile';
import { applySchedule } from '../../src/engine/section';
import { type Json, put, randomNumbers } from '../helpers';

/** 沸騰水型の、標準の値の定義。設計書 7.3 の例と同じ（definition.test.ts で比べる）。呼ぶたびに新しい値 */
export const standard = (): Json => ({
  format: 'reactor-lens-plant',
  version: 1,
  name: '再循環の流量を下げる',
  type: 'bwr',
  core: {
    power: 3000, fuelTemperature: 700, fuelHeatCapacity: 57,
    delayedFraction: 650, generationTime: 45, doppler: -1.8, void: -100,
    exitQuality: 12.9, slip: 1.33, voidDelay: 0.7, voidCollapse: 1.3,
    decayHeat: true, fuelLimit: 1500,
  },
  rods: { worth: 10000, strokeTime: 190 },
  vessel: { pressure: 7.03, water: 210, steam: 280, mixing: 1, reliefFlow: 68, reliefOpen: 7.72, reliefFull: 7.86 },
  recirculation: { rate: 1 },
  turbine: { band: 0.207, valveDelay: 0.3, valveRate: 0.25, valveMax: 110, bypass: 25, electric: 1000 },
  trips: { power: 118, highPressure: 7.29 },
  start: { power: 100, rod: 15, autoScram: true },
  schedule: [{ at: 10, set: { flow: 60 } }],
});

export type Put = readonly [path: string, value: unknown];
/** 標準の定義の、項目を書き換えた JSON。予定の操作は、書かなければ無し */
export function bwrJson(...changes: readonly Put[]): Json {
  const json = standard();
  json.schedule = [];
  for (const [path, value] of changes) put(path, value)(json);
  return json;
}

export function bwrOf(json: Json): BwrPlant {
  const result = parsePlant(json);
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  if (result.plant.type !== 'bwr') throw new Error('沸騰水型ではない');
  return result.plant;
}
/** 項目を書き換えた、沸騰水型の原子炉 */
export const bwr = (...changes: readonly Put[]): BwrPlant => bwrOf(bwrJson(...changes));

/** 刻みの長さだけを替えた、同じ原子炉 */
export const retimed = (plant: BwrPlant, ticksPerSecond: number): BwrPlant => compileBwr(plant.definition, ticksPerSecond);

/** 1 刻み。計算できなければ例外 */
export function tick(plant: BwrPlant, state: State) {
  const result = advanceTick(plant, state);
  if (typeof result === 'string') throw new Error(`${state.tick} 刻みで計算できない: ${result}`);
  return result;
}

/** 予定の操作を入れながら、`seconds` 秒か範囲の端まで、1 刻みずつ進める。すべての刻みの状態を `watch` に渡し、`false` が返れば、そこで止める */
export function runTicks(plant: BwrPlant, seconds: number, watch: (state: State, before: State) => unknown = () => {}, from: State = initialState(plant)): { state: State; events: PlantEvent[] } {
  const events: PlantEvent[] = [];
  let state = from;
  while (state.tick < seconds * plant.ticksPerSecond) {
    const due = applySchedule(plant, state);
    const next = tick(plant, due.state);
    events.push(...due.events, ...next.events);
    const isStopped = watch(next.state, due.state) === false;
    ({ state } = next);
    if (isStopped || next.events.at(-1)?.kind === 'range-end') break;
  }
  return { state, events };
}

/** できごとを「種類 理由 秒」にする */
export const named = (events: readonly PlantEvent[], ticksPerSecond = 200): string[] =>
  events.map((event) => `${event.kind}${'reason' in event ? ` ${event.reason}` : ''} ${(event.tick / ticksPerSecond).toFixed(3)}`);
export const kindsOf = (events: readonly { readonly kind: string; readonly reason?: string }[]): string[] => events.map(({ kind, reason }) => (reason === undefined ? kind : `${kind} ${reason}`));

/** 仮の値の 12 個（TST-12）。項目と、十進で書いた標準の 0.8 倍と 1.2 倍。燃料の温度は、水（286 ℃）との差で数える */
export const TWELVE: readonly (readonly [path: string, low: number, high: number])[] = [
  ['core.fuelTemperature', 617.2, 782.8],
  ['core.fuelHeatCapacity', 45.6, 68.4],
  ['core.doppler', -1.44, -2.16],
  ['core.void', -80, -120],
  ['core.slip', 1.064, 1.596],
  ['core.voidDelay', 0.56, 0.84],
  ['core.voidCollapse', 1.04, 1.56],
  ['vessel.water', 168, 252],
  ['vessel.steam', 224, 336],
  ['vessel.mixing', 0.8, 1.2],
  ['turbine.valveDelay', 0.24, 0.36],
  ['rods.worth', 8000, 12_000],
];
/** `index` を二進数で見て、桁が 0 なら 0.8 倍、1 なら 1.2 倍にした、12 個の値 */
export const cornerOf = (index: number): Put[] => TWELVE.map(([path, low, high], bit) => [path, (index >> bit) & 1 ? high : low]);

/** 種から、値を選ぶ道具を作る */
export function chooser(seed: number) {
  const random = randomNumbers(seed);
  return { random, pick: <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)] as T };
}
