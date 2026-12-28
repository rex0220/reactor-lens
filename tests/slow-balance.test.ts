// 釣り合いが、長い時間でもずれないこと（DEF-10）。製品の刻みで 10 時間ぶんを計算するので、ほかと分けて動かす
import { expect, it } from 'vitest';
import { advance, initialState, type State } from '../src/engine/pwr-only';
import { plantOf, put, slowJson } from './helpers';

it.each([100, 75, 50, 25, 10])('キセノンを計算する実験の、出力 %d%の釣り合いは、10 時間後のずれが 10 億分の 1 以下で、できごとも無い', (power) => {
  const plant = plantOf(slowJson(800, put('start.power', power)));
  const start = initialState(plant);
  let state = start;
  for (let i = 0; i < 10; i += 1) {
    const result = advance(plant, state, 3600);
    if (result.kind !== 'advanced') throw new Error(result.kind);
    expect(result.events).toEqual([]);
    ({ state } = result);
  }
  const numbers = ({ neutron, fuel, water, steamSide, flow, pressure, slow }: State): number[] => [neutron, fuel, water, steamSide, flow, pressure, slow!.iodine, slow!.xenon, slow!.boron];
  const from = numbers(start);
  expect(state.tick).toBe(10 * 720_000);
  for (const [i, value] of numbers(state).entries()) expect(Math.abs(value / from[i]! - 1), String(i)).toBeLessThan(1e-9);
});
