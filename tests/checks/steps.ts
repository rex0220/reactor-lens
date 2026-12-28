// 刻みの粗さの誤差（ENG-05・TST-06）。製品の刻みのすべてで、8 倍細かい刻みと比べる
import { initialState, type PlantEvent, type State } from '../../src/engine';
import { compilePlant } from '../../src/engine/definition/compile';
import { thermalPower } from '../../src/engine/kinetics';
import { type SlowSampleId, SLOW_SAMPLES } from '../../src/samples';
import { type Json, plantOf } from '../helpers';
import { endOf, stepper } from '../run';
import { type Report, Tally } from './report';

const FINER = 8;
/** できごとの種類。「届かなくなった」と「届くようになった」は、別の種類とみなす（付録 B.11 の 2RA-04） */
export const kindOf = (event: PlantEvent): string => (event.kind === 'rods-out' ? `rods-out ${event.isEnough ? '+' : '-'}` : event.kind);
/** 差の最大（%）。温度は K で、3 つのうちの最大。`slow` は、ヨウ素・キセノン・ホウ素のうちの最大で、計算しない実験では 0 */
export type Gaps = Record<'neutron' | 'power' | 'temperature' | 'pressure' | 'slow', number>;

/** 始めから `seconds` 秒まで比べる。範囲の端に着いたら、そこで終わる */
export function differences(json: Json, seconds: number): { readonly most: Gaps; readonly kinds: readonly string[]; readonly exactKinds: readonly string[]; readonly end: string | undefined; readonly ticks: number } {
  const plant = plantOf(json);
  const finer = compilePlant(plant.definition, plant.ticksPerSecond * FINER);
  const [next, nextFiner] = [stepper(plant), stepper(finer)];
  let [state, exact] = [initialState(plant), initialState(finer)];
  const [kinds, exactKinds]: [string[], string[]] = [[], []];
  const power = ({ neutron, decay }: State): number => thermalPower(plant.kinetics, neutron, decay);
  const gap = (value: number, right: number): number => Math.abs(value / right - 1) * 100;
  const most: Gaps = { neutron: 0, power: 0, temperature: 0, pressure: 0, slow: 0 };
  let end: string | undefined;
  while (state.tick < seconds * plant.ticksPerSecond && end === undefined) {
    const result = next(state);
    ({ state } = result);
    for (const event of result.events) kinds.push(kindOf(event));
    for (let i = 0; i < FINER; i += 1) {
      const small = nextFiner(exact);
      ({ state: exact } = small);
      for (const event of small.events) exactKinds.push(kindOf(event));
    }
    most.neutron = Math.max(most.neutron, gap(state.neutron, exact.neutron));
    most.power = Math.max(most.power, gap(power(state), power(exact)));
    most.temperature = Math.max(most.temperature, gap(state.fuel, exact.fuel), gap(state.water, exact.water), gap(state.steamSide, exact.steamSide));
    most.pressure = Math.max(most.pressure, gap(state.pressure, exact.pressure));
    if (state.slow && exact.slow) most.slow = Math.max(most.slow, gap(state.slow.iodine, exact.slow.iodine), gap(state.slow.xenon, exact.slow.xenon), gap(state.slow.boron, exact.slow.boron));
    end = endOf(result.events);
  }
  return { most, kinds, exactKinds, end, ticks: state.tick };
}

/** 3 つの実験の、終わりの時刻（s）。設計書 6.7 */
export const ENDS: Readonly<Record<SlowSampleId, number>> = { 'xenon-pit-1': 40 * 3600, 'xenon-day-1': 40 * 3600, 'boron-dilute-1': 1800 };
const NAMES: Readonly<Record<keyof Gaps, string>> = { neutron: '核分裂の出力', power: '熱出力', temperature: '温度', pressure: '圧力', slow: 'ヨウ素・キセノン・ホウ素' };

/** 3 つの実験を、`seconds` 秒か終わりまで比べる（TST-06）。要件の上限は、どれも 0.1% */
export function checkSteps(ids: Iterable<SlowSampleId>, seconds = Infinity): Report {
  const tally = new Tally();
  for (const id of ids) {
    const until = Math.min(seconds, ENDS[id]);
    const { most, kinds, exactKinds, end, ticks } = differences(SLOW_SAMPLES[id], until);
    tally.checked += 1;
    tally.count(`${id}: ${kinds.join('・') || 'できごと無し'}`);
    if (end !== undefined || ticks !== until * 200) tally.failures.push(`${id}: 最後まで進まない`);
    if (kinds.join() !== exactKinds.join()) tally.failures.push(`${id}: できごとが違う ${kinds.join('・')} / ${exactKinds.join('・')}`);
    for (const key of Object.keys(NAMES) as (keyof Gaps)[]) {
      tally.width(`${id} ${NAMES[key]}の差 %`, most[key]);
      if (!(most[key] <= 0.1)) tally.failures.push(`${id}: ${NAMES[key]}の差 ${most[key]}%`);
    }
  }
  return tally;
}
