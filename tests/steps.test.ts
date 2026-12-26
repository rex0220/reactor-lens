import { describe, expect, it } from 'vitest';
import { initialState, type State } from '../src/engine';
import { compilePlant } from '../src/engine/definition/compile';
import { thermalPower } from '../src/engine/kinetics';
import { type SampleId, SAMPLES } from '../src/samples';
import { type Json, plantOf } from './helpers';
import { endOf, stepper } from './run';

const FINER = 8;
/** 製品の刻みのすべてで、8 倍細かい刻みとの差（%）の最大を求める。温度は K で、3 つのうちの最大 */
function differences(json: Json, seconds: number) {
  const plant = plantOf(json);
  const finer = compilePlant(plant.definition, plant.ticksPerSecond * FINER);
  const [next, nextFiner] = [stepper(plant), stepper(finer)];
  let [state, exact] = [initialState(plant), initialState(finer)];
  const [kinds, exactKinds]: [string[], string[]] = [[], []];
  const power = ({ neutron, decay }: State): number => thermalPower(plant.kinetics, neutron, decay);
  const gap = (value: number, right: number): number => Math.abs(value / right - 1) * 100;
  const most = { neutron: 0, power: 0, temperature: 0, pressure: 0 };
  while (state.tick < seconds * plant.ticksPerSecond) {
    const result = next(state);
    ({ state } = result);
    for (const { kind } of result.events) kinds.push(kind);
    for (let i = 0; i < FINER; i += 1) {
      const small = nextFiner(exact);
      ({ state: exact } = small);
      for (const { kind } of small.events) exactKinds.push(kind);
    }
    most.neutron = Math.max(most.neutron, gap(state.neutron, exact.neutron));
    most.power = Math.max(most.power, gap(power(state), power(exact)));
    most.temperature = Math.max(most.temperature, gap(state.fuel, exact.fuel), gap(state.water, exact.water), gap(state.steamSide, exact.steamSide));
    most.pressure = Math.max(most.pressure, gap(state.pressure, exact.pressure));
    expect(endOf(result.events)).toBeUndefined();
  }
  expect(kinds).toEqual(exactKinds);
  return { most, kinds };
}
const withLoad = (load: number): Json => ({ ...structuredClone(SAMPLES['load-drop-1']), schedule: [{ at: 10, set: { load } }] });

/** 要件は、どれも 0.1%。ここでは、測った値（付録 A.4・C.5）の 1.5 倍ほどを上限にし、解き方の小さな誤りも見つける */
describe('刻みの誤差（ENG-05）', () => {
  it.each<[SampleId, number, number, number, number, number]>([
    ['steady-1', 600, 1e-6, 1e-6, 1e-6, 1e-6],
    ['rod-out-1', 910, 0.0003, 0.0003, 1e-6, 0.0017],
    ['load-drop-1', 910, 1e-6, 1e-6, 1e-7, 0.0017],
    ['pump-stop-1', 3610, 0.06, 0.056, 0.0033, 0.0164],
  ])('%s: 始めから終わりまでのすべての刻みで、8 倍細かい刻みと、差が小さく、できごとの順が同じ', (id, seconds, neutron, power, temperature, pressure) => {
    const { most } = differences(SAMPLES[id], seconds);
    expect(most.neutron).toBeLessThan(neutron);
    expect(most.power).toBeLessThan(power);
    expect(most.temperature).toBeLessThan(temperature);
    expect(most.pressure).toBeLessThan(pressure);
  });

  it('逃がし弁が何度も開く場合（負荷 10%）と、弁の後にスクラムする場合（負荷 0%）も、圧力の差が小さい', () => {
    const [low, none] = [differences(withLoad(10), 60), differences(withLoad(0), 60)];
    expect(low.kinds.filter((kind) => kind === 'relief-open').length).toBeGreaterThan(3);
    expect(low.most.pressure).toBeLessThan(0.0054);
    expect(none.kinds.indexOf('scram')).toBeGreaterThan(none.kinds.indexOf('relief-open'));
    expect(none.most.pressure).toBeLessThan(0.008);
  });
});
