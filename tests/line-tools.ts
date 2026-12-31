// 波形に残す点のテストで使う道具（UI-06、AD-25。設計書 5.8）。残した点を結んだ線を、0.1 秒ごとの状態を取り直した値と比べる
import { expect } from 'vitest';
import { inspect, type Plant, readRodControl, type SectionLength, startSection, type State } from '../src/engine/pwr-only';
import { AUTO_QUANTITIES, type Point, pointOf, QUANTITIES, type Quantity, SLOW_QUANTITIES, STARTUP_QUANTITIES, TOLERANCE, valueAt } from '../src/ui/model/line';
import type { Player } from './pwr';

export const FAST = (): boolean => true;
/** 動きが終わるまで進める */
export function settle(player: Player): Player {
  for (let count = 0; player.isBusy; count += 1) {
    if (count > 10_000) throw new Error('終わりません');
    player.advance(1 / 64, FAST);
  }
  return player;
}
export function step(player: Player, length: SectionLength): void {
  player.setLength(length);
  player.step();
  settle(player);
}
/** その原子炉の点に残す値 */
export const keysOf = ({ slow, startup, rodControl }: Plant): readonly Quantity[] => [...QUANTITIES, ...(startup === null ? [] : STARTUP_QUANTITIES), ...(rodControl === null ? [] : AUTO_QUANTITIES), ...(slow === null ? [] : SLOW_QUANTITIES)];

/** 画面に出す値を、`inspect()` から、別の書き方で求める */
export function valuesOf(plant: Plant, state: State): Point {
  const r = inspect(plant, state);
  const { rods, doppler, moderator, xenon, boron } = r.reactivity;
  const usual = { tick: state.tick, power: r.power / 3e9, neutron: state.neutron, electric: r.electric / 1e9, reactivity: rods + doppler + moderator + xenon + boron, fuel: state.fuel, water: state.water, pressure: state.pressure, ...(plant.startup === null ? {} : { level: Math.log10(state.neutron) }), ...(plant.rodControl === null ? {} : { goal: readRodControl(plant, state)!.goal, rod: state.rod }) };
  return state.slow === null ? usual : { ...usual, iodine: state.slow.iodine, xenon: state.slow.xenon, rodsOut: r.rodsOut };
}
/** `from` から `to` までの、0.1 秒ごとと終わりの状態 */
function statesOf(plant: Plant, from: State, to: State): State[] {
  const states: State[] = [];
  const run = startSection(plant, from, 3600, { onState: (state) => void states.push(state) });
  while ((states.at(-1)?.tick ?? 0) < to.tick) if (run.next(20) !== null) break;
  // 区間の終わりが 0.1 秒の目盛りの間なら（できごと）、エンジンも、そこで終わっている
  return states.filter(({ tick }) => tick <= to.tick);
}
/** 2 つの点を結ぶ直線の、時刻 `tick` での値 */
export const on = (a: Point, b: Point, tick: number, key: Quantity): number => (b.tick === tick ? valueAt(b, key) : valueAt(a, key) + ((valueAt(b, key) - valueAt(a, key)) * (tick - a.tick)) / (b.tick - a.tick));
/** 記録 1 件の線を、すべて調べる。最大の大きさも返す */
export function check(player: Player, position: number): void {
  const { plant } = player;
  const [before, record] = [player.recordAt(position - 1), player.recordAt(position)];
  const { points, reach } = player.lineOf(record);
  const line = [pointOf(plant, before.state), ...points];
  expect(points.at(-1)).toEqual(valuesOf(plant, record.state));
  for (let i = 1; i < line.length; i += 1) expect(line[i]!.tick).toBeGreaterThanOrEqual(line[i - 1]!.tick);
  if (record.cause.kind !== 'section') return void expect(points).toHaveLength(1);
  let [most, after] = [0, 0];
  for (const state of statesOf(plant, before.state, record.state)) {
    const values = valuesOf(plant, state);
    const { reactivity, rodsOut } = inspect(plant, state);
    // 「全部抜くと」の棒は、計算する原子炉の図だけにある
    most = Math.max(most, ...[...Object.values(reactivity), ...(plant.slow ? [rodsOut] : [])].map(Math.abs));
    while (line[after]!.tick < state.tick) after += 1;
    for (const key of keysOf(plant)) {
      const gap = Math.abs(on(line[Math.max(after - 1, 0)]!, line[after]!, state.tick, key) - valueAt(values, key));
      // 許すずれの 100 万分の 1 は、足し引きの丸めのぶん
      if (gap > TOLERANCE[key] * 1.000001) throw new Error(`記録 ${position} の ${key} が、刻み ${state.tick} で ${gap} ずれています`);
    }
  }
  expect(reach).toBe(most);
}
